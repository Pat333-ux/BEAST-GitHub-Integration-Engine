
import type {
  OutboundDeliveryRecord,
  OutboundDeliveryResult,
  OutboundEvent,
  OutboundSubscription,
} from "./webhook.outbound.service";

import type {
  PostgresOutboundDeliveryRepository,
} from "./webhook.delivery.repository";

export interface OutboundRetryEventRepository {
  findOriginalEvent(
    eventId: string
  ): Promise<OutboundEvent | null>;
}

export interface OutboundRetrySubscriptionRepository {
  findById(
    subscriptionId: string
  ): Promise<OutboundSubscription | null>;
}

export interface OutboundRetryExecutor {
  execute(input: {
    delivery: OutboundDeliveryRecord;
    event: OutboundEvent;
    subscription: OutboundSubscription;
    attempt: number;
  }): Promise<OutboundDeliveryResult>;
}

export interface OutboundWorkerLogger {
  info(
    message: string,
    context?: Record<string, unknown>
  ): void;

  warn(
    message: string,
    context?: Record<string, unknown>
  ): void;

  error(
    message: string,
    context?: Record<string, unknown>
  ): void;
}

export type OutboundDeliveryWorkerDependencies = {
  deliveries: PostgresOutboundDeliveryRepository;
  events: OutboundRetryEventRepository;
  subscriptions: OutboundRetrySubscriptionRepository;
  executor: OutboundRetryExecutor;
  logger: OutboundWorkerLogger;
  now?: () => Date;
  batchSize?: number;
};

export type OutboundWorkerRunResult = {
  inspected: number;
  claimed: number;
  delivered: number;
  rescheduled: number;
  failed: number;
  blocked: number;
  skipped: number;
};

const DEFAULT_BATCH_SIZE = 50;
const MAX_BATCH_SIZE = 500;

export class OutboundDeliveryWorker {
  private readonly now: () => Date;
  private readonly batchSize: number;

  constructor(
    private readonly dependencies:
      OutboundDeliveryWorkerDependencies
  ) {
    this.now =
      dependencies.now ?? (() => new Date());

    this.batchSize =
      dependencies.batchSize ?? DEFAULT_BATCH_SIZE;

    if (
      !Number.isInteger(this.batchSize) ||
      this.batchSize < 1 ||
      this.batchSize > MAX_BATCH_SIZE
    ) {
      throw new Error("INVALID_OUTBOUND_WORKER_BATCH_SIZE");
    }
  }

  async runOnce(): Promise<OutboundWorkerRunResult> {
    const result: OutboundWorkerRunResult = {
      inspected: 0,
      claimed: 0,
      delivered: 0,
      rescheduled: 0,
      failed: 0,
      blocked: 0,
      skipped: 0,
    };

    const dueDeliveries =
      await this.dependencies.deliveries.findDueRetries(
        this.now(),
        this.batchSize
      );

    result.inspected = dueDeliveries.length;

    for (const delivery of dueDeliveries) {
      const processed =
        await this.processDelivery(delivery);

      result.claimed += processed.claimed ? 1 : 0;
      result.skipped += processed.skipped ? 1 : 0;

      switch (processed.status) {
        case "DELIVERED":
          result.delivered++;
          break;

        case "RETRY_SCHEDULED":
          result.rescheduled++;
          break;

        case "FAILED":
          result.failed++;
          break;

        case "BLOCKED":
          result.blocked++;
          break;
      }
    }

    this.dependencies.logger.info(
      "Outbound webhook retry batch completed",
      result
    );

    return result;
  }

  private async processDelivery(
    delivery: OutboundDeliveryRecord
  ): Promise<{
    claimed: boolean;
    skipped: boolean;
    status?: "DELIVERED" |
      "RETRY_SCHEDULED" |
      "FAILED" |
      "BLOCKED";
  }> {
    const nextAttempt = delivery.attempt + 1;

    const claimed =
      await this.dependencies.deliveries.claimDueRetry(
        delivery.id,
        nextAttempt,
        this.now()
      );

    if (!claimed) {
      return {
        claimed: false,
        skipped: true,
      };
    }

    const current =
      await this.dependencies.deliveries.findById(
        delivery.id
      );

    if (!current) {
      this.dependencies.logger.error(
        "Claimed outbound delivery could not be reloaded",
        {
          deliveryId: delivery.id,
        }
      );

      return {
        claimed: true,
        skipped: false,
        status: "FAILED",
      };
    }

    try {
      const [event, subscription] = await Promise.all([
        this.dependencies.events.findOriginalEvent(
          current.eventId
        ),
        this.dependencies.subscriptions.findById(
          current.subscriptionId
        ),
      ]);

      if (!event || !subscription) {
        await this.markFailed(
          current,
          !event
            ? "ORIGINAL_EVENT_NOT_FOUND"
            : "SUBSCRIPTION_NOT_FOUND"
        );

        return {
          claimed: true,
          skipped: false,
          status: "FAILED",
        };
      }

      if (subscription.status !== "ACTIVE") {
        await this.markBlocked(
          current,
          "SUBSCRIPTION_NO_LONGER_ACTIVE"
        );

        return {
          claimed: true,
          skipped: false,
          status: "BLOCKED",
        };
      }

      const execution =
        await this.dependencies.executor.execute({
          delivery: current,
          event,
          subscription,
          attempt: nextAttempt,
        });

      if (execution.deliveryId !== current.id) {
        throw new Error(
          "RETRY_EXECUTOR_RETURNED_MISMATCHED_DELIVERY_ID"
        );
      }

      if (
        execution.status === "QUEUED" ||
        execution.status === "SENDING"
      ) {
        throw new Error(
          "RETRY_EXECUTOR_RETURNED_NONFINAL_STATUS"
        );
      }

      return {
        claimed: true,
        skipped: false,
        status: execution.status,
      };
    } catch (error) {
      const safeErrorCode =
        error instanceof Error
          ? error.message.slice(0, 120)
          : "UNKNOWN_RETRY_EXECUTION_ERROR";

      this.dependencies.logger.error(
        "Outbound webhook retry execution failed",
        {
          deliveryId: current.id,
          attempt: nextAttempt,
          errorCode: safeErrorCode,
        }
      );

      await this.markFailed(
        current,
        "RETRY_EXECUTION_ERROR"
      );

      return {
        claimed: true,
        skipped: false,
        status: "FAILED",
      };
    }
  }

  private async markFailed(
    delivery: OutboundDeliveryRecord,
    reason: string
  ): Promise<void> {
    await this.dependencies.deliveries.update(
      delivery.id,
      {
        status: "FAILED",
        failureCode: reason,
        transportAccepted: false,
        updatedAt: this.now().toISOString(),
      }
    );
  }

  private async markBlocked(
    delivery: OutboundDeliveryRecord,
    reason: string
  ): Promise<void> {
    await this.dependencies.deliveries.update(
      delivery.id,
      {
        status: "BLOCKED",
        failureCode: reason,
        transportAccepted: false,
        updatedAt: this.now().toISOString(),
      }
    );
  }
}

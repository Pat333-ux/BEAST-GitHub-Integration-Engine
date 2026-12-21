
import {
  EventEnvelope,
  EventHandler,
  EventHandlerRegistry,
  EventProcessingContext,
  EventProcessingResult,
  EventQueue,
  EventRepository
} from "./event.types";

export interface EventProcessorDependencies {
  repository: EventRepository;
  queue: EventQueue;
  handlers: EventHandlerRegistry;
}

export interface EventProcessorOptions {
  workerId: string;
  maximumProcessingAttempts: number;
  processingTimeoutMs: number;
}

export interface EventProcessorLogger {
  info(
    message: string,
    metadata?: Record<string, unknown>
  ): void;

  error(
    message: string,
    metadata?: Record<string, unknown>
  ): void;
}

export class EventProcessorService {
  constructor(
    private readonly dependencies: EventProcessorDependencies,
    private readonly options: EventProcessorOptions,
    private readonly logger: EventProcessorLogger
  ) {
    if (!options.workerId.trim()) {
      throw new Error("workerId is required.");
    }

    if (
      !Number.isInteger(options.maximumProcessingAttempts) ||
      options.maximumProcessingAttempts < 1
    ) {
      throw new Error(
        "maximumProcessingAttempts must be a positive integer."
      );
    }

    if (
      !Number.isInteger(options.processingTimeoutMs) ||
      options.processingTimeoutMs < 1
    ) {
      throw new Error(
        "processingTimeoutMs must be a positive integer."
      );
    }
  }

  async processNext(): Promise<EventProcessingResult | null> {
    const message = await this.dependencies.queue.dequeue();

    if (!message) {
      return null;
    }

    const event = await this.dependencies.repository.findById(
      message.eventId
    );

    if (!event) {
      await this.dependencies.queue.acknowledge(message);
      this.logger.error("Queued event record was not found.", {
        eventId: message.eventId
      });

      return {
        eventId: message.eventId,
        status: "FAILED",
        processedAt: new Date().toISOString(),
        errorCode: "EVENT_NOT_FOUND"
      };
    }

    const handler = this.dependencies.handlers.get(
      event.eventType,
      event.eventVersion
    );

    if (!handler) {
      return this.failWithoutHandler(message, event.eventId);
    }

    const startedAt = new Date().toISOString();
    const attempt = message.attempt + 1;

    try {
      const context: EventProcessingContext = {
        eventId: event.eventId,
        workerId: this.options.workerId,
        attempt,
        startedAt,
        correlationId: event.correlationId
      };

      await this.dependencies.repository.updateStatus(
        event.eventId,
        "PROCESSING"
      );

      await this.executeWithTimeout(
        handler,
        event,
        context
      );

      await this.dependencies.repository.updateStatus(
        event.eventId,
        "PROCESSED"
      );

      await this.dependencies.queue.acknowledge(message);

      this.logger.info("Event processed successfully.", {
        eventId: event.eventId,
        eventType: event.eventType,
        attempt
      });

      return {
        eventId: event.eventId,
        status: "PROCESSED",
        processedAt: new Date().toISOString()
      };
    } catch (error) {
      const messageText =
        error instanceof Error
          ? error.message
          : "Unknown processing failure";

      this.logger.error("Event processing failed.", {
        eventId: event.eventId,
        attempt,
        error: messageText
      });

      await this.dependencies.repository.updateStatus(
        event.eventId,
        "FAILED"
      );

      await this.dependencies.queue.release(message);

      return {
        eventId: event.eventId,
        status: "FAILED",
        processedAt: new Date().toISOString(),
        errorCode: "HANDLER_EXECUTION_FAILED"
      };
    }
  }

  private async executeWithTimeout(
    handler: EventHandler,
    event: EventEnvelope,
    context: EventProcessingContext
  ): Promise<void> {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

    try {
      await Promise.race([
        handler.handle(event, context),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(
            () => reject(new Error("EVENT_PROCESSING_TIMEOUT")),
            this.options.processingTimeoutMs
          );
        })
      ]);
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  private async failWithoutHandler(
    message: Awaited<ReturnType<EventQueue["dequeue"]>> & {},
    eventId: string
  ): Promise<EventProcessingResult> {
    await this.dependencies.repository.updateStatus(
      eventId,
      "FAILED"
    );

    await this.dependencies.queue.acknowledge(message);

    this.logger.error("No approved handler is registered.", {
      eventId
    });

    return {
      eventId,
      status: "FAILED",
      processedAt: new Date().toISOString(),
      errorCode: "HANDLER_NOT_REGISTERED"
    };
  }
}

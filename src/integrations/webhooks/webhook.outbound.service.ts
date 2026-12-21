
import {
  createHmac,
  randomUUID,
} from "node:crypto";

import type {
  WebhookSignatureAlgorithm,
} from "./webhook.types";

/**
 * Outbound delivery statuses.
 *
 * A successful HTTP response confirms transport-level acceptance only.
 * It does not prove that the receiving system completed its business task.
 */
export type OutboundDeliveryStatus =
  | "QUEUED"
  | "SENDING"
  | "DELIVERED"
  | "RETRY_SCHEDULED"
  | "FAILED"
  | "BLOCKED"
  | "CANCELLED";

export type OutboundEvent = {
  eventId: string;
  eventType: string;
  occurredAt: string;
  source: string;
  dataClassification:
    | "PUBLIC"
    | "INTERNAL"
    | "CONFIDENTIAL"
    | "RESTRICTED";
  payload: Record<string, unknown>;
};

export type OutboundSubscription = {
  id: string;
  integrationId: string;
  destinationUrl: string;
  status: "ACTIVE" | "PAUSED" | "REVOKED";
  eventTypes: string[];
  authorizationReference: string;
  authorizationVerified: boolean;
  allowedClassifications: Array<
    OutboundEvent["dataClassification"]
  >;
  signingKeyReference: string;
  signatureAlgorithm: WebhookSignatureAlgorithm;
  timeoutMs: number;
  maxAttempts: number;
};

export type OutboundDeliveryRecord = {
  id: string;
  eventId: string;
  subscriptionId: string;
  integrationId: string;
  status: OutboundDeliveryStatus;
  attempt: number;
  createdAt: string;
  updatedAt: string;
  nextAttemptAt?: string;
  httpStatus?: number;
  responseExcerpt?: string;
  failureCode?: string;
  transportAccepted?: boolean;
};

export type OutboundDestinationValidation = {
  allowed: boolean;
  reason?: string;
};

export interface OutboundSubscriptionRepository {
  findActiveSubscriptionsForEvent(
    eventType: string
  ): Promise<OutboundSubscription[]>;

  findById(id: string): Promise<OutboundSubscription | null>;
}

export interface OutboundDeliveryRepository {
  create(
    record: OutboundDeliveryRecord
  ): Promise<void>;

  update(
    id: string,
    update: Partial<OutboundDeliveryRecord>
  ): Promise<void>;

  findByEventAndSubscription(
    eventId: string,
    subscriptionId: string
  ): Promise<OutboundDeliveryRecord | null>;
}

export interface OutboundSecretProvider {
  getSigningSecret(
    secretReference: string
  ): Promise<{
    secret: string;
    version: string;
    active: boolean;
  } | null>;
}

export interface OutboundDestinationValidator {
  /**
   * Must reject:
   * - non-HTTPS URLs;
   * - credentials embedded in URLs;
   * - localhost and loopback addresses;
   * - private, link-local, multicast and reserved IP ranges;
   * - hostnames resolving to prohibited addresses;
   * - unsafe ports and unsupported schemes.
   *
   * DNS validation must be resistant to rebinding. The transport must
   * connect to the validated address or independently enforce equivalent
   * protections. Redirects must be disabled or fully revalidated.
   */
  validate(
    destinationUrl: string
  ): Promise<OutboundDestinationValidation>;
}

export interface OutboundAuthorizationPolicy {
  isAuthorizationCurrent(input: {
    integrationId: string;
    authorizationReference: string;
    subscriptionId: string;
    eventType: string;
    dataClassification: OutboundEvent["dataClassification"];
  }): Promise<boolean>;
}

export interface OutboundHttpTransport {
  post(input: {
    url: string;
    body: string;
    headers: Record<string, string>;
    timeoutMs: number;
    maxResponseBytes: number;
    redirect: "error";
  }): Promise<{
    status: number;
    responseBody?: string;
  }>;
}

export interface OutboundRetryScheduler {
  schedule(input: {
    deliveryId: string;
    attempt: number;
    runAt: Date;
  }): Promise<void>;
}

export type OutboundDeliveryResult = {
  deliveryId: string;
  status: OutboundDeliveryStatus;
  transportAccepted: boolean;
  httpStatus?: number;
  retryAt?: string;
  reason?: string;
};

export type OutboundWebhookServiceDependencies = {
  subscriptions: OutboundSubscriptionRepository;
  deliveries: OutboundDeliveryRepository;
  secrets: OutboundSecretProvider;
  destinations: OutboundDestinationValidator;
  authorization: OutboundAuthorizationPolicy;
  transport: OutboundHttpTransport;
  retryScheduler: OutboundRetryScheduler;
  now?: () => Date;
};

const MAX_RESPONSE_BYTES = 4096;
const MAX_PAYLOAD_BYTES = 256_000;
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_TIMEOUT_MS = 30_000;

function safeExcerpt(value?: string): string | undefined {
  if (!value) return undefined;

  return value
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 500);
}

function classifyHttpFailure(status: number): {
  retryable: boolean;
  code: string;
} {
  if (status === 408 || status === 425 || status === 429) {
    return {
      retryable: true,
      code: `HTTP_${status}`,
    };
  }

  if (status >= 500) {
    return {
      retryable: true,
      code: `HTTP_${status}`,
    };
  }

  return {
    retryable: false,
    code: `HTTP_${status}`,
  };
}

function calculateRetryDelayMs(attempt: number): number {
  const base = Math.min(
    60_000 * Math.pow(2, Math.max(0, attempt - 1)),
    60 * 60 * 1000
  );

  // Bounded jitter reduces synchronized retry bursts.
  const jitter = Math.floor(Math.random() * 5_000);

  return Math.min(base + jitter, 60 * 60 * 1000);
}

function validateSubscription(
  subscription: OutboundSubscription
): string | null {
  if (subscription.status !== "ACTIVE") {
    return "SUBSCRIPTION_NOT_ACTIVE";
  }

  if (!subscription.authorizationReference.trim()) {
    return "AUTHORIZATION_REFERENCE_MISSING";
  }

  if (!subscription.authorizationVerified) {
    return "AUTHORIZATION_NOT_VERIFIED";
  }

  if (!subscription.signingKeyReference.trim()) {
    return "SIGNING_KEY_REFERENCE_MISSING";
  }

  if (
    !Number.isInteger(subscription.maxAttempts) ||
    subscription.maxAttempts < 1 ||
    subscription.maxAttempts > 10
  ) {
    return "INVALID_RETRY_LIMIT";
  }

  if (
    !Number.isInteger(subscription.timeoutMs) ||
    subscription.timeoutMs < 1 ||
    subscription.timeoutMs > MAX_TIMEOUT_MS
  ) {
    return "INVALID_TIMEOUT";
  }

  return null;
}

function buildSignedHeaders(input: {
  body: string;
  eventId: string;
  secret: string;
  algorithm: WebhookSignatureAlgorithm;
  timestamp: string;
}): Record<string, string> {
  if (
    input.algorithm !== "HMAC_SHA256" &&
    input.algorithm !== "HMAC_SHA512"
  ) {
    throw new Error(
      "UNSUPPORTED_OUTBOUND_SIGNATURE_ALGORITHM"
    );
  }

  const digestAlgorithm =
    input.algorithm === "HMAC_SHA512"
      ? "sha512"
      : "sha256";

  const signedContent =
    `${input.timestamp}.${input.eventId}.${input.body}`;

  const signature = createHmac(
    digestAlgorithm,
    input.secret
  )
    .update(signedContent, "utf8")
    .digest("hex");

  return {
    "content-type": "application/json",
    "user-agent": "BEAST-GitHub-Integration-Engine/1.0",
    "x-beast-event-id": input.eventId,
    "x-beast-webhook-timestamp": input.timestamp,
    "x-beast-signature":
      `sha256=${signature}`,
  };
}

export class OutboundWebhookService {
  private readonly now: () => Date;

  constructor(
    private readonly dependencies:
      OutboundWebhookServiceDependencies
  ) {
    this.now =
      dependencies.now ?? (() => new Date());
  }

  async dispatch(
    event: OutboundEvent
  ): Promise<OutboundDeliveryResult[]> {
    if (!event.eventId || !event.eventType) {
      throw new Error("INVALID_OUTBOUND_EVENT");
    }

    const serialized = JSON.stringify(event);

    if (
      Buffer.byteLength(serialized, "utf8") >
      MAX_PAYLOAD_BYTES
    ) {
      throw new Error("OUTBOUND_PAYLOAD_TOO_LARGE");
    }

    const subscriptions =
      await this.dependencies.subscriptions
        .findActiveSubscriptionsForEvent(
          event.eventType
        );

    const results: OutboundDeliveryResult[] = [];

    for (const subscription of subscriptions) {
      const existing =
        await this.dependencies.deliveries
          .findByEventAndSubscription(
            event.eventId,
            subscription.id
          );

      if (existing) {
        results.push({
          deliveryId: existing.id,
          status: existing.status,
          transportAccepted:
            existing.transportAccepted ?? false,
          reason: "DELIVERY_ALREADY_RECORDED",
        });

        continue;
      }

      results.push(
        await this.deliverToSubscription(
          event,
          subscription
        )
      );
    }

    return results;
  }

  async retry(
    deliveryId: string,
    event: OutboundEvent
  ): Promise<OutboundDeliveryResult> {
    const subscription =
      await this.dependencies.subscriptions
        .findById(event.eventId);

    // Retry workers should resolve the actual subscription
    // using a delivery repository lookup in the production adapter.
    // This guard intentionally prevents an unsafe guessed delivery.
    if (!subscription) {
      throw new Error(
        `SUBSCRIPTION_NOT_FOUND_FOR_RETRY:${deliveryId}`
      );
    }

    return this.deliverToSubscription(
      event,
      subscription
    );
  }

  private async deliverToSubscription(
    event: OutboundEvent,
    subscription: OutboundSubscription
  ): Promise<OutboundDeliveryResult> {
    const deliveryId = randomUUID();
    const timestamp = this.now().toISOString();

    const record: OutboundDeliveryRecord = {
      id: deliveryId,
      eventId: event.eventId,
      subscriptionId: subscription.id,
      integrationId: subscription.integrationId,
      status: "QUEUED",
      attempt: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
      transportAccepted: false,
    };

    await this.dependencies.deliveries.create(record);

    const invalidReason =
      validateSubscription(subscription);

    if (invalidReason) {
      return this.blockDelivery(
        record,
        invalidReason
      );
    }

    if (!subscription.eventTypes.includes(event.eventType)) {
      return this.blockDelivery(
        record,
        "EVENT_TYPE_NOT_AUTHORIZED"
      );
    }

    if (
      !subscription.allowedClassifications.includes(
        event.dataClassification
      )
    ) {
      return this.blockDelivery(
        record,
        "DATA_CLASSIFICATION_NOT_AUTHORIZED"
      );
    }

    const authorized =
      await this.dependencies.authorization
        .isAuthorizationCurrent({
          integrationId: subscription.integrationId,
          authorizationReference:
            subscription.authorizationReference,
          subscriptionId: subscription.id,
          eventType: event.eventType,
          dataClassification:
            event.dataClassification,
        });

    if (!authorized) {
      return this.blockDelivery(
        record,
        "AUTHORIZATION_EXPIRED_OR_REVOKED"
      );
    }

    const destination =
      await this.dependencies.destinations
        .validate(subscription.destinationUrl);

    if (!destination.allowed) {
      return this.blockDelivery(
        record,
        destination.reason ??
          "DESTINATION_VALIDATION_FAILED"
      );
    }

    const signingKey =
      await this.dependencies.secrets
        .getSigningSecret(
          subscription.signingKeyReference
        );

    if (!signingKey?.active || !signingKey.secret) {
      return this.blockDelivery(
        record,
        "SIGNING_KEY_UNAVAILABLE"
      );
    }

    const body = JSON.stringify({
      id: event.eventId,
      type: event.eventType,
      occurredAt: event.occurredAt,
      source: event.source,
      dataClassification: event.dataClassification,
      data: event.payload,
    });

    if (
      Buffer.byteLength(body, "utf8") >
      MAX_PAYLOAD_BYTES
    ) {
      return this.blockDelivery(
        record,
        "OUTBOUND_PAYLOAD_TOO_LARGE"
      );
    }

    const headers = buildSignedHeaders({
      body,
      eventId: event.eventId,
      secret: signingKey.secret,
      algorithm: subscription.signatureAlgorithm,
      timestamp,
    });

    const timeoutMs = Math.min(
      subscription.timeoutMs || DEFAULT_TIMEOUT_MS,
      MAX_TIMEOUT_MS
    );

    await this.dependencies.deliveries.update(
      deliveryId,
      {
        status: "SENDING",
        attempt: 1,
        updatedAt: this.now().toISOString(),
      }
    );

    try {
      const response =
        await this.dependencies.transport.post({
          url: subscription.destinationUrl,
          body,
          headers,
          timeoutMs,
          maxResponseBytes: MAX_RESPONSE_BYTES,
          redirect: "error",
        });

      if (
        response.status >= 200 &&
        response.status < 300
      ) {
        await this.dependencies.deliveries.update(
          deliveryId,
          {
            status: "DELIVERED",
            httpStatus: response.status,
            transportAccepted: true,
            responseExcerpt: safeExcerpt(
              response.responseBody
            ),
            updatedAt: this.now().toISOString(),
          }
        );

        return {
          deliveryId,
          status: "DELIVERED",
          transportAccepted: true,
          httpStatus: response.status,
        };
      }

      const failure =
        classifyHttpFailure(response.status);

      if (
        failure.retryable &&
        subscription.maxAttempts > 1
      ) {
        return this.scheduleRetry({
          record,
          attempt: 1,
          maxAttempts: subscription.maxAttempts,
          failureCode: failure.code,
          httpStatus: response.status,
        });
      }

      await this.dependencies.deliveries.update(
        deliveryId,
        {
          status: "FAILED",
          httpStatus: response.status,
          failureCode: failure.code,
          transportAccepted: false,
          updatedAt: this.now().toISOString(),
        }
      );

      return {
        deliveryId,
        status: "FAILED",
        transportAccepted: false,
        httpStatus: response.status,
        reason: failure.code,
      };
    } catch {
      if (subscription.maxAttempts > 1) {
        return this.scheduleRetry({
          record,
          attempt: 1,
          maxAttempts: subscription.maxAttempts,
          failureCode: "TRANSPORT_ERROR",
        });
      }

      await this.dependencies.deliveries.update(
        deliveryId,
        {
          status: "FAILED",
          failureCode: "TRANSPORT_ERROR",
          transportAccepted: false,
          updatedAt: this.now().toISOString(),
        }
      );

      return {
        deliveryId,
        status: "FAILED",
        transportAccepted: false,
        reason: "TRANSPORT_ERROR",
      };
    }
  }

  private async scheduleRetry(input: {
    record: OutboundDeliveryRecord;
    attempt: number;
    maxAttempts: number;
    failureCode: string;
    httpStatus?: number;
  }): Promise<OutboundDeliveryResult> {
    if (input.attempt >= input.maxAttempts) {
      await this.dependencies.deliveries.update(
        input.record.id,
        {
          status: "FAILED",
          failureCode: input.failureCode,
          httpStatus: input.httpStatus,
          updatedAt: this.now().toISOString(),
        }
      );

      return {
        deliveryId: input.record.id,
        status: "FAILED",
        transportAccepted: false,
        reason: input.failureCode,
      };
    }

    const retryAt = new Date(
      this.now().getTime() +
      calculateRetryDelayMs(input.attempt)
    );

    await this.dependencies.deliveries.update(
      input.record.id,
      {
        status: "RETRY_SCHEDULED",
        attempt: input.attempt,
        failureCode: input.failureCode,
        httpStatus: input.httpStatus,
        nextAttemptAt: retryAt.toISOString(),
        updatedAt: this.now().toISOString(),
      }
    );

    await this.dependencies.retryScheduler.schedule({
      deliveryId: input.record.id,
      attempt: input.attempt + 1,
      runAt: retryAt,
    });

    return {
      deliveryId: input.record.id,
      status: "RETRY_SCHEDULED",
      transportAccepted: false,
      httpStatus: input.httpStatus,
      retryAt: retryAt.toISOString(),
      reason: input.failureCode,
    };
  }

  private async blockDelivery(
    record: OutboundDeliveryRecord,
    reason: string
  ): Promise<OutboundDeliveryResult> {
    await this.dependencies.deliveries.update(
      record.id,
      {
        status: "BLOCKED",
        failureCode: reason,
        transportAccepted: false,
        updatedAt: this.now().toISOString(),
      }
    );

    return {
      deliveryId: record.id,
      status: "BLOCKED",
      transportAccepted: false,
      reason,
    };
  }
}

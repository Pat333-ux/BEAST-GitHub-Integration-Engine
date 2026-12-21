
/**
 * BEAST GitHub Integration Engine
 * File: src/integrations/webhooks/webhook.inbound.service.ts
 *
 * Coordinates secure inbound webhook intake.
 *
 * Processing sequence:
 * 1. Validate provider configuration and request metadata.
 * 2. Enforce payload size and event type restrictions.
 * 3. Verify the provider signature against the raw request body.
 * 4. Check provider-scoped idempotency.
 * 5. Check provider event replay protection.
 * 6. Persist an accepted receipt.
 * 7. Return an acknowledgement for asynchronous processing.
 *
 * IMPORTANT:
 * An accepted receipt is not proof that a business operation
 * or agency transaction has been completed.
 */

import {
  createHash,
  randomUUID,
} from "node:crypto";

import {
  webhookProviderConfigurationSchema,
  inboundWebhookEnvelopeMetadataSchema,
} from "./webhook.schema";

import {
  WebhookSignatureVerifier,
  type WebhookVerificationKey,
} from "./webhook.signature";

import {
  WebhookIdempotencyService,
} from "./webhook.idempotency";

import {
  WebhookReplayProtectionService,
} from "./webhook.replay-protection";

import type {
  InboundWebhookEnvelope,
  WebhookAcknowledgement,
  WebhookPayloadFormat,
  WebhookProcessingStatus,
  WebhookProviderConfiguration,
  WebhookReceiptRecord,
} from "./webhook.types";

export interface InboundWebhookReceiptRepository {
  /**
   * Persist a receipt durably before acknowledging acceptance.
   */
  create(
    receipt: WebhookReceiptRecord
  ): Promise<WebhookReceiptRecord>;

  findByIdempotencyKey(
    providerId: string,
    idempotencyKey: string
  ): Promise<WebhookReceiptRecord | undefined>;
}

export interface InboundWebhookKeyResolver {
  resolve(
    providerId: string,
    keyVersion?: string
  ): Promise<WebhookVerificationKey | undefined>;
}

export interface InboundWebhookProviderResolver {
  resolve(
    providerId: string
  ): Promise<WebhookProviderConfiguration | undefined>;
}

export interface InboundWebhookQueue {
  /**
   * Queue a receipt for asynchronous processing.
   *
   * Implementations must be idempotent by receipt ID.
   * For production, prefer a transactional outbox so a persisted
   * receipt cannot be stranded if queue publication fails.
   */
  enqueue(input: {
    readonly receiptId: string;
    readonly providerId: string;
    readonly eventType: string;
    readonly correlationId: string;
  }): Promise<void>;
}

export interface InboundWebhookServiceDependencies {
  readonly providers: InboundWebhookProviderResolver;
  readonly keys: InboundWebhookKeyResolver;
  readonly receipts: InboundWebhookReceiptRepository;
  readonly queue: InboundWebhookQueue;
  readonly idempotency: WebhookIdempotencyService;
  readonly replayProtection: WebhookReplayProtectionService;
  readonly signatureVerifier: WebhookSignatureVerifier;
}

export interface InboundWebhookServiceOptions {
  readonly maximumPayloadBytes?: number;
}

export interface InboundWebhookRequest {
  readonly envelope: InboundWebhookEnvelope;
  readonly eventType: string;
  readonly payloadFormat: WebhookPayloadFormat;
  readonly providerEventId?: string;
  readonly keyVersion?: string;
}

export class InboundWebhookError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly httpStatus: number
  ) {
    super(message);
    this.name = "InboundWebhookError";
  }
}

const DEFAULT_MAXIMUM_PAYLOAD_BYTES = 1_048_576;

const PROCESSING_PENDING: WebhookProcessingStatus = "PENDING";

function hashPayload(rawBody: Uint8Array): string {
  return createHash("sha256")
    .update(rawBody)
    .digest("hex");
}

function isValidEventType(
  eventType: string,
  allowedEventTypes: readonly string[]
): boolean {
  return allowedEventTypes.includes(eventType);
}

function getIdempotencyKey(
  request: InboundWebhookRequest
): string {
  const headerKey =
    request.envelope.headers.idempotencyKey;

  if (headerKey) {
    return headerKey;
  }

  const deliveryId =
    request.envelope.headers.providerDeliveryId;

  if (deliveryId) {
    return deliveryId;
  }

  const eventId =
    request.providerEventId ??
    request.envelope.headers.providerEventId;

  if (eventId) {
    return eventId;
  }

  throw new InboundWebhookError(
    "A provider event ID or idempotency key is required.",
    "MISSING_IDEMPOTENCY_KEY",
    400
  );
}

function getPayloadFormat(
  contentType: string
): WebhookPayloadFormat | undefined {
  const normalized = contentType
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (
    normalized === "application/json" ||
    normalized.endsWith("+json")
  ) {
    return "JSON";
  }

  if (
    normalized ===
    "application/x-www-form-urlencoded"
  ) {
    return "FORM_URLENCODED";
  }

  if (
    normalized === "application/xml" ||
    normalized === "text/xml" ||
    normalized.endsWith("+xml")
  ) {
    return "XML";
  }

  if (
    normalized === "application/octet-stream"
  ) {
    return "BINARY";
  }

  return undefined;
}

function createReceipt(
  request: InboundWebhookRequest,
  status: WebhookReceiptRecord["status"],
  signatureVerified: boolean,
  idempotencyKey: string
): WebhookReceiptRecord {
  const now = new Date();

  return {
    receiptId: randomUUID(),
    providerId: request.envelope.providerId,
    providerEventId:
      request.providerEventId ??
      request.envelope.headers.providerEventId,
    providerDeliveryId:
      request.envelope.headers.providerDeliveryId,
    idempotencyKey,
    requestId: request.envelope.requestId,
    correlationId:
      request.envelope.correlationId ??
      randomUUID(),
    eventType: request.eventType,
    receivedAt: now.toISOString(),
    status,
    signatureVerified,
    payloadFormat: request.payloadFormat,
    payloadHash: hashPayload(request.envelope.rawBody),
    payloadSizeBytes:
      request.envelope.rawBody.byteLength,
  };
}

function acknowledgement(
  receiptId: string,
  accepted: boolean,
  receiptStatus: WebhookReceiptRecord["status"],
  processingStatus: WebhookProcessingStatus,
  receivedAt: string,
  correlationId: string,
  message: string
): WebhookAcknowledgement {
  return {
    receiptId,
    accepted,
    receiptStatus,
    processingStatus,
    receivedAt,
    correlationId,
    message,
  };
}

export class InboundWebhookService {
  private readonly maximumPayloadBytes: number;

  constructor(
    private readonly dependencies:
      InboundWebhookServiceDependencies,
    options: InboundWebhookServiceOptions = {}
  ) {
    this.maximumPayloadBytes =
      options.maximumPayloadBytes ??
      DEFAULT_MAXIMUM_PAYLOAD_BYTES;

    if (
      !Number.isInteger(this.maximumPayloadBytes) ||
      this.maximumPayloadBytes < 1 ||
      this.maximumPayloadBytes > 10_485_760
    ) {
      throw new Error(
        "Maximum payload size must be between 1 byte and 10 MB."
      );
    }
  }

  async receive(
    request: InboundWebhookRequest
  ): Promise<WebhookAcknowledgement> {
    const envelope = request.envelope;

    const metadataValidation =
      inboundWebhookEnvelopeMetadataSchema.safeParse({
        providerId: envelope.providerId,
        receivedAt: envelope.receivedAt,
        requestId: envelope.requestId,
        correlationId: envelope.correlationId,
        method: envelope.method,
        path: envelope.path,
        headers: envelope.headers,
        contentType: envelope.contentType,
        remoteAddress: envelope.remoteAddress,
      });

    if (!metadataValidation.success) {
      throw new InboundWebhookError(
        "Invalid webhook request metadata.",
        "INVALID_REQUEST_METADATA",
        400
      );
    }

    if (envelope.method !== "POST") {
      throw new InboundWebhookError(
        "Webhook endpoint only accepts POST requests.",
        "METHOD_NOT_ALLOWED",
        405
      );
    }

    if (
      envelope.rawBody.byteLength === 0 ||
      envelope.rawBody.byteLength >
        this.maximumPayloadBytes
    ) {
      throw new InboundWebhookError(
        "Webhook payload is empty or exceeds the configured size limit.",
        "INVALID_PAYLOAD_SIZE",
        413
      );
    }

    const provider =
      await this.dependencies.providers.resolve(
        envelope.providerId
      );

    if (!provider) {
      throw new InboundWebhookError(
        "Webhook provider is not registered.",
        "UNKNOWN_PROVIDER",
        404
      );
    }

    const providerValidation =
      webhookProviderConfigurationSchema.safeParse(
        provider
      );

    if (!providerValidation.success) {
      throw new InboundWebhookError(
        "Webhook provider configuration is invalid.",
        "INVALID_PROVIDER_CONFIGURATION",
        500
      );
    }

    if (!provider.enabled) {
      throw new InboundWebhookError(
        "Webhook provider is not enabled.",
        "PROVIDER_DISABLED",
        403
      );
    }

    if (
      envelope.rawBody.byteLength >
      provider.maximumPayloadBytes
    ) {
      throw new InboundWebhookError(
        "Payload exceeds the provider-specific size limit.",
        "PROVIDER_PAYLOAD_LIMIT_EXCEEDED",
        413
      );
    }

    if (
      !isValidEventType(
        request.eventType,
        provider.allowedEventTypes
      )
    ) {
      throw new InboundWebhookError(
        "Event type is not allowed for this provider.",
        "EVENT_TYPE_NOT_ALLOWED",
        400
      );
    }

    const detectedFormat = getPayloadFormat(
      envelope.contentType
    );

    if (
      !detectedFormat ||
      detectedFormat !== request.payloadFormat ||
      !provider.acceptedPayloadFormats.includes(
        detectedFormat
      )
    ) {
      throw new InboundWebhookError(
        "Webhook payload format is not accepted.",
        "UNSUPPORTED_PAYLOAD_FORMAT",
        415
      );
    }

    const idempotencyKey = getIdempotencyKey(request);

    const key = await this.dependencies.keys.resolve(
      provider.providerId,
      request.keyVersion
    );

    if (!key) {
      throw new InboundWebhookError(
        "Webhook verification key is unavailable.",
        "VERIFICATION_KEY_UNAVAILABLE",
        401
      );
    }

    const signatureResult =
      this.dependencies.signatureVerifier.verify({
        provider,
        rawBody: envelope.rawBody,
        signature: envelope.headers.signature,
        timestamp:
          envelope.headers.signatureTimestamp,
        keyVersion: request.keyVersion,
        key,
        receivedAt: new Date(),
      });

    if (!signatureResult.verified) {
      throw new InboundWebhookError(
        "Webhook signature verification failed.",
        signatureResult.failureCode ??
          "SIGNATURE_VERIFICATION_FAILED",
        401
      );
    }

    const idempotencyResult =
      await this.dependencies.idempotency.check({
        providerId: provider.providerId,
        idempotencyKey,
        rawBody: envelope.rawBody,
      });

    if (idempotencyResult.decision === "DUPLICATE") {
      const existingReceipt =
        await this.dependencies.receipts.findByIdempotencyKey(
          provider.providerId,
          idempotencyKey
        );

      if (!existingReceipt) {
        throw new InboundWebhookError(
          "Duplicate event exists without a persisted receipt.",
          "IDEMPOTENCY_RECEIPT_MISSING",
          503
        );
      }

      return acknowledgement(
        existingReceipt.receiptId,
        true,
        "ACCEPTED",
        PROCESSING_PENDING,
        existingReceipt.receivedAt,
        existingReceipt.correlationId ??
          existingReceipt.requestId,
        "Duplicate delivery acknowledged; existing receipt retained."
      );
    }

    if (idempotencyResult.decision === "CONFLICT") {
      throw new InboundWebhookError(
        "Idempotency key was reused with different content.",
        "IDEMPOTENCY_CONFLICT",
        409
      );
    }

    const eventId =
      request.providerEventId ??
      envelope.headers.providerEventId ??
      idempotencyKey;

    const replayResult =
      await this.dependencies.replayProtection.check({
        providerId: provider.providerId,
        eventId,
        timestamp:
          envelope.headers.signatureTimestamp ?? "",
        payloadHash: hashPayload(envelope.rawBody),
      });

    if (!replayResult.accepted) {
      throw new InboundWebhookError(
        replayResult.reason ??
          "Webhook replay protection rejected the event.",
        `REPLAY_${replayResult.decision}`,
        409
      );
    }

    const receipt = createReceipt(
      request,
      "ACCEPTED",
      true,
      idempotencyKey
    );

    const persistedReceipt =
      await this.dependencies.receipts.create(receipt);

    try {
      await this.dependencies.queue.enqueue({
        receiptId: persistedReceipt.receiptId,
        providerId: persistedReceipt.providerId,
        eventType: persistedReceipt.eventType,
        correlationId:
          persistedReceipt.correlationId ??
          persistedReceipt.requestId,
      });
    } catch {
      /**
       * The receipt is already durable.
       * A production transactional outbox should ensure eventual
       * queue publication without losing accepted events.
       */
      throw new InboundWebhookError(
        "Webhook receipt was stored but queue publication failed.",
        "WEBHOOK_QUEUE_UNAVAILABLE",
        503
      );
    }

    return acknowledgement(
      persistedReceipt.receiptId,
      true,
      "ACCEPTED",
      "QUEUED",
      persistedReceipt.receivedAt,
      persistedReceipt.correlationId ??
        persistedReceipt.requestId,
      "Webhook accepted and queued for asynchronous processing."
    );
  }
}


/**
 * BEAST GitHub Integration Engine
 * File: src/integrations/webhooks/webhook.types.ts
 *
 * Shared contracts for secure inbound and outbound webhook processing.
 *
 * IMPORTANT:
 * - A received webhook is not proof that its business event was completed.
 * - External provider access requires documented authorization.
 * - Raw payloads and secrets must not be written to application logs.
 */

export type WebhookProviderId = string;

export type WebhookEventId = string;

export type WebhookDeliveryId = string;

export type WebhookSubscriptionId = string;

export type WebhookCorrelationId = string;

export type WebhookSignatureAlgorithm =
  | "HMAC_SHA256"
  | "HMAC_SHA512"
  | "ED25519"
  | "PROVIDER_MANAGED"
  | "UNSUPPORTED";

export type WebhookAuthenticationMethod =
  | "HMAC"
  | "ED25519"
  | "BEARER_TOKEN"
  | "MUTUAL_TLS"
  | "PROVIDER_MANAGED"
  | "NONE";

export type InboundWebhookReceiptStatus =
  | "RECEIVED"
  | "SIGNATURE_VERIFIED"
  | "ACCEPTED"
  | "REJECTED"
  | "DUPLICATE"
  | "QUARANTINED";

export type WebhookProcessingStatus =
  | "PENDING"
  | "QUEUED"
  | "PROCESSING"
  | "SUCCEEDED"
  | "FAILED"
  | "RETRY_PENDING"
  | "DEAD_LETTERED"
  | "CANCELLED";

export type OutboundWebhookDeliveryStatus =
  | "PENDING"
  | "SENDING"
  | "DELIVERED"
  | "RETRY_PENDING"
  | "FAILED"
  | "DEAD_LETTERED"
  | "CANCELLED";

export type WebhookSubscriptionStatus =
  | "DRAFT"
  | "ACTIVE"
  | "PAUSED"
  | "SUSPENDED"
  | "RETIRED";

export type WebhookPayloadFormat =
  | "JSON"
  | "FORM_URLENCODED"
  | "XML"
  | "BINARY";

export interface WebhookRequestHeaders {
  /**
   * Header names should be normalized to lowercase.
   * Sensitive header values must be excluded from logs.
   */
  readonly contentType?: string;
  readonly userAgent?: string;
  readonly providerEventId?: string;
  readonly providerDeliveryId?: string;
  readonly signature?: string;
  readonly signatureTimestamp?: string;
  readonly idempotencyKey?: string;
  readonly requestId?: string;
}

export interface WebhookProviderConfiguration {
  readonly providerId: WebhookProviderId;
  readonly providerName: string;
  readonly authenticationMethod: WebhookAuthenticationMethod;
  readonly signatureAlgorithm: WebhookSignatureAlgorithm;
  readonly signatureHeaderName?: string;
  readonly timestampHeaderName?: string;
  readonly eventIdHeaderName?: string;
  readonly allowedEventTypes: readonly string[];
  readonly acceptedPayloadFormats: readonly WebhookPayloadFormat[];
  readonly maximumPayloadBytes: number;
  readonly clockToleranceSeconds: number;
  readonly enabled: boolean;
  readonly authorizationReference?: string;
}

export interface InboundWebhookEnvelope {
  readonly providerId: WebhookProviderId;
  readonly receivedAt: string;
  readonly requestId: string;
  readonly correlationId?: WebhookCorrelationId;
  readonly method: "POST";
  readonly path: string;
  readonly headers: WebhookRequestHeaders;

  /**
   * Exact request bytes used for signature verification.
   * Do not parse and reserialize before verifying signatures.
   */
  readonly rawBody: Uint8Array;

  readonly contentType: string;
  readonly remoteAddress?: string;
}

export interface WebhookSignatureVerificationResult {
  readonly verified: boolean;
  readonly algorithm: WebhookSignatureAlgorithm;
  readonly providerId: WebhookProviderId;
  readonly verifiedAt: string;
  readonly keyVersion?: string;
  readonly failureCode?: WebhookSignatureFailureCode;
}

export type WebhookSignatureFailureCode =
  | "MISSING_SIGNATURE"
  | "INVALID_SIGNATURE_FORMAT"
  | "INVALID_SIGNATURE"
  | "MISSING_TIMESTAMP"
  | "INVALID_TIMESTAMP"
  | "TIMESTAMP_OUTSIDE_TOLERANCE"
  | "UNKNOWN_KEY_VERSION"
  | "PROVIDER_NOT_CONFIGURED"
  | "UNSUPPORTED_ALGORITHM"
  | "VERIFICATION_ERROR";

export interface WebhookReceiptRecord {
  readonly receiptId: string;
  readonly providerId: WebhookProviderId;
  readonly providerEventId?: WebhookEventId;
  readonly providerDeliveryId?: WebhookDeliveryId;
  readonly idempotencyKey: string;
  readonly requestId: string;
  readonly correlationId?: WebhookCorrelationId;
  readonly eventType: string;
  readonly receivedAt: string;
  readonly status: InboundWebhookReceiptStatus;
  readonly signatureVerified: boolean;
  readonly payloadFormat: WebhookPayloadFormat;
  readonly payloadHash: string;
  readonly payloadSizeBytes: number;
  readonly rejectionReason?: string;
}

export interface WebhookProcessingRecord {
  readonly processingId: string;
  readonly receiptId: string;
  readonly providerId: WebhookProviderId;
  readonly eventType: string;
  readonly status: WebhookProcessingStatus;
  readonly attemptCount: number;
  readonly maximumAttempts: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly startedAt?: string;
  readonly completedAt?: string;
  readonly nextAttemptAt?: string;
  readonly lastErrorCode?: string;
  readonly resultReference?: string;
}

export interface WebhookIdempotencyRecord {
  readonly idempotencyKey: string;
  readonly providerId: WebhookProviderId;
  readonly payloadHash: string;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly expiresAt: string;
  readonly receiptId: string;
  readonly duplicateCount: number;
}

export interface WebhookReplayMetadata {
  readonly providerId: WebhookProviderId;
  readonly eventTimestamp: string;
  readonly receivedTimestamp: string;
  readonly toleranceSeconds: number;
  readonly withinAllowedWindow: boolean;
  readonly replayDetected: boolean;
}

export interface WebhookRetryPolicy {
  readonly maximumAttempts: number;
  readonly initialDelaySeconds: number;
  readonly maximumDelaySeconds: number;
  readonly multiplier: number;
  readonly jitterEnabled: boolean;
}

export interface OutboundWebhookSubscription {
  readonly subscriptionId: WebhookSubscriptionId;
  readonly name: string;
  readonly destinationUrl: string;
  readonly subscribedEventTypes: readonly string[];
  readonly status: WebhookSubscriptionStatus;
  readonly authenticationMethod: WebhookAuthenticationMethod;
  readonly secretReference?: string;
  readonly retryPolicy: WebhookRetryPolicy;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly ownerReference: string;
  readonly authorizationReference?: string;
}

export interface OutboundWebhookDeliveryRecord {
  readonly deliveryId: WebhookDeliveryId;
  readonly subscriptionId: WebhookSubscriptionId;
  readonly eventId: WebhookEventId;
  readonly eventType: string;
  readonly status: OutboundWebhookDeliveryStatus;
  readonly attemptCount: number;
  readonly maximumAttempts: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly nextAttemptAt?: string;
  readonly deliveredAt?: string;
  readonly responseStatusCode?: number;
  readonly lastErrorCode?: string;
  readonly correlationId?: WebhookCorrelationId;
}

export interface WebhookEvent {
  readonly eventId: WebhookEventId;
  readonly providerId: WebhookProviderId;
  readonly eventType: string;
  readonly occurredAt: string;
  readonly receivedAt: string;
  readonly correlationId?: WebhookCorrelationId;
  readonly schemaVersion: string;
  readonly payloadHash: string;
  readonly dataClassification: string;
}

export interface WebhookAcknowledgement {
  readonly receiptId: string;
  readonly accepted: boolean;
  readonly receiptStatus: InboundWebhookReceiptStatus;
  readonly processingStatus: WebhookProcessingStatus;
  readonly receivedAt: string;
  readonly correlationId?: WebhookCorrelationId;

  /**
   * Accepted means the event passed intake checks and was recorded
   * for processing. It does not mean the requested business action
   * has been completed.
   */
  readonly message: string;
}

export interface WebhookProcessingResult {
  readonly processingId: string;
  readonly receiptId: string;
  readonly status: WebhookProcessingStatus;
  readonly completedAt?: string;
  readonly resultReference?: string;
  readonly errorCode?: string;
}

export interface WebhookSafeLogMetadata {
  readonly providerId: WebhookProviderId;
  readonly receiptId?: string;
  readonly deliveryId?: string;
  readonly eventType?: string;
  readonly requestId?: string;
  readonly correlationId?: string;
  readonly status?: string;
  readonly errorCode?: string;

  /**
   * Never include raw payloads, authorization headers,
   * signatures, access tokens, secrets, or resident PII.
   */
}

export interface WebhookProviderHealth {
  readonly providerId: WebhookProviderId;
  readonly checkedAt: string;
  readonly configured: boolean;
  readonly enabled: boolean;
  readonly lastSuccessfulReceiptAt?: string;
  readonly lastSuccessfulDeliveryAt?: string;
  readonly consecutiveFailures: number;
  readonly status:
    | "UNKNOWN"
    | "HEALTHY"
    | "DEGRADED"
    | "UNAVAILABLE"
    | "DISABLED";
}

export interface WebhookAuthorizationContext {
  readonly actorId: string;
  readonly actorType: "SYSTEM" | "SERVICE" | "ADMINISTRATOR";
  readonly permission: string;
  readonly authorizationReference: string;
  readonly approvedAt?: string;
  readonly expiresAt?: string;
}

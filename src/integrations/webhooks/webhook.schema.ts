
/**
 * BEAST GitHub Integration Engine
 * File: src/integrations/webhooks/webhook.schema.ts
 *
 * Runtime validation schemas for webhook infrastructure.
 *
 * Validation does not establish provider authorization.
 * Authorization and destination security must be enforced separately.
 */

import { z } from "zod";

const identifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/);

const timestampSchema = z
  .string()
  .datetime({ offset: true });

const safeReferenceSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(
    (value) => !/[\r\n]/.test(value),
    "References cannot contain line breaks."
  );

const boundedTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(500);

const eventTypeSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/,
    "Invalid event type."
  );

export const webhookSignatureAlgorithmSchema = z.enum([
  "HMAC_SHA256",
  "HMAC_SHA512",
  "ED25519",
  "PROVIDER_MANAGED",
  "UNSUPPORTED",
]);

export const webhookAuthenticationMethodSchema = z.enum([
  "HMAC",
  "ED25519",
  "BEARER_TOKEN",
  "MUTUAL_TLS",
  "PROVIDER_MANAGED",
  "NONE",
]);

export const webhookReceiptStatusSchema = z.enum([
  "RECEIVED",
  "SIGNATURE_VERIFIED",
  "ACCEPTED",
  "REJECTED",
  "DUPLICATE",
  "QUARANTINED",
]);

export const webhookProcessingStatusSchema = z.enum([
  "PENDING",
  "QUEUED",
  "PROCESSING",
  "SUCCEEDED",
  "FAILED",
  "RETRY_PENDING",
  "DEAD_LETTERED",
  "CANCELLED",
]);

export const webhookDeliveryStatusSchema = z.enum([
  "PENDING",
  "SENDING",
  "DELIVERED",
  "RETRY_PENDING",
  "FAILED",
  "DEAD_LETTERED",
  "CANCELLED",
]);

export const webhookSubscriptionStatusSchema = z.enum([
  "DRAFT",
  "ACTIVE",
  "PAUSED",
  "SUSPENDED",
  "RETIRED",
]);

export const webhookPayloadFormatSchema = z.enum([
  "JSON",
  "FORM_URLENCODED",
  "XML",
  "BINARY",
]);

export const webhookRetryPolicySchema = z
  .object({
    maximumAttempts: z.number().int().min(1).max(20),
    initialDelaySeconds: z.number().int().min(1).max(3600),
    maximumDelaySeconds: z.number().int().min(1).max(86400),
    multiplier: z.number().min(1).max(10),
    jitterEnabled: z.boolean(),
  })
  .strict()
  .superRefine((policy, context) => {
    if (
      policy.maximumDelaySeconds <
      policy.initialDelaySeconds
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["maximumDelaySeconds"],
        message:
          "Maximum delay must be greater than or equal to initial delay.",
      });
    }
  });

export const webhookProviderConfigurationSchema = z
  .object({
    providerId: identifierSchema,
    providerName: boundedTextSchema,
    authenticationMethod:
      webhookAuthenticationMethodSchema,
    signatureAlgorithm:
      webhookSignatureAlgorithmSchema,
    signatureHeaderName: z
      .string()
      .trim()
      .min(1)
      .max(150)
      .optional(),
    timestampHeaderName: z
      .string()
      .trim()
      .min(1)
      .max(150)
      .optional(),
    eventIdHeaderName: z
      .string()
      .trim()
      .min(1)
      .max(150)
      .optional(),
    allowedEventTypes: z
      .array(eventTypeSchema)
      .max(500),
    acceptedPayloadFormats: z
      .array(webhookPayloadFormatSchema)
      .min(1)
      .max(4),
    maximumPayloadBytes: z
      .number()
      .int()
      .min(1)
      .max(10_485_760),
    clockToleranceSeconds: z
      .number()
      .int()
      .min(1)
      .max(3600),
    enabled: z.boolean(),
    authorizationReference:
      safeReferenceSchema.optional(),
  })
  .strict()
  .superRefine((configuration, context) => {
    if (
      configuration.authenticationMethod === "HMAC" &&
      configuration.signatureAlgorithm !== "HMAC_SHA256" &&
      configuration.signatureAlgorithm !== "HMAC_SHA512"
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["signatureAlgorithm"],
        message:
          "HMAC authentication requires an HMAC signature algorithm.",
      });
    }

    if (
      configuration.authenticationMethod === "ED25519" &&
      configuration.signatureAlgorithm !== "ED25519"
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["signatureAlgorithm"],
        message:
          "ED25519 authentication requires the ED25519 algorithm.",
      });
    }

    if (
      configuration.enabled &&
      configuration.authenticationMethod === "NONE"
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["authenticationMethod"],
        message:
          "Enabled webhook providers cannot use unauthenticated intake.",
      });
    }

    if (
      configuration.enabled &&
      !configuration.authorizationReference
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["authorizationReference"],
        message:
          "Enabled providers require a documented authorization reference.",
      });
    }

    const uniqueEvents = new Set(
      configuration.allowedEventTypes
    );

    if (
      uniqueEvents.size !==
      configuration.allowedEventTypes.length
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["allowedEventTypes"],
        message: "Event types must be unique.",
      });
    }
  });

export const webhookRequestHeadersSchema = z
  .object({
    contentType: z.string().max(200).optional(),
    userAgent: z.string().max(500).optional(),
    providerEventId: identifierSchema.optional(),
    providerDeliveryId: identifierSchema.optional(),
    signature: z.string().max(4096).optional(),
    signatureTimestamp: z.string().max(100).optional(),
    idempotencyKey: identifierSchema.optional(),
    requestId: identifierSchema.optional(),
  })
  .strict();

export const inboundWebhookEnvelopeMetadataSchema = z
  .object({
    providerId: identifierSchema,
    receivedAt: timestampSchema,
    requestId: identifierSchema,
    correlationId: identifierSchema.optional(),
    method: z.literal("POST"),
    path: z.string().min(1).max(2048),
    headers: webhookRequestHeadersSchema,
    contentType: z.string().min(1).max(200),
    remoteAddress: z.string().max(100).optional(),
  })
  .strict();

export const webhookSignatureVerificationResultSchema = z
  .object({
    verified: z.boolean(),
    algorithm: webhookSignatureAlgorithmSchema,
    providerId: identifierSchema,
    verifiedAt: timestampSchema,
    keyVersion: boundedTextSchema.optional(),
    failureCode: z
      .enum([
        "MISSING_SIGNATURE",
        "INVALID_SIGNATURE_FORMAT",
        "INVALID_SIGNATURE",
        "MISSING_TIMESTAMP",
        "INVALID_TIMESTAMP",
        "TIMESTAMP_OUTSIDE_TOLERANCE",
        "UNKNOWN_KEY_VERSION",
        "PROVIDER_NOT_CONFIGURED",
        "UNSUPPORTED_ALGORITHM",
        "VERIFICATION_ERROR",
      ])
      .optional(),
  })
  .strict()
  .superRefine((result, context) => {
    if (result.verified && result.failureCode) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["failureCode"],
        message:
          "A successful verification cannot contain a failure code.",
      });
    }

    if (!result.verified && !result.failureCode) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["failureCode"],
        message:
          "A failed verification must identify its failure code.",
      });
    }
  });

export const webhookReceiptRecordSchema = z
  .object({
    receiptId: identifierSchema,
    providerId: identifierSchema,
    providerEventId: identifierSchema.optional(),
    providerDeliveryId: identifierSchema.optional(),
    idempotencyKey: identifierSchema,
    requestId: identifierSchema,
    correlationId: identifierSchema.optional(),
    eventType: eventTypeSchema,
    receivedAt: timestampSchema,
    status: webhookReceiptStatusSchema,
    signatureVerified: z.boolean(),
    payloadFormat: webhookPayloadFormatSchema,
    payloadHash: z
      .string()
      .regex(/^[a-fA-F0-9]{64,128}$/),
    payloadSizeBytes: z
      .number()
      .int()
      .min(0)
      .max(10_485_760),
    rejectionReason: z.string().max(1000).optional(),
  })
  .strict()
  .superRefine((receipt, context) => {
    if (
      receipt.status === "SIGNATURE_VERIFIED" ||
      receipt.status === "ACCEPTED"
    ) {
      if (!receipt.signatureVerified) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["signatureVerified"],
          message:
            "Verified or accepted receipts require a verified signature.",
        });
      }
    }

    if (
      receipt.status === "REJECTED" &&
      !receipt.rejectionReason
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rejectionReason"],
        message:
          "Rejected receipts require a rejection reason.",
      });
    }
  });

export const webhookProcessingRecordSchema = z
  .object({
    processingId: identifierSchema,
    receiptId: identifierSchema,
    providerId: identifierSchema,
    eventType: eventTypeSchema,
    status: webhookProcessingStatusSchema,
    attemptCount: z.number().int().min(0).max(1000),
    maximumAttempts: z.number().int().min(1).max(20),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    startedAt: timestampSchema.optional(),
    completedAt: timestampSchema.optional(),
    nextAttemptAt: timestampSchema.optional(),
    lastErrorCode: identifierSchema.optional(),
    resultReference: safeReferenceSchema.optional(),
  })
  .strict()
  .superRefine((record, context) => {
    if (record.attemptCount > record.maximumAttempts) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["attemptCount"],
        message:
          "Attempt count cannot exceed maximum attempts.",
      });
    }

    if (
      record.status === "SUCCEEDED" &&
      !record.completedAt
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["completedAt"],
        message:
          "Successful processing requires a completion timestamp.",
      });
    }
  });

export const webhookIdempotencyRecordSchema = z
  .object({
    idempotencyKey: identifierSchema,
    providerId: identifierSchema,
    payloadHash: z
      .string()
      .regex(/^[a-fA-F0-9]{64,128}$/),
    firstSeenAt: timestampSchema,
    lastSeenAt: timestampSchema,
    expiresAt: timestampSchema,
    receiptId: identifierSchema,
    duplicateCount: z.number().int().min(0),
  })
  .strict()
  .superRefine((record, context) => {
    if (
      Date.parse(record.expiresAt) <
      Date.parse(record.firstSeenAt)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["expiresAt"],
        message:
          "Expiration cannot precede the first-seen timestamp.",
      });
    }
  });

export const webhookReplayMetadataSchema = z
  .object({
    providerId: identifierSchema,
    eventTimestamp: timestampSchema,
    receivedTimestamp: timestampSchema,
    toleranceSeconds: z.number().int().min(1).max(3600),
    withinAllowedWindow: z.boolean(),
    replayDetected: z.boolean(),
  })
  .strict();

export const outboundWebhookSubscriptionSchema = z
  .object({
    subscriptionId: identifierSchema,
    name: boundedTextSchema,
    destinationUrl: z.string().url().max(2048),
    subscribedEventTypes: z
      .array(eventTypeSchema)
      .min(1)
      .max(500),
    status: webhookSubscriptionStatusSchema,
    authenticationMethod:
      webhookAuthenticationMethodSchema,
    secretReference: safeReferenceSchema.optional(),
    retryPolicy: webhookRetryPolicySchema,
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    ownerReference: safeReferenceSchema,
    authorizationReference: safeReferenceSchema.optional(),
  })
  .strict()
  .superRefine((subscription, context) => {
    let destination: URL | undefined;

    try {
      destination = new URL(subscription.destinationUrl);
    } catch {
      destination = undefined;
    }

    if (
      destination &&
      destination.protocol !== "https:"
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["destinationUrl"],
        message:
          "Outbound webhook destinations must use HTTPS.",
      });
    }

    if (
      subscription.status === "ACTIVE" &&
      !subscription.authorizationReference
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["authorizationReference"],
        message:
          "Active subscriptions require documented authorization.",
      });
    }

    if (
      subscription.authenticationMethod === "HMAC" &&
      !subscription.secretReference
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["secretReference"],
        message:
          "HMAC subscriptions require a secret-manager reference.",
      });
    }
  });

export const outboundWebhookDeliveryRecordSchema = z
  .object({
    deliveryId: identifierSchema,
    subscriptionId: identifierSchema,
    eventId: identifierSchema,
    eventType: eventTypeSchema,
    status: webhookDeliveryStatusSchema,
    attemptCount: z.number().int().min(0).max(1000),
    maximumAttempts: z.number().int().min(1).max(20),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    nextAttemptAt: timestampSchema.optional(),
    deliveredAt: timestampSchema.optional(),
    responseStatusCode: z.number().int().min(100).max(599).optional(),
    lastErrorCode: identifierSchema.optional(),
    correlationId: identifierSchema.optional(),
  })
  .strict()
  .superRefine((delivery, context) => {
    if (delivery.attemptCount > delivery.maximumAttempts) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["attemptCount"],
        message:
          "Attempt count cannot exceed maximum attempts.",
      });
    }

    if (
      delivery.status === "DELIVERED" &&
      !delivery.deliveredAt
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["deliveredAt"],
        message:
          "Delivered records require a delivery timestamp.",
      });
    }
  });

export const webhookEventSchema = z
  .object({
    eventId: identifierSchema,
    providerId: identifierSchema,
    eventType: eventTypeSchema,
    occurredAt: timestampSchema,
    receivedAt: timestampSchema,
    correlationId: identifierSchema.optional(),
    schemaVersion: boundedTextSchema,
    payloadHash: z
      .string()
      .regex(/^[a-fA-F0-9]{64,128}$/),
    dataClassification: z.enum([
      "PUBLIC",
      "INTERNAL",
      "CONFIDENTIAL",
      "RESTRICTED",
    ]),
  })
  .strict();

export const webhookAcknowledgementSchema = z
  .object({
    receiptId: identifierSchema,
    accepted: z.boolean(),
    receiptStatus: webhookReceiptStatusSchema,
    processingStatus: webhookProcessingStatusSchema,
    receivedAt: timestampSchema,
    correlationId: identifierSchema.optional(),
    message: boundedTextSchema,
  })
  .strict()
  .superRefine((acknowledgement, context) => {
    if (
      acknowledgement.accepted &&
      acknowledgement.receiptStatus !== "ACCEPTED"
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["receiptStatus"],
        message:
          "Accepted acknowledgements must use ACCEPTED receipt status.",
      });
    }
  });

export const webhookAuthorizationContextSchema = z
  .object({
    actorId: identifierSchema,
    actorType: z.enum([
      "SYSTEM",
      "SERVICE",
      "ADMINISTRATOR",
    ]),
    permission: identifierSchema,
    authorizationReference: safeReferenceSchema,
    approvedAt: timestampSchema.optional(),
    expiresAt: timestampSchema.optional(),
  })
  .strict();

export type WebhookProviderConfigurationInput = z.infer<
  typeof webhookProviderConfigurationSchema
>;

export type WebhookRetryPolicyInput = z.infer<
  typeof webhookRetryPolicySchema
>;

export type InboundWebhookEnvelopeMetadataInput = z.infer<
  typeof inboundWebhookEnvelopeMetadataSchema
>;

export type OutboundWebhookSubscriptionInput = z.infer<
  typeof outboundWebhookSubscriptionSchema
>;

export type OutboundWebhookDeliveryRecordInput = z.infer<
  typeof outboundWebhookDeliveryRecordSchema
>;

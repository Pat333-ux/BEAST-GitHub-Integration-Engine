
import { z } from "zod";

const identifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._:-]+$/);

const timestampSchema = z
  .string()
  .datetime({ offset: true });

const eventCategorySchema = z.enum([
  "RESIDENT_SERVICES",
  "PUBLIC_BENEFITS",
  "HEALTHCARE",
  "HOUSING",
  "UTILITIES",
  "COMMUNITY_SERVICES",
  "GOVERNANCE",
  "SECURITY",
  "INTEGRATION",
  "SYSTEM"
]);

const eventPrioritySchema = z.enum([
  "LOW",
  "NORMAL",
  "HIGH",
  "CRITICAL"
]);

const eventProcessingStatusSchema = z.enum([
  "RECEIVED",
  "VALIDATED",
  "QUEUED",
  "PROCESSING",
  "COMPLETED",
  "RETRY_PENDING",
  "FAILED",
  "DEAD_LETTERED",
  "CANCELLED"
]);

const eventDeliveryStatusSchema = z.enum([
  "PENDING",
  "SENDING",
  "DELIVERED",
  "ACKNOWLEDGED",
  "RETRY_PENDING",
  "FAILED",
  "DEAD_LETTERED"
]);

const eventSourceTypeSchema = z.enum([
  "INTERNAL_SERVICE",
  "EXTERNAL_SYSTEM",
  "AUTHORIZED_USER",
  "SCHEDULED_JOB"
]);

const dataClassificationSchema = z.enum([
  "PUBLIC",
  "INTERNAL",
  "CONFIDENTIAL",
  "RESTRICTED"
]);

const metadataSchema = z
  .record(
    z.string().max(100),
    z.union([
      z.string().max(200),
      z.number().finite(),
      z.boolean(),
      z.null()
    ])
  )
  .refine(
    (metadata) => Object.keys(metadata).length <= 50,
    "Metadata cannot contain more than 50 entries."
  );

export const eventActorSchema = z.object({
  actorId: identifierSchema,
  actorType: eventSourceTypeSchema,
  integrationId: identifierSchema.optional()
}).strict();

export const eventEnvelopeSchema = z.object({
  eventId: identifierSchema,
  eventType: z
    .string()
    .trim()
    .min(1)
    .max(150)
    .regex(/^[A-Z0-9_.-]+$/),
  eventVersion: z
    .string()
    .regex(/^\d+\.\d+(\.\d+)?$/),
  category: eventCategorySchema,
  priority: eventPrioritySchema,
  occurredAt: timestampSchema,
  receivedAt: timestampSchema,
  source: eventActorSchema,
  correlationId: identifierSchema,
  causationId: identifierSchema.optional(),
  idempotencyKey: identifierSchema,
  classification: dataClassificationSchema,
  payload: z.unknown(),
  metadata: metadataSchema.optional()
}).strict().refine(
  (event) =>
    new Date(event.occurredAt).getTime() <=
    new Date(event.receivedAt).getTime() + 300_000,
  {
    message: "Event occurrence time is unreasonably after receipt time.",
    path: ["occurredAt"]
  }
);

export const eventRecordSchema = z.object({
  id: identifierSchema,
  envelope: eventEnvelopeSchema,
  status: eventProcessingStatusSchema,
  attemptCount: z.number().int().min(0).max(1000),
  nextAttemptAt: timestampSchema.optional(),
  lastAttemptAt: timestampSchema.optional(),
  completedAt: timestampSchema.optional(),
  failureCode: z
    .string()
    .regex(/^[A-Z0-9_.-]{1,100}$/)
    .optional(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema
}).strict();

export const eventSubscriptionSchema = z.object({
  id: identifierSchema,
  name: z.string().trim().min(1).max(150),
  eventTypes: z.array(
    z.string().regex(/^[A-Z0-9_.-]{1,150}$/)
  ).max(200),
  categories: z.array(eventCategorySchema).max(20),
  enabled: z.boolean(),
  destination: z.string().trim().min(1).max(2048),
  integrationId: identifierSchema.optional(),
  requiredScopes: z.array(identifierSchema).max(100),
  classificationLimit: dataClassificationSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema
}).strict();

export const eventDeliveryRecordSchema = z.object({
  id: identifierSchema,
  eventId: identifierSchema,
  subscriptionId: identifierSchema,
  status: eventDeliveryStatusSchema,
  attemptCount: z.number().int().min(0).max(1000),
  nextAttemptAt: timestampSchema.optional(),
  lastAttemptAt: timestampSchema.optional(),
  deliveredAt: timestampSchema.optional(),
  acknowledgedAt: timestampSchema.optional(),
  failureCode: z
    .string()
    .regex(/^[A-Z0-9_.-]{1,100}$/)
    .optional(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema
}).strict();

export const eventRetryPolicySchema = z.object({
  maxAttempts: z.number().int().min(1).max(20),
  initialDelayMs: z.number().int().min(100).max(300_000),
  maxDelayMs: z.number().int().min(100).max(86_400_000),
  multiplier: z.number().min(1).max(10),
  jitter: z.boolean()
}).strict().refine(
  (policy) => policy.maxDelayMs >= policy.initialDelayMs,
  {
    message: "Maximum retry delay cannot be lower than initial delay.",
    path: ["maxDelayMs"]
  }
);

export const eventQueueMessageSchema = z.object({
  eventId: identifierSchema,
  correlationId: identifierSchema,
  enqueuedAt: timestampSchema,
  priority: eventPrioritySchema,
  attempt: z.number().int().min(0).max(1000)
}).strict();

export const eventProcessingContextSchema = z.object({
  eventId: identifierSchema,
  correlationId: identifierSchema,
  causationId: identifierSchema.optional(),
  attempt: z.number().int().min(1).max(1000),
  receivedAt: timestampSchema,
  startedAt: timestampSchema
}).strict();

export const eventPublishResultSchema = z.object({
  accepted: z.boolean(),
  eventId: identifierSchema,
  duplicate: z.boolean(),
  status: eventProcessingStatusSchema
}).strict();

export const eventDeadLetterRecordSchema = z.object({
  id: identifierSchema,
  eventId: identifierSchema,
  correlationId: identifierSchema,
  reasonCode: z
    .string()
    .regex(/^[A-Z0-9_.-]{1,100}$/),
  failedAt: timestampSchema,
  attempts: z.number().int().min(1).max(1000),
  originalPayloadReference: z.string().max(2048).optional()
}).strict();

export type EventEnvelopeInput =
  z.infer<typeof eventEnvelopeSchema>;

export type EventRecordInput =
  z.infer<typeof eventRecordSchema>;

export type EventSubscriptionInput =
  z.infer<typeof eventSubscriptionSchema>;

export type EventRetryPolicyInput =
  z.infer<typeof eventRetryPolicySchema>;

export type EventQueueMessageInput =
  z.infer<typeof eventQueueMessageSchema>;

export function validateEventEnvelope(
  value: unknown
): EventEnvelopeInput {
  return eventEnvelopeSchema.parse(value);
}

export function validateEventRecord(
  value: unknown
): EventRecordInput {
  return eventRecordSchema.parse(value);
}

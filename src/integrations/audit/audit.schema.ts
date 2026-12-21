
import { z } from "zod";

const identifierSchema = z.string().trim().min(1).max(128);

const categorySchema = z.enum([
  "AUTHENTICATION",
  "AUTHORIZATION",
  "DATA_ACCESS",
  "DATA_EXCHANGE",
  "CONSENT",
  "INTEGRATION_CONFIGURATION",
  "WEBHOOK",
  "EVENT_PROCESSING",
  "SECURITY",
  "ADMINISTRATION",
  "SYSTEM",
]);

const outcomeSchema = z.enum([
  "SUCCESS",
  "DENIED",
  "FAILED",
  "PARTIAL",
]);

const severitySchema = z.enum([
  "INFO",
  "WARNING",
  "ERROR",
  "CRITICAL",
]);

const actorTypeSchema = z.enum([
  "RESIDENT",
  "STAFF",
  "ADMINISTRATOR",
  "INTEGRATION",
  "SYSTEM",
  "SERVICE_ACCOUNT",
]);

const resourceTypeSchema = z.enum([
  "INTEGRATION",
  "CREDENTIAL",
  "CONSENT",
  "WEBHOOK",
  "EVENT",
  "API_ROUTE",
  "RESIDENT_REFERENCE",
  "CONFIGURATION",
  "USER_ACCOUNT",
  "SYSTEM_RESOURCE",
]);

const safeMetadataValueSchema = z.union([
  z.string().max(160),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

const metadataSchema = z
  .record(z.string().max(80), safeMetadataValueSchema)
  .superRefine((metadata, context) => {
    const allowedKeys = new Set([
      "operation",
      "sourceSystem",
      "integrationId",
      "routeName",
      "httpStatus",
      "attemptNumber",
      "durationMs",
      "resultCode",
      "workflow",
      "previousStatus",
      "newStatus",
      "dataCategoryCount",
      "recordCount",
      "environment",
    ]);

    for (const key of Object.keys(metadata)) {
      if (!allowedKeys.has(key)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: "Metadata key is not allowlisted.",
        });
      }
    }

    if (Object.keys(metadata).length > 20) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Audit metadata cannot exceed 20 fields.",
      });
    }
  });

export const auditActorSchema = z.object({
  actorId: identifierSchema,
  actorType: actorTypeSchema,
  organizationId: identifierSchema.optional(),
  serviceName: z.string().trim().min(1).max(120).optional(),
}).strict();

export const auditResourceSchema = z.object({
  resourceType: resourceTypeSchema,
  resourceId: identifierSchema,
  resourceVersion: z.number().int().positive().optional(),
}).strict();

export const auditRequestContextSchema = z.object({
  correlationId: identifierSchema.optional(),
  requestId: identifierSchema.optional(),
  traceId: identifierSchema.optional(),
  sourceIpHash: z.string().min(16).max(256).optional(),
  userAgentFamily: z.string().trim().max(100).optional(),
  httpMethod: z.enum([
    "GET",
    "POST",
    "PUT",
    "PATCH",
    "DELETE",
    "HEAD",
    "OPTIONS",
  ]).optional(),
  routeTemplate: z.string().trim().max(256).optional(),
}).strict();

export const auditDataClassificationSchema = z.object({
  classification: z.enum([
    "PUBLIC",
    "INTERNAL",
    "CONFIDENTIAL",
    "RESTRICTED",
  ]),
  dataCategories: z.array(
    z.string().trim().min(1).max(80),
  ).max(30),
  containsDirectIdentifiers: z.boolean(),
  containsSensitivePayload: z.boolean(),
}).strict();

export const createAuditEventSchema = z.object({
  category: categorySchema,
  action: z.string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[A-Z0-9_.-]+$/),
  outcome: outcomeSchema,
  severity: severitySchema,
  actor: auditActorSchema,
  resource: auditResourceSchema.optional(),
  requestContext: auditRequestContextSchema.optional(),
  dataClassification: auditDataClassificationSchema.optional(),
  reasonCodes: z.array(
    z.string().trim().regex(/^[A-Z0-9_]{1,80}$/),
  ).max(20).optional(),
  metadata: metadataSchema.optional(),
  occurredAt: z.coerce.date().optional(),
}).strict();

export const auditEventSchema = createAuditEventSchema.extend({
  auditId: identifierSchema,
  schemaVersion: z.literal(1),
  occurredAt: z.coerce.date(),
  recordedAt: z.coerce.date(),
});

export const auditSearchFilterSchema = z.object({
  auditId: identifierSchema.optional(),
  categories: z.array(categorySchema).max(11).optional(),
  outcomes: z.array(outcomeSchema).max(4).optional(),
  severities: z.array(severitySchema).max(4).optional(),
  actorId: identifierSchema.optional(),
  actorTypes: z.array(actorTypeSchema).max(6).optional(),
  resourceType: resourceTypeSchema.optional(),
  resourceId: identifierSchema.optional(),
  correlationId: identifierSchema.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  limit: z.number().int().min(1).max(200).optional(),
  cursor: z.string().max(512).optional(),
}).strict().superRefine((filter, context) => {
  if (
    filter.from &&
    filter.to &&
    filter.from.getTime() > filter.to.getTime()
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["to"],
      message: "Search end time must not precede start time.",
    });
  }
});

export const auditRetentionPolicySchema = z.object({
  policyId: identifierSchema,
  category: categorySchema,
  retentionDays: z.number().int().min(1).max(36500),
  legalHoldEnabled: z.boolean(),
  enabled: z.boolean(),
  reviewedAt: z.coerce.date(),
  reviewedBy: identifierSchema,
}).strict();

export type CreateAuditEventSchemaInput = z.infer<
  typeof createAuditEventSchema
>;

export type AuditSearchFilterSchemaInput = z.infer<
  typeof auditSearchFilterSchema
>;

export function validateCreateAuditEvent(input: unknown) {
  return createAuditEventSchema.parse(input);
}

export function validateAuditEvent(input: unknown) {
  return auditEventSchema.parse(input);
}

export function validateAuditSearchFilter(input: unknown) {
  return auditSearchFilterSchema.parse(input);
}

export function validateAuditRetentionPolicy(input: unknown) {
  return auditRetentionPolicySchema.parse(input);
}

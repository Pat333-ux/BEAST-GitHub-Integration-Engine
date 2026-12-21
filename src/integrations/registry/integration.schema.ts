
import { z } from "zod";

import {
  AUTHENTICATION_METHODS,
  COMMUNICATION_METHODS,
  DATA_CLASSIFICATIONS,
  INTEGRATION_CATEGORIES
} from "./integration.types";

import { INTEGRATION_STATUSES } from "./integration-status";

/**
 * BEAST 3.0 — GitHub Integration Engine
 *
 * Runtime validation schemas for integration registry records.
 *
 * Registry data is untrusted input. Validate it before storage,
 * updates, or use by downstream integration services.
 */

const identifierSchema = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/,
    "Identifier contains unsupported characters."
  );

const safeTextSchema = z.string().trim().min(1).max(2000);

const optionalUrlSchema = z
  .string()
  .trim()
  .url()
  .max(2048)
  .refine((value) => {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  }, "URL must use HTTP or HTTPS.")
  .optional();

const isoDateSchema = z.string().datetime({ offset: true });

const ownerSchema = z.object({
  team: safeTextSchema.max(150),
  contactRole: safeTextSchema.max(150),
  escalationRole: safeTextSchema.max(150).optional()
}).strict();

const endpointSchema = z.object({
  baseUrl: optionalUrlSchema,
  healthCheckPath: z.string().trim().max(500).optional(),
  documentationUrl: optionalUrlSchema,
  environment: z.enum([
    "DEVELOPMENT",
    "TEST",
    "STAGING",
    "PRODUCTION"
  ])
}).strict();

const retryPolicySchema = z.object({
  enabled: z.boolean(),
  maxAttempts: z.number().int().min(0).max(10),
  initialDelayMs: z.number().int().min(100).max(60000),
  maximumDelayMs: z.number().int().min(100).max(300000),
  exponentialBackoff: z.boolean()
}).strict().refine(
  (policy) => policy.maximumDelayMs >= policy.initialDelayMs,
  {
    message: "Maximum retry delay must not be less than initial delay."
  }
);

const capabilitiesSchema = z.object({
  supportsRead: z.boolean(),
  supportsWrite: z.boolean(),
  supportsEvents: z.boolean(),
  supportsStatusChecks: z.boolean(),
  supportedMethods: z.array(
    z.enum(COMMUNICATION_METHODS)
  ).min(1).max(COMMUNICATION_METHODS.length)
}).strict();

const evidenceSchema = z.object({
  id: identifierSchema,
  type: z.enum([
    "AUTHORIZATION",
    "CONTRACT",
    "DATA_SHARING_AGREEMENT",
    "SECURITY_REVIEW",
    "PRIVACY_REVIEW",
    "TECHNICAL_DOCUMENTATION",
    "TEST_REPORT",
    "PRODUCTION_APPROVAL",
    "VERIFICATION_REPORT"
  ]),
  reference: safeTextSchema.max(500),
  description: safeTextSchema.max(1000),
  issuer: safeTextSchema.max(200).optional(),
  issuedAt: isoDateSchema.optional(),
  expiresAt: isoDateSchema.optional(),
  verifiedAt: isoDateSchema.optional(),
  verifiedBy: safeTextSchema.max(150).optional()
}).strict().refine(
  (evidence) =>
    !evidence.issuedAt ||
    !evidence.expiresAt ||
    new Date(evidence.expiresAt) >= new Date(evidence.issuedAt),
  {
    message: "Evidence expiry cannot precede its issue date."
  }
);

const metadataSchema = z.record(
  z.string().max(100),
  z.union([
    z.string().max(1000),
    z.number().finite(),
    z.boolean(),
    z.null()
  ])
).optional();

export const integrationRegistrationSchema = z.object({
  code: identifierSchema,
  name: safeTextSchema.max(200),
  description: safeTextSchema,
  category: z.enum(INTEGRATION_CATEGORIES),
  externalOrganization: safeTextSchema.max(200),
  owner: ownerSchema,
  communicationMethods: z.array(
    z.enum(COMMUNICATION_METHODS)
  ).min(1).max(COMMUNICATION_METHODS.length),
  authenticationMethods: z.array(
    z.enum(AUTHENTICATION_METHODS)
  ).min(1).max(AUTHENTICATION_METHODS.length),
  dataClassification: z.enum(DATA_CLASSIFICATIONS),
  capabilities: capabilitiesSchema,
  retryPolicy: retryPolicySchema
}).strict();

export const integrationUpdateSchema = z.object({
  name: safeTextSchema.max(200).optional(),
  description: safeTextSchema.optional(),
  owner: ownerSchema.optional(),
  communicationMethods: z.array(
    z.enum(COMMUNICATION_METHODS)
  ).min(1).max(COMMUNICATION_METHODS.length).optional(),
  authenticationMethods: z.array(
    z.enum(AUTHENTICATION_METHODS)
  ).min(1).max(AUTHENTICATION_METHODS.length).optional(),
  dataClassification: z.enum(DATA_CLASSIFICATIONS).optional(),
  capabilities: capabilitiesSchema.optional(),
  retryPolicy: retryPolicySchema.optional(),
  enabled: z.boolean().optional()
}).strict().refine(
  (value) => Object.keys(value).length > 0,
  "At least one update field must be supplied."
);

export const integrationRecordSchema = z.object({
  id: identifierSchema,
  code: identifierSchema,
  name: safeTextSchema.max(200),
  description: safeTextSchema,
  category: z.enum(INTEGRATION_CATEGORIES),
  status: z.enum(INTEGRATION_STATUSES),
  externalOrganization: safeTextSchema.max(200),
  owner: ownerSchema,
  communicationMethods: z.array(
    z.enum(COMMUNICATION_METHODS)
  ).min(1),
  authenticationMethods: z.array(
    z.enum(AUTHENTICATION_METHODS)
  ).min(1),
  endpoints: z.array(endpointSchema),
  dataClassification: z.enum(DATA_CLASSIFICATIONS),
  capabilities: capabilitiesSchema,
  retryPolicy: retryPolicySchema,
  evidence: z.array(evidenceSchema),
  authorizedScopes: z.array(
    z.string().trim().min(1).max(200)
  ),
  enabled: z.boolean(),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema,
  lastVerifiedAt: isoDateSchema.optional(),
  lastSuccessfulConnectionAt: isoDateSchema.optional(),
  metadata: metadataSchema
}).strict();

export const integrationSearchFiltersSchema = z.object({
  status: z.enum(INTEGRATION_STATUSES).optional(),
  category: z.enum(INTEGRATION_CATEGORIES).optional(),
  communicationMethod: z.enum(COMMUNICATION_METHODS).optional(),
  externalOrganization: z.string().trim().max(200).optional(),
  enabled: z.boolean().optional()
}).strict();

export const integrationVerificationResultSchema = z.object({
  integrationId: identifierSchema,
  verified: z.boolean(),
  checkedAt: isoDateSchema,
  checks: z.array(
    z.object({
      name: safeTextSchema.max(150),
      passed: z.boolean(),
      description: safeTextSchema.max(1000)
    }).strict()
  ),
  evidenceReference: safeTextSchema.max(500).optional()
}).strict();

export const integrationHealthSnapshotSchema = z.object({
  integrationId: identifierSchema,
  status: z.enum(INTEGRATION_STATUSES),
  checkedAt: isoDateSchema,
  reachable: z.boolean(),
  latencyMs: z.number().finite().nonnegative().optional(),
  failureCode: z.string().trim().max(100).optional()
}).strict();

/**
 * Inferred runtime-validated types.
 */
export type ValidatedIntegrationRegistration = z.infer<
  typeof integrationRegistrationSchema
>;

export type ValidatedIntegrationUpdate = z.infer<
  typeof integrationUpdateSchema
>;

export type ValidatedIntegrationRecord = z.infer<
  typeof integrationRecordSchema
>;

export type ValidatedIntegrationSearchFilters = z.infer<
  typeof integrationSearchFiltersSchema
>;

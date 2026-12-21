
import { z } from "zod";

/**
 * Shared route parameter validation.
 */
export const governmentIdParamSchema = z.object({
  agencyId: z.string().trim().min(1).max(150).optional(),
  programId: z.string().trim().min(1).max(150).optional(),
  integrationId: z.string().trim().min(1).max(150).optional(),
  evidenceId: z.string().trim().min(1).max(150).optional(),
});

/**
 * Search filters.
 *
 * These values are deliberately bounded to prevent unbounded
 * registry searches and oversized query parameters.
 */
export const governmentRouteSearchSchema = z.object({
  agencyId: z.string().trim().min(1).max(150).optional(),
  programId: z.string().trim().min(1).max(150).optional(),

  status: z.string().trim().min(1).max(60).optional(),
  agencyLevel: z.string().trim().min(1).max(60).optional(),
  agencyCategory: z.string().trim().min(1).max(80).optional(),

  enabled: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),

  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().trim().min(1).max(500).optional(),
}).strict();

/**
 * Lifecycle transitions.
 *
 * Status names are validated against the canonical government
 * integration lifecycle enum in the service layer.
 */
export const governmentRouteTransitionSchema = z.object({
  nextStatus: z.string().trim().min(1).max(60),
  reason: z.string().trim().min(5).max(500).optional(),
}).strict();

/**
 * Authorization evidence attachment.
 */
export const governmentEvidenceAttachmentSchema = z.object({
  evidenceId: z.string().trim().min(1).max(150),
  reason: z.string().trim().max(500).optional(),
}).strict();

/**
 * Capability update request.
 *
 * The declaration objects are structurally bounded here.
 * The government service must still validate capability names,
 * authority evidence, and permitted actions against its catalog.
 */
export const governmentCapabilityUpdateSchema = z.object({
  capabilities: z.array(
    z.object({
      capability: z.string().trim().min(1).max(100).optional(),
      capabilityType: z.string().trim().min(1).max(100).optional(),
      enabled: z.boolean(),
      authorizationEvidenceIds: z
        .array(z.string().trim().min(1).max(150))
        .max(20)
        .optional(),
      evidenceIds: z
        .array(z.string().trim().min(1).max(150))
        .max(20)
        .optional(),
      reason: z.string().trim().max(500).optional(),
    }).strict().refine(
      (value) => Boolean(value.capability || value.capabilityType),
      {
        message: "A capability or capabilityType is required.",
      },
    ),
  ).max(100),
}).strict();

/**
 * Verification request.
 *
 * This validates submitted data only. It does not establish that
 * a technical connection, agency authorization, or production
 * approval has actually been independently verified.
 */
export const governmentRouteVerificationSchema = z.object({
  verified: z.boolean(),
  productionApproved: z.boolean().default(false),
  verificationReportReference: z.string().trim().min(1).max(300),
  testReportReference: z.string().trim().min(1).max(300).optional(),
  reason: z.string().trim().min(5).max(500),
}).strict();

/**
 * Agency and program identifier request.
 */
export const governmentDirectoryLookupSchema = z.object({
  includeInactive: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .default("false"),
}).strict();

/**
 * Common bounded pagination contract.
 */
export const governmentPaginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
}).strict();

/**
 * Safe request metadata.
 *
 * Do not accept actor identity, authorization decisions, or
 * security permissions from caller-controlled metadata.
 */
export const governmentRequestMetadataSchema = z.object({
  correlationId: z.string().trim().min(1).max(150).optional(),
  sourceSystem: z.string().trim().min(1).max(100).optional(),
  requestPurpose: z.string().trim().min(1).max(250).optional(),
}).strict();

export type GovernmentRouteSearch = z.infer<
  typeof governmentRouteSearchSchema
>;

export type GovernmentRouteTransition = z.infer<
  typeof governmentRouteTransitionSchema
>;

export type GovernmentEvidenceAttachment = z.infer<
  typeof governmentEvidenceAttachmentSchema
>;

export type GovernmentCapabilityUpdate = z.infer<
  typeof governmentCapabilityUpdateSchema
>;

export type GovernmentRouteVerification = z.infer<
  typeof governmentRouteVerificationSchema
>;

export type GovernmentPagination = z.infer<
  typeof governmentPaginationSchema
>;

export type GovernmentRequestMetadata = z.infer<
  typeof governmentRequestMetadataSchema
>;

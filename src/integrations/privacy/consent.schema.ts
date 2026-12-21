
import { z } from "zod";

const isoDateTimeSchema = z.string().datetime({
  offset: true
});

const identifierSchema = z.string()
  .trim()
  .min(1)
  .max(200);

const nonEmptyTextSchema = z.string()
  .trim()
  .min(1)
  .max(500);

export const consentStatusSchema = z.enum([
  "DRAFT",
  "PENDING",
  "ACTIVE",
  "EXPIRED",
  "WITHDRAWN",
  "REVOKED",
  "SUPERSEDED"
]);

export const consentPurposeSchema = z.enum([
  "BENEFITS_COORDINATION",
  "HEALTHCARE_COORDINATION",
  "HOUSING_ASSISTANCE",
  "UTILITY_ASSISTANCE",
  "EMPLOYMENT_SUPPORT",
  "TRANSPORTATION_SUPPORT",
  "COMMUNITY_REFERRAL",
  "GENERAL_CASE_COORDINATION",
  "OTHER"
]);

export const consentDataCategorySchema = z.enum([
  "IDENTITY",
  "CONTACT_INFORMATION",
  "HOUSEHOLD_INFORMATION",
  "BENEFIT_APPLICATION",
  "BENEFIT_STATUS",
  "INCOME_INFORMATION",
  "EMPLOYMENT_INFORMATION",
  "HOUSING_INFORMATION",
  "UTILITY_INFORMATION",
  "HEALTHCARE_INFORMATION",
  "DOCUMENT_METADATA",
  "REFERRAL_INFORMATION"
]);

export const consentRecipientTypeSchema = z.enum([
  "GOVERNMENT_AGENCY",
  "HEALTHCARE_PROVIDER",
  "COMMUNITY_ORGANIZATION",
  "HOUSING_PROVIDER",
  "UTILITY_PROVIDER",
  "WORKFORCE_PROVIDER",
  "INTERNAL_BEAST_SERVICE",
  "OTHER"
]);

export const consentCaptureMethodSchema = z.enum([
  "RESIDENT_PORTAL",
  "IN_PERSON",
  "SIGNED_DOCUMENT",
  "AUTHORIZED_REPRESENTATIVE",
  "STAFF_ASSISTED",
  "OTHER"
]);

export const consentActorSchema = z.object({
  actorId: identifierSchema,
  actorType: z.enum([
    "RESIDENT",
    "AUTHORIZED_REPRESENTATIVE",
    "AUTHORIZED_STAFF",
    "SYSTEM"
  ]),
  authorityReference: identifierSchema.optional()
}).strict();

export const consentRecipientSchema = z.object({
  recipientId: identifierSchema,
  recipientName: nonEmptyTextSchema,
  recipientType: consentRecipientTypeSchema,
  integrationId: identifierSchema.optional()
}).strict();

export const consentScopeSchema = z.object({
  purposes: z.array(consentPurposeSchema).min(1).max(9),
  dataCategories: z.array(consentDataCategorySchema)
    .min(1)
    .max(12),
  recipientIds: z.array(identifierSchema).min(1).max(100),
  permittedActions: z.array(z.enum([
    "READ",
    "TRANSMIT",
    "RECEIVE",
    "USE_FOR_REFERRAL"
  ])).min(1).max(4),
  limitations: z.array(nonEmptyTextSchema)
    .max(30)
    .optional()
}).strict().superRefine((scope, context) => {
  if (new Set(scope.purposes).size !== scope.purposes.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Consent purposes must not contain duplicates."
    });
  }

  if (
    new Set(scope.dataCategories).size !==
    scope.dataCategories.length
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Data categories must not contain duplicates."
    });
  }

  if (
    new Set(scope.recipientIds).size !==
    scope.recipientIds.length
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Recipient IDs must not contain duplicates."
    });
  }

  if (
    new Set(scope.permittedActions).size !==
    scope.permittedActions.length
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Permitted actions must not contain duplicates."
    });
  }
});

export const consentEvidenceSchema = z.object({
  evidenceId: identifierSchema,
  captureMethod: consentCaptureMethodSchema,
  documentReference: identifierSchema.optional(),
  signatureReference: identifierSchema.optional(),
  capturedAt: isoDateTimeSchema,
  capturedBy: consentActorSchema,
  consentTextVersion: identifierSchema,
  evidenceIntegrityHash: z.string()
    .regex(/^[a-fA-F0-9]{64}$/)
    .optional()
}).strict();

export const consentWithdrawalSchema = z.object({
  withdrawalId: identifierSchema,
  withdrawnAt: isoDateTimeSchema,
  withdrawnBy: consentActorSchema,
  reason: nonEmptyTextSchema.optional(),
  affectedRecipientIds: z.array(identifierSchema)
    .min(1)
    .max(100),
  effectiveImmediately: z.boolean()
}).strict();

export const consentRecordSchema = z.object({
  consentId: identifierSchema,
  residentReference: identifierSchema,
  status: consentStatusSchema,
  scope: consentScopeSchema,
  recipients: z.array(consentRecipientSchema)
    .min(1)
    .max(100),
  evidence: consentEvidenceSchema,
  effectiveAt: isoDateTimeSchema,
  expiresAt: isoDateTimeSchema.optional(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  version: z.number().int().min(1),
  supersedesConsentId: identifierSchema.optional(),
  withdrawal: consentWithdrawalSchema.optional()
}).strict().superRefine((record, context) => {
  const recipientIds = record.recipients.map(
    (recipient) => recipient.recipientId
  );

  if (new Set(recipientIds).size !== recipientIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["recipients"],
      message: "Consent recipients must be unique."
    });
  }

  for (const recipientId of record.scope.recipientIds) {
    if (!recipientIds.includes(recipientId)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scope", "recipientIds"],
        message: `Recipient ${recipientId} is not in the recipient list.`
      });
    }
  }

  if (
    record.expiresAt &&
    new Date(record.expiresAt).getTime() <=
      new Date(record.effectiveAt).getTime()
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["expiresAt"],
      message: "Consent expiration must follow its effective date."
    });
  }

  if (
    record.status === "WITHDRAWN" &&
    !record.withdrawal
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["withdrawal"],
      message: "Withdrawn consent requires withdrawal evidence."
    });
  }
});

export const consentCreationRequestSchema = z.object({
  residentReference: identifierSchema,
  scope: consentScopeSchema,
  recipients: z.array(consentRecipientSchema)
    .min(1)
    .max(100),
  evidence: consentEvidenceSchema,
  effectiveAt: isoDateTimeSchema,
  expiresAt: isoDateTimeSchema.optional(),
  createdBy: consentActorSchema
}).strict().superRefine((request, context) => {
  const recipientIds = request.recipients.map(
    (recipient) => recipient.recipientId
  );

  if (new Set(recipientIds).size !== recipientIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["recipients"],
      message: "Recipient IDs must be unique."
    });
  }

  if (
    request.expiresAt &&
    new Date(request.expiresAt).getTime() <=
      new Date(request.effectiveAt).getTime()
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["expiresAt"],
      message: "Expiration must follow the effective date."
    });
  }
});

export const consentWithdrawalRequestSchema = z.object({
  consentId: identifierSchema,
  withdrawnBy: consentActorSchema,
  reason: nonEmptyTextSchema.optional(),
  affectedRecipientIds: z.array(identifierSchema)
    .min(1)
    .max(100),
  effectiveImmediately: z.boolean()
}).strict();

export const consentEvaluationRequestSchema = z.object({
  residentReference: identifierSchema,
  recipientId: identifierSchema,
  purpose: consentPurposeSchema,
  requestedDataCategories: z.array(
    consentDataCategorySchema
  ).min(1).max(12),
  requestedActions: z.array(z.enum([
    "READ",
    "TRANSMIT",
    "RECEIVE",
    "USE_FOR_REFERRAL"
  ])).min(1).max(4),
  evaluatedAt: isoDateTimeSchema.optional()
}).strict();

export const validateConsentRecord = (input: unknown) =>
  consentRecordSchema.safeParse(input);

export const validateConsentCreationRequest = (
  input: unknown
) => consentCreationRequestSchema.safeParse(input);

export const validateConsentWithdrawalRequest = (
  input: unknown
) => consentWithdrawalRequestSchema.safeParse(input);

export const validateConsentEvaluationRequest = (
  input: unknown
) => consentEvaluationRequestSchema.safeParse(input);

export type ConsentRecordInput = z.infer<
  typeof consentRecordSchema
>;

export type ConsentCreationRequestInput = z.infer<
  typeof consentCreationRequestSchema
>;

export type ConsentWithdrawalRequestInput = z.infer<
  typeof consentWithdrawalRequestSchema
>;

export type ConsentEvaluationRequestInput = z.infer<
  typeof consentEvaluationRequestSchema
>;

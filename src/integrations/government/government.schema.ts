
import { z } from "zod";

export const governmentAgencyLevelSchema = z.enum([
  "FEDERAL",
  "STATE",
  "COUNTY",
  "MUNICIPAL",
  "TRIBAL",
  "INTERGOVERNMENTAL",
]);

export const governmentAgencyCategorySchema = z.enum([
  "PUBLIC_BENEFITS",
  "HEALTHCARE",
  "HOUSING",
  "FOOD_ASSISTANCE",
  "ENERGY_ASSISTANCE",
  "WORKFORCE",
  "SOCIAL_SERVICES",
  "VETERANS_SERVICES",
  "DISABILITY_SERVICES",
  "IDENTITY_AND_RECORDS",
  "OTHER",
]);

export const governmentIntegrationStatusSchema = z.enum([
  "PLANNED",
  "RESEARCHING",
  "ACCESS_REQUESTED",
  "AGREEMENT_PENDING",
  "CONFIGURED",
  "TESTING",
  "VERIFIED",
  "OPERATIONAL",
  "DEGRADED",
  "SUSPENDED",
  "RETIRED",
]);

export const governmentConnectionMethodSchema = z.enum([
  "REST_API",
  "SOAP_API",
  "INBOUND_WEBHOOK",
  "OUTBOUND_WEBHOOK",
  "SECURE_FILE_TRANSFER",
  "MANAGED_FILE_EXCHANGE",
  "AUTHORIZED_MANUAL_WORKFLOW",
  "NO_TECHNICAL_CONNECTION",
]);

export const governmentAuthenticationMethodSchema = z.enum([
  "OAUTH2",
  "MUTUAL_TLS",
  "API_KEY",
  "SIGNED_REQUEST",
  "SAML",
  "OPENID_CONNECT",
  "CERTIFICATE",
  "MANUAL_AUTHORIZATION",
  "UNSPECIFIED",
]);

export const governmentDataClassificationSchema = z.enum([
  "PUBLIC",
  "INTERNAL",
  "CONFIDENTIAL",
  "RESTRICTED",
  "REGULATED",
]);

export const governmentCapabilitySchema = z.enum([
  "AGENCY_DIRECTORY_LOOKUP",
  "PROGRAM_INFORMATION_READ",
  "APPLICATION_SUBMISSION",
  "APPLICATION_STATUS_READ",
  "DOCUMENT_SUBMISSION",
  "DOCUMENT_STATUS_READ",
  "CASE_MILESTONE_READ",
  "APPOINTMENT_REQUEST",
  "APPOINTMENT_STATUS_READ",
  "REFERRAL_SUBMISSION",
  "REFERRAL_STATUS_READ",
  "AGENCY_NOTIFICATION_RECEIVE",
  "AGENCY_NOTIFICATION_SEND",
  "ELIGIBILITY_INFORMATION_READ",
  "ELIGIBILITY_DECISION_MAKE",
  "PAYMENT_STATUS_READ",
  "BENEFIT_PAYMENT_INITIATE",
]);

export const governmentAuthorizationEvidenceTypeSchema =
  z.enum([
    "AGENCY_APPROVAL",
    "DATA_SHARING_AGREEMENT",
    "BUSINESS_ASSOCIATE_AGREEMENT",
    "SECURITY_REVIEW",
    "PRIVACY_REVIEW",
    "API_ACCESS_APPROVAL",
    "TECHNICAL_SPECIFICATION",
    "TEST_APPROVAL",
    "PRODUCTION_APPROVAL",
    "OTHER",
  ]);

const identifierSchema = z.string().trim().min(1).max(150);

const httpsUrlSchema = z.string().url().refine(
  (value) => {
    const parsed = new URL(value);
    return parsed.protocol === "https:";
  },
  "Government integration URLs must use HTTPS.",
);

const timestampSchema = z.string().datetime({
  offset: true,
});

export const governmentAgencyIdentitySchema = z.object({
  agencyId: identifierSchema,
  legalName: z.string().trim().min(2).max(250),
  displayName: z.string().trim().min(2).max(150),
  level: governmentAgencyLevelSchema,
  category: governmentAgencyCategorySchema,
  jurisdiction: z.string().trim().min(2).max(200),
  parentAgencyId: identifierSchema.optional(),
  officialWebsite: httpsUrlSchema.optional(),
  publicContactUrl: httpsUrlSchema.optional(),
}).strict();

export const governmentProgramReferenceSchema = z.object({
  programId: identifierSchema,
  agencyId: identifierSchema,
  programName: z.string().trim().min(2).max(200),
  description: z.string().max(2000).optional(),
  jurisdiction: z.string().trim().min(2).max(200),
  publicInformationUrl: httpsUrlSchema.optional(),
  applicationInformationUrl: httpsUrlSchema.optional(),
  requiresSeparateAuthorization: z.boolean(),
}).strict();

export const governmentAuthorizationEvidenceSchema = z.object({
  evidenceId: identifierSchema,
  agencyId: identifierSchema,
  evidenceType: governmentAuthorizationEvidenceTypeSchema,
  reference: z.string().trim().min(1).max(500),
  issuingAuthority: z.string().trim().min(2).max(250),
  issuedAt: timestampSchema.optional(),
  expiresAt: timestampSchema.optional(),
  verifiedAt: timestampSchema.optional(),
  verifiedBy: identifierSchema.optional(),
  documentDigest: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  notes: z.string().max(2000).optional(),
}).strict().superRefine((value, context) => {
  if (
    value.issuedAt &&
    value.expiresAt &&
    new Date(value.expiresAt).getTime() <=
      new Date(value.issuedAt).getTime()
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["expiresAt"],
      message: "Evidence expiration must follow its issue date.",
    });
  }

  if (
    value.verifiedAt &&
    !value.verifiedBy
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["verifiedBy"],
      message: "Verified evidence must identify its verifier.",
    });
  }
});

export const governmentEndpointDefinitionSchema = z.object({
  endpointId: identifierSchema,
  name: z.string().trim().min(2).max(150),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  url: httpsUrlSchema,
  environment: z.enum([
    "SANDBOX",
    "TEST",
    "PRODUCTION",
  ]),
  authenticationMethod: governmentAuthenticationMethodSchema,
  requiredScopes: z.array(identifierSchema).max(100),
  enabled: z.boolean(),
  lastVerifiedAt: timestampSchema.optional(),
}).strict();

export const governmentDataExchangePolicySchema = z.object({
  policyId: identifierSchema,
  agencyId: identifierSchema,
  allowedClassifications: z.array(
    governmentDataClassificationSchema,
  ).min(1).max(5),
  permittedDataCategories: z.array(identifierSchema).min(1).max(100),
  permittedPurposes: z.array(identifierSchema).min(1).max(100),
  minimumNecessary: z.literal(true),
  requiresResidentConsent: z.boolean(),
  requiresLegalAuthority: z.boolean(),
  retentionPolicyReference: identifierSchema.optional(),
  effectiveAt: timestampSchema,
  expiresAt: timestampSchema.optional(),
}).strict().superRefine((value, context) => {
  if (
    value.expiresAt &&
    new Date(value.expiresAt).getTime() <=
      new Date(value.effectiveAt).getTime()
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["expiresAt"],
      message: "Policy expiration must follow its effective date.",
    });
  }
});

export const governmentCapabilityDeclarationSchema = z.object({
  capability: governmentCapabilitySchema,
  enabled: z.boolean(),
  authorizationEvidenceIds: z.array(identifierSchema).max(100),
  endpointIds: z.array(identifierSchema).max(100),
  dataClassification: governmentDataClassificationSchema,
  requiresResidentConsent: z.boolean(),
  requiresAdditionalLegalAuthority: z.boolean(),
}).strict().superRefine((value, context) => {
  if (
    value.enabled &&
    value.authorizationEvidenceIds.length === 0 &&
    value.capability !== "AGENCY_DIRECTORY_LOOKUP" &&
    value.capability !== "PROGRAM_INFORMATION_READ"
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["authorizationEvidenceIds"],
      message:
        "Enabled non-public capabilities require authorization evidence.",
    });
  }

  if (
    value.enabled &&
    value.capability !== "AGENCY_DIRECTORY_LOOKUP" &&
    value.capability !== "PROGRAM_INFORMATION_READ" &&
    value.endpointIds.length === 0
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endpointIds"],
      message:
        "Enabled technical capabilities require an endpoint.",
    });
  }

  if (
    value.capability === "ELIGIBILITY_DECISION_MAKE" &&
    value.enabled &&
    !value.requiresAdditionalLegalAuthority
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["requiresAdditionalLegalAuthority"],
      message:
        "Eligibility decision capability requires explicit additional legal authority.",
    });
  }

  if (
    value.capability === "BENEFIT_PAYMENT_INITIATE" &&
    value.enabled &&
    !value.requiresAdditionalLegalAuthority
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["requiresAdditionalLegalAuthority"],
      message:
        "Benefit payment initiation requires explicit additional legal authority.",
    });
  }
});

export const governmentIntegrationRecordSchema = z.object({
  integrationId: identifierSchema,
  agencyId: identifierSchema,
  programIds: z.array(identifierSchema).max(100),

  name: z.string().trim().min(2).max(200),
  description: z.string().max(2000),

  status: governmentIntegrationStatusSchema,
  connectionMethod: governmentConnectionMethodSchema,

  authenticationMethods: z.array(
    governmentAuthenticationMethodSchema,
  ).max(20),

  endpoints: z.array(
    governmentEndpointDefinitionSchema,
  ).max(100),

  capabilities: z.array(
    governmentCapabilityDeclarationSchema,
  ).max(100),

  authorizationEvidenceIds: z.array(
    identifierSchema,
  ).max(100),

  dataExchangePolicyId: identifierSchema.optional(),

  environment: z.enum([
    "DEVELOPMENT",
    "STAGING",
    "PRODUCTION",
  ]),

  owner: identifierSchema,
  technicalContact: identifierSchema.optional(),
  operationalContact: identifierSchema.optional(),

  enabled: z.boolean(),

  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  lastVerifiedAt: timestampSchema.optional(),
  lastSuccessfulExchangeAt: timestampSchema.optional(),

  suspensionReason: z.string().max(1000).optional(),
}).strict().superRefine((value, context) => {
  if (
    new Date(value.updatedAt).getTime() <
    new Date(value.createdAt).getTime()
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["updatedAt"],
      message: "Updated timestamp cannot precede creation.",
    });
  }

  if (
    value.status === "OPERATIONAL" &&
    (!value.enabled ||
      value.authorizationEvidenceIds.length === 0 ||
      !value.lastVerifiedAt)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["status"],
      message:
        "Operational integrations require enabled status, authorization evidence, and verification.",
    });
  }

  if (
    value.status === "SUSPENDED" &&
    !value.suspensionReason?.trim()
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["suspensionReason"],
      message: "Suspended integrations require a reason.",
    });
  }

  if (
    value.status === "PLANNED" ||
    value.status === "RESEARCHING" ||
    value.status === "ACCESS_REQUESTED" ||
    value.status === "AGREEMENT_PENDING"
  ) {
    if (value.enabled) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["enabled"],
        message:
          "Early-stage government integrations must remain disabled.",
      });
    }
  }

  if (
    value.connectionMethod === "NO_TECHNICAL_CONNECTION" &&
    value.endpoints.some((endpoint) => endpoint.enabled)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endpoints"],
      message:
        "An integration without a technical connection cannot enable endpoints.",
    });
  }

  const endpointIds = value.endpoints.map(
    (endpoint) => endpoint.endpointId,
  );

  if (new Set(endpointIds).size !== endpointIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endpoints"],
      message: "Endpoint identifiers must be unique.",
    });
  }

  const capabilityNames = value.capabilities.map(
    (capability) => capability.capability,
  );

  if (
    new Set(capabilityNames).size !==
    capabilityNames.length
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["capabilities"],
      message: "Capability declarations must be unique.",
    });
  }
});

export const governmentIntegrationRegistrationSchema = z.object({
  agencyId: identifierSchema,
  programIds: z.array(identifierSchema).max(100).optional(),
  name: z.string().trim().min(2).max(200),
  description: z.string().max(2000),
  connectionMethod: governmentConnectionMethodSchema,
  environment: z.enum([
    "DEVELOPMENT",
    "STAGING",
    "PRODUCTION",
  ]),
  owner: identifierSchema,
  technicalContact: identifierSchema.optional(),
  operationalContact: identifierSchema.optional(),
}).strict();

export const governmentIntegrationVerificationSchema = z.object({
  integrationId: identifierSchema,
  verified: z.boolean(),
  verifiedAt: timestampSchema,
  verifiedBy: identifierSchema,
  verificationMethod: z.string().trim().min(2).max(100),
  authorizationEvidenceIds: z.array(identifierSchema).max(100),
  testedCapabilities: z.array(governmentCapabilitySchema).max(100),
  failedCapabilities: z.array(governmentCapabilitySchema).max(100),
  testReportReference: identifierSchema,
  productionApproved: z.boolean(),
  findings: z.array(z.string().max(1000)).max(100),
}).strict().superRefine((value, context) => {
  if (
    value.productionApproved &&
    (!value.verified ||
      value.failedCapabilities.length > 0 ||
      value.authorizationEvidenceIds.length === 0)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["productionApproved"],
      message:
        "Production approval requires successful verification, no failed capabilities, and authorization evidence.",
    });
  }
});

export const governmentIntegrationSearchSchema = z.object({
  agencyId: identifierSchema.optional(),
  level: governmentAgencyLevelSchema.optional(),
  category: governmentAgencyCategorySchema.optional(),
  jurisdiction: z.string().trim().max(200).optional(),
  status: governmentIntegrationStatusSchema.optional(),
  capability: governmentCapabilitySchema.optional(),
  environment: z.enum([
    "DEVELOPMENT",
    "STAGING",
    "PRODUCTION",
  ]).optional(),
  enabled: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(250).default(50),
  cursor: z.string().max(2048).optional(),
}).strict();

export const governmentIntegrationHealthSchema = z.object({
  integrationId: identifierSchema,
  status: governmentIntegrationStatusSchema,
  checkedAt: timestampSchema,
  reachable: z.boolean().nullable(),
  authenticated: z.boolean().nullable(),
  authorized: z.boolean().nullable(),
  latencyMs: z.number().nonnegative().optional(),
  consecutiveFailures: z.number().int().nonnegative(),
  lastSuccessfulExchangeAt: timestampSchema.optional(),
  diagnosticReference: identifierSchema.optional(),
}).strict();

export const validateGovernmentAgencyIdentity = (
  input: unknown,
) => governmentAgencyIdentitySchema.safeParse(input);

export const validateGovernmentProgramReference = (
  input: unknown,
) => governmentProgramReferenceSchema.safeParse(input);

export const validateGovernmentAuthorizationEvidence = (
  input: unknown,
) => governmentAuthorizationEvidenceSchema.safeParse(input);

export const validateGovernmentEndpoint = (
  input: unknown,
) => governmentEndpointDefinitionSchema.safeParse(input);

export const validateGovernmentDataExchangePolicy = (
  input: unknown,
) => governmentDataExchangePolicySchema.safeParse(input);

export const validateGovernmentCapabilityDeclaration = (
  input: unknown,
) => governmentCapabilityDeclarationSchema.safeParse(input);

export const validateGovernmentIntegrationRecord = (
  input: unknown,
) => governmentIntegrationRecordSchema.safeParse(input);

export const validateGovernmentIntegrationRegistration = (
  input: unknown,
) => governmentIntegrationRegistrationSchema.safeParse(input);

export const validateGovernmentIntegrationVerification = (
  input: unknown,
) => governmentIntegrationVerificationSchema.safeParse(input);

export const validateGovernmentIntegrationSearch = (
  input: unknown,
) => governmentIntegrationSearchSchema.safeParse(input);

export const validateGovernmentIntegrationHealth = (
  input: unknown,
) => governmentIntegrationHealthSchema.safeParse(input);


export type GovernmentAgencyLevel =
  | "FEDERAL"
  | "STATE"
  | "COUNTY"
  | "MUNICIPAL"
  | "TRIBAL"
  | "INTERGOVERNMENTAL";

export type GovernmentAgencyCategory =
  | "PUBLIC_BENEFITS"
  | "HEALTHCARE"
  | "HOUSING"
  | "FOOD_ASSISTANCE"
  | "ENERGY_ASSISTANCE"
  | "WORKFORCE"
  | "SOCIAL_SERVICES"
  | "VETERANS_SERVICES"
  | "DISABILITY_SERVICES"
  | "IDENTITY_AND_RECORDS"
  | "OTHER";

export type GovernmentIntegrationStatus =
  | "PLANNED"
  | "RESEARCHING"
  | "ACCESS_REQUESTED"
  | "AGREEMENT_PENDING"
  | "CONFIGURED"
  | "TESTING"
  | "VERIFIED"
  | "OPERATIONAL"
  | "DEGRADED"
  | "SUSPENDED"
  | "RETIRED";

export type GovernmentConnectionMethod =
  | "REST_API"
  | "SOAP_API"
  | "INBOUND_WEBHOOK"
  | "OUTBOUND_WEBHOOK"
  | "SECURE_FILE_TRANSFER"
  | "MANAGED_FILE_EXCHANGE"
  | "AUTHORIZED_MANUAL_WORKFLOW"
  | "NO_TECHNICAL_CONNECTION";

export type GovernmentAuthenticationMethod =
  | "OAUTH2"
  | "MUTUAL_TLS"
  | "API_KEY"
  | "SIGNED_REQUEST"
  | "SAML"
  | "OPENID_CONNECT"
  | "CERTIFICATE"
  | "MANUAL_AUTHORIZATION"
  | "UNSPECIFIED";

export type GovernmentDataClassification =
  | "PUBLIC"
  | "INTERNAL"
  | "CONFIDENTIAL"
  | "RESTRICTED"
  | "REGULATED";

export type GovernmentCapability =
  | "AGENCY_DIRECTORY_LOOKUP"
  | "PROGRAM_INFORMATION_READ"
  | "APPLICATION_SUBMISSION"
  | "APPLICATION_STATUS_READ"
  | "DOCUMENT_SUBMISSION"
  | "DOCUMENT_STATUS_READ"
  | "CASE_MILESTONE_READ"
  | "APPOINTMENT_REQUEST"
  | "APPOINTMENT_STATUS_READ"
  | "REFERRAL_SUBMISSION"
  | "REFERRAL_STATUS_READ"
  | "AGENCY_NOTIFICATION_RECEIVE"
  | "AGENCY_NOTIFICATION_SEND"
  | "ELIGIBILITY_INFORMATION_READ"
  | "ELIGIBILITY_DECISION_MAKE"
  | "PAYMENT_STATUS_READ"
  | "BENEFIT_PAYMENT_INITIATE";

export type GovernmentAuthorizationEvidenceType =
  | "AGENCY_APPROVAL"
  | "DATA_SHARING_AGREEMENT"
  | "BUSINESS_ASSOCIATE_AGREEMENT"
  | "SECURITY_REVIEW"
  | "PRIVACY_REVIEW"
  | "API_ACCESS_APPROVAL"
  | "TECHNICAL_SPECIFICATION"
  | "TEST_APPROVAL"
  | "PRODUCTION_APPROVAL"
  | "OTHER";

export interface GovernmentAgencyIdentity {
  agencyId: string;
  legalName: string;
  displayName: string;
  level: GovernmentAgencyLevel;
  category: GovernmentAgencyCategory;
  jurisdiction: string;
  parentAgencyId?: string;
  officialWebsite?: string;
  publicContactUrl?: string;
}

export interface GovernmentProgramReference {
  programId: string;
  agencyId: string;
  programName: string;
  description?: string;
  jurisdiction: string;
  publicInformationUrl?: string;
  applicationInformationUrl?: string;
  requiresSeparateAuthorization: boolean;
}

export interface GovernmentAuthorizationEvidence {
  evidenceId: string;
  agencyId: string;
  evidenceType: GovernmentAuthorizationEvidenceType;
  reference: string;
  issuingAuthority: string;
  issuedAt?: string;
  expiresAt?: string;
  verifiedAt?: string;
  verifiedBy?: string;
  documentDigest?: string;
  notes?: string;
}

export interface GovernmentEndpointDefinition {
  endpointId: string;
  name: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  environment: "SANDBOX" | "TEST" | "PRODUCTION";
  authenticationMethod: GovernmentAuthenticationMethod;
  requiredScopes: string[];
  enabled: boolean;
  lastVerifiedAt?: string;
}

export interface GovernmentDataExchangePolicy {
  policyId: string;
  agencyId: string;
  allowedClassifications: GovernmentDataClassification[];
  permittedDataCategories: string[];
  permittedPurposes: string[];
  minimumNecessary: boolean;
  requiresResidentConsent: boolean;
  requiresLegalAuthority: boolean;
  retentionPolicyReference?: string;
  effectiveAt: string;
  expiresAt?: string;
}

export interface GovernmentCapabilityDeclaration {
  capability: GovernmentCapability;
  enabled: boolean;
  authorizationEvidenceIds: string[];
  endpointIds: string[];
  dataClassification: GovernmentDataClassification;
  requiresResidentConsent: boolean;
  requiresAdditionalLegalAuthority: boolean;
}

export interface GovernmentIntegrationRecord {
  integrationId: string;
  agencyId: string;
  programIds: string[];

  name: string;
  description: string;

  status: GovernmentIntegrationStatus;
  connectionMethod: GovernmentConnectionMethod;

  authenticationMethods: GovernmentAuthenticationMethod[];
  endpoints: GovernmentEndpointDefinition[];

  capabilities: GovernmentCapabilityDeclaration[];
  authorizationEvidenceIds: string[];

  dataExchangePolicyId?: string;

  environment: "DEVELOPMENT" | "STAGING" | "PRODUCTION";

  owner: string;
  technicalContact?: string;
  operationalContact?: string;

  enabled: boolean;

  createdAt: string;
  updatedAt: string;
  lastVerifiedAt?: string;
  lastSuccessfulExchangeAt?: string;

  suspensionReason?: string;
}

export interface GovernmentIntegrationRegistration {
  agencyId: string;
  programIds?: string[];
  name: string;
  description: string;
  connectionMethod: GovernmentConnectionMethod;
  environment: "DEVELOPMENT" | "STAGING" | "PRODUCTION";
  owner: string;
  technicalContact?: string;
  operationalContact?: string;
}

export interface GovernmentIntegrationVerification {
  integrationId: string;
  verified: boolean;
  verifiedAt: string;
  verifiedBy: string;
  verificationMethod: string;
  authorizationEvidenceIds: string[];
  testedCapabilities: GovernmentCapability[];
  failedCapabilities: GovernmentCapability[];
  testReportReference: string;
  productionApproved: boolean;
  findings: string[];
}

export interface GovernmentIntegrationHealth {
  integrationId: string;
  status: GovernmentIntegrationStatus;
  checkedAt: string;
  reachable: boolean | null;
  authenticated: boolean | null;
  authorized: boolean | null;
  latencyMs?: number;
  consecutiveFailures: number;
  lastSuccessfulExchangeAt?: string;
  diagnosticReference?: string;
}

export interface GovernmentIntegrationSearch {
  agencyId?: string;
  level?: GovernmentAgencyLevel;
  category?: GovernmentAgencyCategory;
  jurisdiction?: string;
  status?: GovernmentIntegrationStatus;
  capability?: GovernmentCapability;
  environment?: "DEVELOPMENT" | "STAGING" | "PRODUCTION";
  enabled?: boolean;
  limit?: number;
  cursor?: string;
}

export interface GovernmentIntegrationSummary {
  total: number;
  planned: number;
  researching: number;
  accessRequested: number;
  agreementPending: number;
  configured: number;
  testing: number;
  verified: number;
  operational: number;
  degraded: number;
  suspended: number;
  retired: number;
}

export interface GovernmentIntegrationAuditEvent {
  eventId: string;
  integrationId: string;
  agencyId: string;
  action: string;
  actorId: string;
  occurredAt: string;
  outcome: "SUCCESS" | "FAILURE" | "BLOCKED";
  reason?: string;
  correlationId?: string;
}

export interface GovernmentIntegrationRepository {
  findAgency(
    agencyId: string,
  ): Promise<GovernmentAgencyIdentity | null>;

  findProgram(
    programId: string,
  ): Promise<GovernmentProgramReference | null>;

  findIntegration(
    integrationId: string,
  ): Promise<GovernmentIntegrationRecord | null>;

  findByAgency(
    agencyId: string,
  ): Promise<GovernmentIntegrationRecord[]>;

  search(
    filter: GovernmentIntegrationSearch,
  ): Promise<{
    items: GovernmentIntegrationRecord[];
    nextCursor?: string;
    total?: number;
  }>;

  create(
    record: GovernmentIntegrationRecord,
  ): Promise<void>;

  update(
    record: GovernmentIntegrationRecord,
  ): Promise<void>;

  listAuthorizationEvidence(
    integrationId: string,
  ): Promise<GovernmentAuthorizationEvidence[]>;
}

export interface GovernmentIntegrationAuditSink {
  record(
    event: GovernmentIntegrationAuditEvent,
  ): Promise<void>;
}

export interface GovernmentIntegrationPrincipal {
  actorId: string;
  permissions: string[];
  integrationIds: string[];
  agencyIds: string[];
  authenticated: boolean;
}

export interface GovernmentIntegrationResult<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
  };
  correlationId: string;
}


import type { IntegrationStatus } from "./integration-status";

/**
 * BEAST 3.0 — GitHub Integration Engine
 *
 * Shared integration registry data contracts.
 *
 * These types describe intended and verified integrations.
 * They do not establish external authorization or connectivity.
 */

export const INTEGRATION_CATEGORIES = [
  "GOVERNMENT",
  "PUBLIC_BENEFITS",
  "HEALTHCARE",
  "HOUSING",
  "UTILITIES",
  "COMMUNITY_SERVICES",
  "WORKFORCE",
  "TRANSPORTATION",
  "IDENTITY",
  "DOCUMENT_STORAGE",
  "COMMUNICATIONS",
  "CLOUD_INFRASTRUCTURE",
  "DEVELOPER_PLATFORM",
  "INTERNAL_BEAST"
] as const;

export type IntegrationCategory =
  (typeof INTEGRATION_CATEGORIES)[number];

export const COMMUNICATION_METHODS = [
  "REST_API",
  "INCOMING_WEBHOOK",
  "OUTGOING_WEBHOOK",
  "SFTP",
  "MANAGED_FILE_TRANSFER",
  "ENCRYPTED_FILE_EXCHANGE",
  "MANUAL_WORKFLOW"
] as const;

export type CommunicationMethod =
  (typeof COMMUNICATION_METHODS)[number];

export const AUTHENTICATION_METHODS = [
  "OAUTH2",
  "CLIENT_CREDENTIALS",
  "API_KEY",
  "MUTUAL_TLS",
  "SIGNED_WEBHOOK",
  "SSH_KEY",
  "MANUAL_VERIFICATION",
  "NONE_DOCUMENTED"
] as const;

export type AuthenticationMethod =
  (typeof AUTHENTICATION_METHODS)[number];

export const DATA_CLASSIFICATIONS = [
  "PUBLIC",
  "INTERNAL",
  "CONFIDENTIAL",
  "SENSITIVE",
  "RESTRICTED"
] as const;

export type IntegrationDataClassification =
  (typeof DATA_CLASSIFICATIONS)[number];

export type EvidenceType =
  | "AUTHORIZATION"
  | "CONTRACT"
  | "DATA_SHARING_AGREEMENT"
  | "SECURITY_REVIEW"
  | "PRIVACY_REVIEW"
  | "TECHNICAL_DOCUMENTATION"
  | "TEST_REPORT"
  | "PRODUCTION_APPROVAL"
  | "VERIFICATION_REPORT";

export interface IntegrationEvidence {
  id: string;
  type: EvidenceType;
  reference: string;
  description: string;
  issuer?: string;
  issuedAt?: string;
  expiresAt?: string;
  verifiedAt?: string;
  verifiedBy?: string;
}

export interface IntegrationOwner {
  team: string;
  contactRole: string;
  escalationRole?: string;
}

export interface IntegrationEndpoint {
  baseUrl?: string;
  healthCheckPath?: string;
  documentationUrl?: string;
  environment: "DEVELOPMENT" | "TEST" | "STAGING" | "PRODUCTION";
}

export interface IntegrationRetryPolicy {
  enabled: boolean;
  maxAttempts: number;
  initialDelayMs: number;
  maximumDelayMs: number;
  exponentialBackoff: boolean;
}

export interface IntegrationCapabilities {
  supportsRead: boolean;
  supportsWrite: boolean;
  supportsEvents: boolean;
  supportsStatusChecks: boolean;
  supportedMethods: CommunicationMethod[];
}

export interface IntegrationRecord {
  id: string;
  code: string;
  name: string;
  description: string;

  category: IntegrationCategory;
  status: IntegrationStatus;

  externalOrganization: string;
  owner: IntegrationOwner;

  communicationMethods: CommunicationMethod[];
  authenticationMethods: AuthenticationMethod[];

  endpoints: IntegrationEndpoint[];

  dataClassification: IntegrationDataClassification;

  capabilities: IntegrationCapabilities;

  retryPolicy: IntegrationRetryPolicy;

  evidence: IntegrationEvidence[];

  authorizedScopes: string[];

  enabled: boolean;

  createdAt: string;
  updatedAt: string;
  lastVerifiedAt?: string;
  lastSuccessfulConnectionAt?: string;

  metadata?: Record<string, string | number | boolean | null>;
}

export interface IntegrationRegistrationInput {
  code: string;
  name: string;
  description: string;
  category: IntegrationCategory;
  externalOrganization: string;
  owner: IntegrationOwner;
  communicationMethods: CommunicationMethod[];
  authenticationMethods: AuthenticationMethod[];
  dataClassification: IntegrationDataClassification;
  capabilities: IntegrationCapabilities;
  retryPolicy: IntegrationRetryPolicy;
}

export interface IntegrationUpdateInput {
  name?: string;
  description?: string;
  owner?: IntegrationOwner;
  communicationMethods?: CommunicationMethod[];
  authenticationMethods?: AuthenticationMethod[];
  dataClassification?: IntegrationDataClassification;
  capabilities?: IntegrationCapabilities;
  retryPolicy?: IntegrationRetryPolicy;
  enabled?: boolean;
}

export interface IntegrationSearchFilters {
  status?: IntegrationStatus;
  category?: IntegrationCategory;
  communicationMethod?: CommunicationMethod;
  externalOrganization?: string;
  enabled?: boolean;
}

export interface IntegrationRegistryResult {
  records: IntegrationRecord[];
  total: number;
  page: number;
  pageSize: number;
}

export interface IntegrationVerificationResult {
  integrationId: string;
  verified: boolean;
  checkedAt: string;
  checks: Array<{
    name: string;
    passed: boolean;
    description: string;
  }>;
  evidenceReference?: string;
}

export interface IntegrationHealthSnapshot {
  integrationId: string;
  status: IntegrationStatus;
  checkedAt: string;
  reachable: boolean;
  latencyMs?: number;
  failureCode?: string;
}

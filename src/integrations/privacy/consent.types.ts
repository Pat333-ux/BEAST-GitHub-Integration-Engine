
/**
 * BEAST GitHub Integration Engine
 * Phase 8: Consent and Privacy
 *
 * Defines the contracts used to record, verify, evaluate,
 * and withdraw resident consent for information sharing.
 *
 * This file defines types only. It does not itself grant
 * legal authority or authorize access to external systems.
 */

export type ConsentStatus =
  | "DRAFT"
  | "PENDING"
  | "ACTIVE"
  | "EXPIRED"
  | "WITHDRAWN"
  | "REVOKED"
  | "SUPERSEDED";

export type ConsentPurpose =
  | "BENEFITS_COORDINATION"
  | "HEALTHCARE_COORDINATION"
  | "HOUSING_ASSISTANCE"
  | "UTILITY_ASSISTANCE"
  | "EMPLOYMENT_SUPPORT"
  | "TRANSPORTATION_SUPPORT"
  | "COMMUNITY_REFERRAL"
  | "GENERAL_CASE_COORDINATION"
  | "OTHER";

export type ConsentDataCategory =
  | "IDENTITY"
  | "CONTACT_INFORMATION"
  | "HOUSEHOLD_INFORMATION"
  | "BENEFIT_APPLICATION"
  | "BENEFIT_STATUS"
  | "INCOME_INFORMATION"
  | "EMPLOYMENT_INFORMATION"
  | "HOUSING_INFORMATION"
  | "UTILITY_INFORMATION"
  | "HEALTHCARE_INFORMATION"
  | "DOCUMENT_METADATA"
  | "REFERRAL_INFORMATION";

export type ConsentRecipientType =
  | "GOVERNMENT_AGENCY"
  | "HEALTHCARE_PROVIDER"
  | "COMMUNITY_ORGANIZATION"
  | "HOUSING_PROVIDER"
  | "UTILITY_PROVIDER"
  | "WORKFORCE_PROVIDER"
  | "INTERNAL_BEAST_SERVICE"
  | "OTHER";

export type ConsentCaptureMethod =
  | "RESIDENT_PORTAL"
  | "IN_PERSON"
  | "SIGNED_DOCUMENT"
  | "AUTHORIZED_REPRESENTATIVE"
  | "STAFF_ASSISTED"
  | "OTHER";

export type ConsentActorType =
  | "RESIDENT"
  | "AUTHORIZED_REPRESENTATIVE"
  | "AUTHORIZED_STAFF"
  | "SYSTEM";

export interface ConsentActor {
  actorId: string;
  actorType: ConsentActorType;
  authorityReference?: string;
}

export interface ConsentRecipient {
  recipientId: string;
  recipientName: string;
  recipientType: ConsentRecipientType;
  integrationId?: string;
}

export interface ConsentScope {
  purposes: ConsentPurpose[];
  dataCategories: ConsentDataCategory[];
  recipientIds: string[];
  permittedActions: (
    | "READ"
    | "TRANSMIT"
    | "RECEIVE"
    | "USE_FOR_REFERRAL"
  )[];
  limitations?: string[];
}

export interface ConsentEvidence {
  evidenceId: string;
  captureMethod: ConsentCaptureMethod;
  documentReference?: string;
  signatureReference?: string;
  capturedAt: string;
  capturedBy: ConsentActor;
  consentTextVersion: string;
  evidenceIntegrityHash?: string;
}

export interface ConsentRecord {
  consentId: string;

  /**
   * Use a pseudonymous internal resident reference.
   * Do not place names, Social Security numbers, or
   * other direct identifiers in this field.
   */
  residentReference: string;

  status: ConsentStatus;
  scope: ConsentScope;
  recipients: ConsentRecipient[];

  evidence: ConsentEvidence;

  effectiveAt: string;
  expiresAt?: string;

  createdAt: string;
  updatedAt: string;

  version: number;
  supersedesConsentId?: string;

  withdrawal?: ConsentWithdrawal;
}

export interface ConsentWithdrawal {
  withdrawalId: string;
  withdrawnAt: string;
  withdrawnBy: ConsentActor;
  reason?: string;
  affectedRecipientIds: string[];
  effectiveImmediately: boolean;
}

export interface ConsentEvaluationRequest {
  residentReference: string;
  recipientId: string;
  purpose: ConsentPurpose;
  requestedDataCategories: ConsentDataCategory[];
  requestedActions: ConsentScope["permittedActions"];
  evaluatedAt?: string;
}

export interface ConsentEvaluationResult {
  authorized: boolean;
  consentId?: string;
  consentVersion?: number;
  evaluatedAt: string;

  permittedDataCategories: ConsentDataCategory[];

  denialReasons: (
    | "NO_ACTIVE_CONSENT"
    | "CONSENT_EXPIRED"
    | "CONSENT_WITHDRAWN"
    | "RECIPIENT_NOT_AUTHORIZED"
    | "PURPOSE_NOT_AUTHORIZED"
    | "DATA_CATEGORY_NOT_AUTHORIZED"
    | "ACTION_NOT_AUTHORIZED"
    | "CONSENT_NOT_YET_EFFECTIVE"
    | "ADDITIONAL_AUTHORITY_REQUIRED"
  )[];
}

export interface ConsentCreationRequest {
  residentReference: string;
  scope: ConsentScope;
  recipients: ConsentRecipient[];
  evidence: ConsentEvidence;
  effectiveAt: string;
  expiresAt?: string;
  createdBy: ConsentActor;
}

export interface ConsentWithdrawalRequest {
  consentId: string;
  withdrawnBy: ConsentActor;
  reason?: string;
  affectedRecipientIds: string[];
  effectiveImmediately: boolean;
}

export interface ConsentAuditEntry {
  auditId: string;
  consentId: string;
  residentReference: string;
  action:
    | "CREATED"
    | "ACTIVATED"
    | "EVALUATED"
    | "WITHDRAWN"
    | "EXPIRED"
    | "REVOKED"
    | "SUPERSEDED";
  actor: ConsentActor;
  occurredAt: string;
  reasonCode?: string;
  correlationId?: string;
}

export interface ConsentRepository {
  create(record: ConsentRecord): Promise<ConsentRecord>;

  findById(
    consentId: string
  ): Promise<ConsentRecord | null>;

  findActiveForResident(
    residentReference: string
  ): Promise<ConsentRecord[]>;

  update(
    consentId: string,
    changes: Partial<ConsentRecord>
  ): Promise<ConsentRecord>;

  findByResidentAndRecipient(
    residentReference: string,
    recipientId: string
  ): Promise<ConsentRecord[]>;
}

export interface ConsentAuditRepository {
  append(entry: ConsentAuditEntry): Promise<void>;

  findByConsentId(
    consentId: string
  ): Promise<ConsentAuditEntry[]>;
}

export interface ConsentEvaluator {
  evaluate(
    request: ConsentEvaluationRequest
  ): Promise<ConsentEvaluationResult>;
}

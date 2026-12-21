
export type AuditEventCategory =
  | "AUTHENTICATION"
  | "AUTHORIZATION"
  | "DATA_ACCESS"
  | "DATA_EXCHANGE"
  | "CONSENT"
  | "INTEGRATION_CONFIGURATION"
  | "WEBHOOK"
  | "EVENT_PROCESSING"
  | "SECURITY"
  | "ADMINISTRATION"
  | "SYSTEM";

export type AuditOutcome =
  | "SUCCESS"
  | "DENIED"
  | "FAILED"
  | "PARTIAL";

export type AuditSeverity =
  | "INFO"
  | "WARNING"
  | "ERROR"
  | "CRITICAL";

export type AuditActorType =
  | "RESIDENT"
  | "STAFF"
  | "ADMINISTRATOR"
  | "INTEGRATION"
  | "SYSTEM"
  | "SERVICE_ACCOUNT";

export type AuditResourceType =
  | "INTEGRATION"
  | "CREDENTIAL"
  | "CONSENT"
  | "WEBHOOK"
  | "EVENT"
  | "API_ROUTE"
  | "RESIDENT_REFERENCE"
  | "CONFIGURATION"
  | "USER_ACCOUNT"
  | "SYSTEM_RESOURCE";

export interface AuditActor {
  actorId: string;
  actorType: AuditActorType;
  organizationId?: string;
  serviceName?: string;
}

export interface AuditResource {
  resourceType: AuditResourceType;
  resourceId: string;
  resourceVersion?: number;
}

export interface AuditRequestContext {
  correlationId?: string;
  requestId?: string;
  traceId?: string;
  sourceIpHash?: string;
  userAgentFamily?: string;
  httpMethod?: string;
  routeTemplate?: string;
}

export interface AuditDataClassification {
  classification:
    | "PUBLIC"
    | "INTERNAL"
    | "CONFIDENTIAL"
    | "RESTRICTED";
  dataCategories: string[];
  containsDirectIdentifiers: boolean;
  containsSensitivePayload: boolean;
}

export interface AuditEvent {
  auditId: string;
  schemaVersion: 1;

  category: AuditEventCategory;
  action: string;
  outcome: AuditOutcome;
  severity: AuditSeverity;

  actor: AuditActor;
  resource?: AuditResource;
  requestContext?: AuditRequestContext;
  dataClassification?: AuditDataClassification;

  reasonCodes: string[];

  // Strictly allowlisted, non-sensitive metadata only.
  metadata: Record<string, string | number | boolean | null>;

  occurredAt: Date;
  recordedAt: Date;
}

export interface CreateAuditEventInput {
  category: AuditEventCategory;
  action: string;
  outcome: AuditOutcome;
  severity: AuditSeverity;
  actor: AuditActor;
  resource?: AuditResource;
  requestContext?: AuditRequestContext;
  dataClassification?: AuditDataClassification;
  reasonCodes?: string[];
  metadata?: Record<string, unknown>;
  occurredAt?: Date;
}

export interface AuditSearchFilter {
  auditId?: string;
  categories?: AuditEventCategory[];
  outcomes?: AuditOutcome[];
  severities?: AuditSeverity[];
  actorId?: string;
  actorTypes?: AuditActorType[];
  resourceType?: AuditResourceType;
  resourceId?: string;
  correlationId?: string;
  from?: Date;
  to?: Date;
  limit?: number;
  cursor?: string;
}

export interface AuditSearchResult {
  events: AuditEvent[];
  nextCursor?: string;
  hasMore: boolean;
}

export interface AuditRepository {
  append(event: AuditEvent): Promise<void>;

  findById(auditId: string): Promise<AuditEvent | null>;

  search(filter: AuditSearchFilter): Promise<AuditSearchResult>;
}

export interface AuditRetentionPolicy {
  policyId: string;
  category: AuditEventCategory;
  retentionDays: number;
  legalHoldEnabled: boolean;
  enabled: boolean;
  reviewedAt: Date;
  reviewedBy: string;
}

export interface AuditIntegrityCheckpoint {
  checkpointId: string;
  firstAuditId: string;
  lastAuditId: string;
  eventCount: number;
  previousCheckpointHash?: string;
  checkpointHash: string;
  createdAt: Date;
}

export interface AuditIntegrityRepository {
  createCheckpoint(
    checkpoint: AuditIntegrityCheckpoint,
  ): Promise<void>;

  findLatestCheckpoint(): Promise<AuditIntegrityCheckpoint | null>;
}

export interface AuditVerificationResult {
  verified: boolean;
  checkedEventCount: number;
  checkpointId?: string;
  failureCode?: string;
  verifiedAt: Date;
}

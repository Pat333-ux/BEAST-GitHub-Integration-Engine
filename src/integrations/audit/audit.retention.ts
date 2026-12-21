
import { randomUUID } from "node:crypto";

export type AuditRetentionAction =
  | "RETAIN"
  | "ARCHIVE"
  | "DELETE";

export type AuditRetentionStatus =
  | "ACTIVE"
  | "ARCHIVED"
  | "PENDING_DELETION"
  | "DELETED"
  | "LEGAL_HOLD";

export interface AuditRetentionPolicy {
  policyId: string;
  name: string;
  description: string;
  applicableCategories: string[];
  retentionDays: number;
  actionAfterRetention: AuditRetentionAction;
  requiresApproval: boolean;
  enabled: boolean;
  effectiveAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
}

export interface AuditLegalHold {
  holdId: string;
  resourceType: "AUDIT_EVENT" | "AUDIT_CATEGORY" | "ALL_AUDIT";
  resourceId?: string;
  category?: string;
  reason: string;
  authorityReference: string;
  placedBy: string;
  placedAt: string;
  expiresAt?: string;
  releasedAt?: string;
  releasedBy?: string;
  releaseReason?: string;
  active: boolean;
}

export interface AuditRetentionRecord {
  retentionRecordId: string;
  auditId: string;
  policyId: string;
  status: AuditRetentionStatus;
  eligibleAt: string;
  evaluatedAt: string;
  action: AuditRetentionAction;
  legalHoldApplied: boolean;
  approvalRequired: boolean;
  approvedBy?: string;
  approvedAt?: string;
  completedAt?: string;
  completionReference?: string;
}

export interface AuditRetentionEvaluation {
  auditId: string;
  policyId?: string;
  action: AuditRetentionAction;
  eligible: boolean;
  blockedByLegalHold: boolean;
  approvalRequired: boolean;
  eligibleAt?: string;
  reason: string;
}

export interface AuditRetentionRepository {
  findPolicyForCategory(
    category: string,
  ): Promise<AuditRetentionPolicy | null>;

  findActiveLegalHolds(
    auditId: string,
    category: string,
  ): Promise<AuditLegalHold[]>;

  createRetentionRecord(
    record: AuditRetentionRecord,
  ): Promise<void>;

  findRetentionRecord(
    auditId: string,
  ): Promise<AuditRetentionRecord | null>;

  updateRetentionRecord(
    record: AuditRetentionRecord,
  ): Promise<void>;

  listEligibleRecords(
    before: string,
    limit: number,
  ): Promise<AuditRetentionRecord[]>;

  createLegalHold(
    hold: AuditLegalHold,
  ): Promise<void>;

  releaseLegalHold(
    holdId: string,
    releasedBy: string,
    releaseReason: string,
    releasedAt: string,
  ): Promise<void>;
}

export interface AuditRetentionEvent {
  eventId: string;
  action:
    | "POLICY_EVALUATED"
    | "LEGAL_HOLD_PLACED"
    | "LEGAL_HOLD_RELEASED"
    | "ARCHIVE_APPROVED"
    | "DELETION_APPROVED"
    | "RETENTION_COMPLETED";
  auditId?: string;
  holdId?: string;
  policyId?: string;
  actorId: string;
  occurredAt: string;
  reason: string;
}

export interface AuditRetentionAuditSink {
  record(event: AuditRetentionEvent): Promise<void>;
}

export interface AuditRetentionOptions {
  maximumProcessingBatch?: number;
}

export class AuditRetentionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuditRetentionError";
  }
}

export class AuditRetentionService {
  private readonly maximumProcessingBatch: number;

  constructor(
    private readonly repository: AuditRetentionRepository,
    private readonly auditSink: AuditRetentionAuditSink,
    options: AuditRetentionOptions = {},
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.maximumProcessingBatch =
      options.maximumProcessingBatch ?? 250;

    if (
      !Number.isInteger(this.maximumProcessingBatch) ||
      this.maximumProcessingBatch < 1 ||
      this.maximumProcessingBatch > 2000
    ) {
      throw new AuditRetentionError(
        "Processing batch must be between 1 and 2000.",
      );
    }
  }

  async evaluate(
    auditId: string,
    category: string,
    recordedAt: string,
  ): Promise<AuditRetentionEvaluation> {
    const now = this.clock();

    if (
      !auditId.trim() ||
      !category.trim() ||
      Number.isNaN(now.getTime())
    ) {
      throw new AuditRetentionError(
        "Valid audit ID, category, and service clock are required.",
      );
    }

    const policy =
      await this.repository.findPolicyForCategory(category);

    if (!policy || !policy.enabled) {
      return {
        auditId,
        action: "RETAIN",
        eligible: false,
        blockedByLegalHold: false,
        approvalRequired: false,
        reason: "No active retention policy applies.",
      };
    }

    if (
      !Number.isInteger(policy.retentionDays) ||
      policy.retentionDays < 1
    ) {
      throw new AuditRetentionError(
        "Retention policy has an invalid retention period.",
      );
    }

    const eventDate = new Date(recordedAt);

    if (Number.isNaN(eventDate.getTime())) {
      throw new AuditRetentionError(
        "Audit record timestamp is invalid.",
      );
    }

    const eligibleAt = new Date(
      eventDate.getTime() +
        policy.retentionDays * 24 * 60 * 60 * 1000,
    );

    const holds =
      await this.repository.findActiveLegalHolds(
        auditId,
        category,
      );

    const blockedByLegalHold = holds.some((hold) => {
      if (!hold.active) return false;

      if (hold.expiresAt) {
        const expiration = new Date(hold.expiresAt);

        if (
          !Number.isNaN(expiration.getTime()) &&
          expiration.getTime() <= now.getTime()
        ) {
          return false;
        }
      }

      return true;
    });

    const eligible =
      !blockedByLegalHold &&
      now.getTime() >= eligibleAt.getTime() &&
      policy.actionAfterRetention !== "RETAIN";

    const action = blockedByLegalHold
      ? "RETAIN"
      : policy.actionAfterRetention;

    const evaluation: AuditRetentionEvaluation = {
      auditId,
      policyId: policy.policyId,
      action,
      eligible,
      blockedByLegalHold,
      approvalRequired: policy.requiresApproval,
      eligibleAt: eligibleAt.toISOString(),
      reason: blockedByLegalHold
        ? "An active legal hold prevents retention processing."
        : eligible
          ? "Retention period has elapsed."
          : "Retention period has not elapsed or policy requires continued retention.",
    };

    await this.auditSink.record({
      eventId: randomUUID(),
      action: "POLICY_EVALUATED",
      auditId,
      policyId: policy.policyId,
      actorId: "SYSTEM_RETENTION_SERVICE",
      occurredAt: now.toISOString(),
      reason: evaluation.reason,
    });

    return evaluation;
  }

  async placeLegalHold(
    input: Omit<
      AuditLegalHold,
      "holdId" | "placedAt" | "active"
    >,
  ): Promise<AuditLegalHold> {
    if (
      !input.placedBy.trim() ||
      !input.reason.trim() ||
      !input.authorityReference.trim()
    ) {
      throw new AuditRetentionError(
        "Legal hold requires an actor, reason, and authority reference.",
      );
    }

    const now = this.clock();

    const hold: AuditLegalHold = {
      ...input,
      holdId: randomUUID(),
      placedAt: now.toISOString(),
      active: true,
    };

    await this.repository.createLegalHold(hold);

    await this.auditSink.record({
      eventId: randomUUID(),
      action: "LEGAL_HOLD_PLACED",
      holdId: hold.holdId,
      auditId: hold.resourceId,
      actorId: hold.placedBy,
      occurredAt: now.toISOString(),
      reason: hold.reason,
    });

    return hold;
  }

  async releaseLegalHold(
    holdId: string,
    releasedBy: string,
    releaseReason: string,
  ): Promise<void> {
    if (
      !holdId.trim() ||
      !releasedBy.trim() ||
      !releaseReason.trim()
    ) {
      throw new AuditRetentionError(
        "Hold ID, releasing actor, and release reason are required.",
      );
    }

    const now = this.clock();

    await this.repository.releaseLegalHold(
      holdId,
      releasedBy,
      releaseReason,
      now.toISOString(),
    );

    await this.auditSink.record({
      eventId: randomUUID(),
      action: "LEGAL_HOLD_RELEASED",
      holdId,
      actorId: releasedBy,
      occurredAt: now.toISOString(),
      reason: releaseReason,
    });
  }

  async approveAction(
    auditId: string,
    action: "ARCHIVE" | "DELETE",
    approvedBy: string,
    reason: string,
  ): Promise<AuditRetentionRecord> {
    if (
      !auditId.trim() ||
      !approvedBy.trim() ||
      !reason.trim()
    ) {
      throw new AuditRetentionError(
        "Audit ID, approver, and approval reason are required.",
      );
    }

    const record =
      await this.repository.findRetentionRecord(auditId);

    if (!record) {
      throw new AuditRetentionError(
        "Retention record does not exist.",
      );
    }

    if (record.action !== action) {
      throw new AuditRetentionError(
        "Requested action does not match the retention record.",
      );
    }

    if (
      record.status === "DELETED" ||
      record.status === "ARCHIVED" ||
      record.status === "LEGAL_HOLD"
    ) {
      throw new AuditRetentionError(
        "Retention record is not eligible for approval.",
      );
    }

    const holds =
      await this.repository.findActiveLegalHolds(
        auditId,
        "",
      );

    if (holds.some((hold) => hold.active)) {
      throw new AuditRetentionError(
        "A legal hold prevents this approval.",
      );
    }

    const now = this.clock();

    record.approvedBy = approvedBy;
    record.approvedAt = now.toISOString();
    record.status = "PENDING_DELETION";

    await this.repository.updateRetentionRecord(record);

    await this.auditSink.record({
      eventId: randomUUID(),
      action:
        action === "DELETE"
          ? "DELETION_APPROVED"
          : "ARCHIVE_APPROVED",
      auditId,
      policyId: record.policyId,
      actorId: approvedBy,
      occurredAt: now.toISOString(),
      reason,
    });

    return record;
  }

  async completeAction(
    auditId: string,
    action: "ARCHIVE" | "DELETE",
    completionReference: string,
  ): Promise<AuditRetentionRecord> {
    if (!completionReference.trim()) {
      throw new AuditRetentionError(
        "A completion reference is required.",
      );
    }

    const record =
      await this.repository.findRetentionRecord(auditId);

    if (!record) {
      throw new AuditRetentionError(
        "Retention record does not exist.",
      );
    }

    if (
      record.action !== action ||
      record.approvalRequired && !record.approvedAt
    ) {
      throw new AuditRetentionError(
        "Retention action is not authorized for completion.",
      );
    }

    const holds =
      await this.repository.findActiveLegalHolds(
        auditId,
        "",
      );

    if (holds.some((hold) => hold.active)) {
      throw new AuditRetentionError(
        "A legal hold prevents completion.",
      );
    }

    const now = this.clock();

    record.status =
      action === "ARCHIVE" ? "ARCHIVED" : "DELETED";
    record.completedAt = now.toISOString();
    record.completionReference = completionReference;

    await this.repository.updateRetentionRecord(record);

    await this.auditSink.record({
      eventId: randomUUID(),
      action: "RETENTION_COMPLETED",
      auditId,
      policyId: record.policyId,
      actorId: "SYSTEM_RETENTION_SERVICE",
      occurredAt: now.toISOString(),
      reason: `${action} completed: ${completionReference}`,
    });

    return record;
  }

  async listEligible(
    before: Date = this.clock(),
    limit = this.maximumProcessingBatch,
  ): Promise<AuditRetentionRecord[]> {
    if (
      Number.isNaN(before.getTime()) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > this.maximumProcessingBatch
    ) {
      throw new AuditRetentionError(
        "Invalid eligibility query parameters.",
      );
    }

    return this.repository.listEligibleRecords(
      before.toISOString(),
      limit,
    );
  }
}


import type {
  ConsentEvaluationRequest,
  ConsentEvaluationResult,
  ConsentRecord,
  ConsentRepository,
} from "./consent.types";

import { ConsentEvaluator } from "./consent.evaluator";
import {
  ConsentAuditService,
  type ConsentAuditAction,
  type ConsentAuditEntry,
  type ConsentAuditOutcome,
} from "./consent.audit";

export interface CreateConsentInput {
  consent: ConsentRecord;
  actorId: string;
  actorType: "RESIDENT" | "STAFF" | "SYSTEM" | "INTEGRATION";
  correlationId?: string;
}

export interface UpdateConsentInput {
  consentId: string;
  expectedVersion: number;
  changes: Partial<ConsentRecord>;
  actorId: string;
  actorType: "RESIDENT" | "STAFF" | "SYSTEM" | "INTEGRATION";
  correlationId?: string;
}

export interface WithdrawConsentInput {
  consentId: string;
  expectedVersion: number;
  actorId: string;
  actorType: "RESIDENT" | "STAFF";
  reasonCode: string;
  correlationId?: string;
}

export interface ConsentServiceDependencies {
  repository: ConsentRepository;
  evaluator: ConsentEvaluator;
  audit: ConsentAuditService;
}

export class ConsentService {
  constructor(
    private readonly dependencies: ConsentServiceDependencies,
  ) {}

  async create(input: CreateConsentInput): Promise<ConsentRecord> {
    this.validateActor(input.actorId);

    const consent = await this.dependencies.repository.create(input.consent);

    await this.recordAudit({
      consentId: consent.consentId,
      consentVersion: consent.version,
      action: "CONSENT_CREATED",
      outcome: "SUCCESS",
      actorId: input.actorId,
      actorType: input.actorType,
      correlationId: input.correlationId,
    });

    return consent;
  }

  async getById(consentId: string): Promise<ConsentRecord | null> {
    this.validateIdentifier(consentId, "consentId");
    return this.dependencies.repository.findById(consentId);
  }

  async evaluate(
    request: ConsentEvaluationRequest,
    auditContext: {
      actorId: string;
      actorType: "RESIDENT" | "STAFF" | "SYSTEM" | "INTEGRATION";
      correlationId?: string;
    },
  ): Promise<ConsentEvaluationResult> {
    this.validateActor(auditContext.actorId);

    const result = await this.dependencies.evaluator.evaluate(request);

    await this.dependencies.audit.recordEvaluation({
      consentId: result.consentId,
      consentVersion: result.consentVersion,
      actorId: auditContext.actorId,
      actorType: auditContext.actorType,
      permitted: result.permitted,
      denialReasons: result.denialReasons,
      correlationId: auditContext.correlationId,
      requestedCategoryCount: request.dataCategories.length,
      requestedActionCount: request.actions.length,
      recipientId: request.recipientId,
      purpose: request.purpose,
    });

    return result;
  }

  async update(input: UpdateConsentInput): Promise<ConsentRecord> {
    this.validateActor(input.actorId);
    this.validateIdentifier(input.consentId, "consentId");
    this.validateVersion(input.expectedVersion);

    const existing = await this.requireConsent(input.consentId);

    if (existing.version !== input.expectedVersion) {
      throw new Error("CONSENT_VERSION_CONFLICT");
    }

    if (
      input.changes.consentId !== undefined &&
      input.changes.consentId !== existing.consentId
    ) {
      throw new Error("CONSENT_ID_IMMUTABLE");
    }

    if (
      input.changes.residentReference !== undefined &&
      input.changes.residentReference !== existing.residentReference
    ) {
      throw new Error("CONSENT_RESIDENT_IMMUTABLE");
    }

    if (
      input.changes.version !== undefined &&
      input.changes.version !== existing.version + 1
    ) {
      throw new Error("CONSENT_VERSION_MUST_INCREMENT");
    }

    const updated = await this.dependencies.repository.update(
      input.consentId,
      {
        ...input.changes,
        consentId: existing.consentId,
        residentReference: existing.residentReference,
        version: existing.version + 1,
        createdAt: existing.createdAt,
        updatedAt: new Date(),
      },
    );

    if (!updated) {
      throw new Error("CONSENT_UPDATE_FAILED");
    }

    await this.recordAudit({
      consentId: updated.consentId,
      consentVersion: updated.version,
      action: "CONSENT_UPDATED",
      outcome: "SUCCESS",
      actorId: input.actorId,
      actorType: input.actorType,
      correlationId: input.correlationId,
      metadata: {
        previousVersion: existing.version,
        newVersion: updated.version,
      },
    });

    return updated;
  }

  async withdraw(input: WithdrawConsentInput): Promise<ConsentRecord> {
    this.validateActor(input.actorId);
    this.validateIdentifier(input.consentId, "consentId");
    this.validateVersion(input.expectedVersion);

    if (!input.reasonCode.trim()) {
      throw new Error("WITHDRAWAL_REASON_REQUIRED");
    }

    const existing = await this.requireConsent(input.consentId);

    if (existing.version !== input.expectedVersion) {
      throw new Error("CONSENT_VERSION_CONFLICT");
    }

    if (existing.status !== "ACTIVE") {
      throw new Error("CONSENT_NOT_ACTIVE");
    }

    const now = new Date();

    const updated = await this.dependencies.repository.update(
      input.consentId,
      {
        status: "WITHDRAWN",
        version: existing.version + 1,
        updatedAt: now,
        withdrawal: {
          withdrawnAt: now,
          withdrawnBy: input.actorId,
          reasonCode: input.reasonCode.trim(),
        },
      },
    );

    if (!updated) {
      throw new Error("CONSENT_WITHDRAWAL_FAILED");
    }

    await this.recordAudit({
      consentId: updated.consentId,
      consentVersion: updated.version,
      action: "CONSENT_WITHDRAWN",
      outcome: "SUCCESS",
      actorId: input.actorId,
      actorType: input.actorType,
      correlationId: input.correlationId,
      reasonCodes: [input.reasonCode],
    });

    return updated;
  }

  private async requireConsent(consentId: string): Promise<ConsentRecord> {
    const record = await this.dependencies.repository.findById(consentId);

    if (!record) {
      throw new Error("CONSENT_NOT_FOUND");
    }

    return record;
  }

  private async recordAudit(input: {
    consentId?: string;
    consentVersion?: number;
    action: ConsentAuditAction;
    outcome: ConsentAuditOutcome;
    actorId: string;
    actorType: "RESIDENT" | "STAFF" | "SYSTEM" | "INTEGRATION";
    correlationId?: string;
    reasonCodes?: string[];
    metadata?: Record<string, unknown>;
  }): Promise<ConsentAuditEntry> {
    return this.dependencies.audit.record(input);
  }

  private validateActor(actorId: string): void {
    if (!actorId || !actorId.trim() || actorId.length > 128) {
      throw new Error("INVALID_CONSENT_ACTOR");
    }
  }

  private validateIdentifier(value: string, field: string): void {
    if (!value || !value.trim() || value.length > 128) {
      throw new Error(`INVALID_${field.toUpperCase()}`);
    }
  }

  private validateVersion(version: number): void {
    if (!Number.isInteger(version) || version < 1) {
      throw new Error("INVALID_CONSENT_VERSION");
    }
  }
}

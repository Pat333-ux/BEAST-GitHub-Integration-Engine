
import { randomUUID } from "node:crypto";

export type ConsentAuditAction =
  | "CONSENT_CREATED"
  | "CONSENT_UPDATED"
  | "CONSENT_EVALUATED"
  | "CONSENT_WITHDRAWN"
  | "CONSENT_REVOKED"
  | "CONSENT_EXPIRED"
  | "CONSENT_SUPERSEDED";

export type ConsentAuditOutcome =
  | "SUCCESS"
  | "DENIED"
  | "FAILED";

export interface ConsentAuditEntry {
  auditId: string;
  consentId: string | null;
  consentVersion: number | null;
  action: ConsentAuditAction;
  outcome: ConsentAuditOutcome;
  actorId: string;
  actorType: "RESIDENT" | "STAFF" | "SYSTEM" | "INTEGRATION";
  occurredAt: Date;
  correlationId: string | null;
  reasonCodes: string[];
  metadata: Record<string, string | number | boolean | null>;
}

export interface ConsentAuditRepository {
  append(entry: ConsentAuditEntry): Promise<void>;
}

export interface RecordConsentAuditInput {
  consentId?: string;
  consentVersion?: number;
  action: ConsentAuditAction;
  outcome: ConsentAuditOutcome;
  actorId: string;
  actorType: ConsentAuditEntry["actorType"];
  correlationId?: string;
  reasonCodes?: string[];
  metadata?: Record<string, unknown>;
  occurredAt?: Date;
}

const ALLOWED_METADATA_KEYS = new Set([
  "recipientId",
  "purpose",
  "requestedCategoryCount",
  "requestedActionCount",
  "evaluationResult",
  "sourceSystem",
  "workflow",
  "previousVersion",
  "newVersion",
]);

const MAX_REASON_CODES = 20;
const MAX_METADATA_STRING_LENGTH = 160;

export class ConsentAuditService {
  constructor(
    private readonly repository: ConsentAuditRepository,
  ) {}

  async record(input: RecordConsentAuditInput): Promise<ConsentAuditEntry> {
    this.validateInput(input);

    const entry: ConsentAuditEntry = {
      auditId: randomUUID(),
      consentId: input.consentId ?? null,
      consentVersion: input.consentVersion ?? null,
      action: input.action,
      outcome: input.outcome,
      actorId: input.actorId,
      actorType: input.actorType,
      occurredAt: input.occurredAt
        ? new Date(input.occurredAt)
        : new Date(),
      correlationId: input.correlationId ?? null,
      reasonCodes: this.sanitizeReasonCodes(input.reasonCodes ?? []),
      metadata: this.sanitizeMetadata(input.metadata ?? {}),
    };

    if (Number.isNaN(entry.occurredAt.getTime())) {
      throw new Error("Invalid consent audit timestamp.");
    }

    await this.repository.append(entry);

    return entry;
  }

  async recordEvaluation(input: {
    consentId?: string;
    consentVersion?: number;
    actorId: string;
    actorType: ConsentAuditEntry["actorType"];
    permitted: boolean;
    denialReasons?: string[];
    correlationId?: string;
    requestedCategoryCount: number;
    requestedActionCount: number;
    recipientId: string;
    purpose: string;
  }): Promise<ConsentAuditEntry> {
    return this.record({
      consentId: input.consentId,
      consentVersion: input.consentVersion,
      action: "CONSENT_EVALUATED",
      outcome: input.permitted ? "SUCCESS" : "DENIED",
      actorId: input.actorId,
      actorType: input.actorType,
      correlationId: input.correlationId,
      reasonCodes: input.denialReasons ?? [],
      metadata: {
        recipientId: input.recipientId,
        purpose: input.purpose,
        requestedCategoryCount: input.requestedCategoryCount,
        requestedActionCount: input.requestedActionCount,
        evaluationResult: input.permitted ? "PERMITTED" : "DENIED",
      },
    });
  }

  private validateInput(input: RecordConsentAuditInput): void {
    if (!input.actorId.trim()) {
      throw new Error("Consent audit actorId is required.");
    }

    if (
      input.consentVersion !== undefined &&
      (!Number.isInteger(input.consentVersion) ||
        input.consentVersion < 1)
    ) {
      throw new Error("Consent audit version must be a positive integer.");
    }

    if (
      input.consentId !== undefined &&
      !input.consentId.trim()
    ) {
      throw new Error("Consent audit consentId cannot be empty.");
    }

    if (
      input.correlationId !== undefined &&
      input.correlationId.length > 128
    ) {
      throw new Error("Consent audit correlationId is too long.");
    }
  }

  private sanitizeReasonCodes(codes: string[]): string[] {
    return [...new Set(
      codes
        .filter((code) => typeof code === "string")
        .map((code) => code.trim().toUpperCase())
        .filter((code) => /^[A-Z0-9_]{1,80}$/.test(code)),
    )].slice(0, MAX_REASON_CODES);
  }

  private sanitizeMetadata(
    metadata: Record<string, unknown>,
  ): Record<string, string | number | boolean | null> {
    const safe: Record<string, string | number | boolean | null> = {};

    for (const [key, value] of Object.entries(metadata)) {
      if (!ALLOWED_METADATA_KEYS.has(key)) continue;

      if (
        typeof value === "string" &&
        value.length <= MAX_METADATA_STRING_LENGTH
      ) {
        safe[key] = value;
      } else if (
        typeof value === "number" &&
        Number.isFinite(value)
      ) {
        safe[key] = value;
      } else if (typeof value === "boolean" || value === null) {
        safe[key] = value;
      }
    }

    return safe;
  }
}

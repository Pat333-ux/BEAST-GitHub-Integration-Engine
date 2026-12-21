
import { createHash, randomUUID } from "node:crypto";

export type GovernmentAuditAction =
  | "AGENCY_REGISTERED"
  | "PROGRAM_REGISTERED"
  | "INTEGRATION_CREATED"
  | "INTEGRATION_UPDATED"
  | "AUTHORIZATION_EVIDENCE_REGISTERED"
  | "VERIFICATION_STARTED"
  | "VERIFICATION_COMPLETED"
  | "INTEGRATION_ACTIVATION_REQUESTED"
  | "INTEGRATION_ACTIVATION_REJECTED"
  | "INTEGRATION_SUSPENDED"
  | "INTEGRATION_RETIRED"
  | "UNAUTHORIZED_OPERATION_ATTEMPTED";

export type GovernmentAuditOutcome =
  | "SUCCESS"
  | "FAILURE"
  | "DENIED"
  | "PENDING";

export type GovernmentAuditSeverity =
  | "INFO"
  | "WARNING"
  | "ERROR"
  | "CRITICAL";

export interface GovernmentAuditActor {
  actorId: string;
  actorType:
    | "HUMAN"
    | "SERVICE"
    | "SYSTEM";
  role?: string;
}

export interface GovernmentAuditResource {
  resourceType:
    | "AGENCY"
    | "PROGRAM"
    | "INTEGRATION"
    | "AUTHORIZATION_EVIDENCE";
  resourceId: string;
  agencyId?: string;
}

export interface GovernmentAuditEvent {
  eventId: string;
  schemaVersion: "1.0";
  action: GovernmentAuditAction;
  outcome: GovernmentAuditOutcome;
  severity: GovernmentAuditSeverity;
  actor: GovernmentAuditActor;
  resource: GovernmentAuditResource;
  occurredAt: string;
  correlationId?: string;
  reasonCode?: string;
  metadata: Record<string, string | number | boolean | null>;
  previousHash: string | null;
  eventHash: string;
}

export interface GovernmentAuditWriteResult {
  accepted: boolean;
  auditId: string;
}

export interface GovernmentAuditSink {
  append(
    event: GovernmentAuditEvent,
  ): Promise<GovernmentAuditWriteResult>;
}

export interface GovernmentAuditInput {
  action: GovernmentAuditAction;
  outcome: GovernmentAuditOutcome;
  severity: GovernmentAuditSeverity;
  actor: GovernmentAuditActor;
  resource: GovernmentAuditResource;
  correlationId?: string;
  reasonCode?: string;
  metadata?: Record<string, unknown>;
}

export class GovernmentAuditError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "INVALID_AUDIT_INPUT"
      | "AUDIT_WRITE_FAILED"
      | "AUDIT_INTEGRITY_FAILURE",
  ) {
    super(message);
    this.name = "GovernmentAuditError";
  }
}

/**
 * Only explicitly approved, non-sensitive metadata keys
 * are allowed into government audit records.
 */
const ALLOWED_METADATA_KEYS = new Set([
  "integrationStatus",
  "connectionMethod",
  "environment",
  "capability",
  "evidenceType",
  "verificationMethod",
  "endpointId",
  "programId",
  "agencyLevel",
  "changeCategory",
  "failureCategory",
  "attemptNumber",
  "durationMs",
  "approvalReference",
]);

const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|credential|authorization|cookie|ssn|social.?security|dob|birth|email|phone|address|resident|case.?number|medical|diagnosis|member.?id|wallet)/i;

function sanitizeMetadata(
  metadata: Record<string, unknown> = {},
): Record<string, string | number | boolean | null> {
  const sanitized: Record<
    string,
    string | number | boolean | null
  > = {};

  for (const [key, value] of Object.entries(metadata)) {
    if (
      !ALLOWED_METADATA_KEYS.has(key) ||
      SENSITIVE_KEY_PATTERN.test(key)
    ) {
      continue;
    }

    if (
      value === null ||
      typeof value === "boolean"
    ) {
      sanitized[key] = value;
      continue;
    }

    if (
      typeof value === "number" &&
      Number.isFinite(value)
    ) {
      sanitized[key] = value;
      continue;
    }

    if (
      typeof value === "string" &&
      value.length <= 200
    ) {
      sanitized[key] = value;
    }
  }

  return sanitized;
}

function canonicalize(
  value: unknown,
): string {
  if (
    value === null ||
    typeof value !== "object"
  ) {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(",")}]`;
  }

  const object = value as Record<string, unknown>;

  return `{${Object.keys(object)
    .sort()
    .map(
      (key) =>
        `${JSON.stringify(key)}:${canonicalize(object[key])}`,
    )
    .join(",")}}`;
}

function calculateEventHash(
  event: Omit<GovernmentAuditEvent, "eventHash">,
): string {
  return createHash("sha256")
    .update(canonicalize(event))
    .digest("hex");
}

function validateInput(
  input: GovernmentAuditInput,
): void {
  if (
    !input.actor.actorId.trim() ||
    !input.resource.resourceId.trim()
  ) {
    throw new GovernmentAuditError(
      "Audit actor and resource identifiers are required.",
      "INVALID_AUDIT_INPUT",
    );
  }

  if (
    input.correlationId &&
    input.correlationId.length > 150
  ) {
    throw new GovernmentAuditError(
      "Correlation identifier exceeds the permitted length.",
      "INVALID_AUDIT_INPUT",
    );
  }

  if (
    input.reasonCode &&
    input.reasonCode.length > 150
  ) {
    throw new GovernmentAuditError(
      "Audit reason code exceeds the permitted length.",
      "INVALID_AUDIT_INPUT",
    );
  }
}

/**
 * GovernmentIntegrationAuditService
 *
 * Creates sanitized, hash-linked audit events and submits
 * them to an injected durable audit sink.
 *
 * This service does not itself provide durable storage,
 * database-level immutability, or independent signatures.
 */
export class GovernmentIntegrationAuditService {
  private previousHash: string | null = null;

  constructor(
    private readonly sink: GovernmentAuditSink,
  ) {}

  async record(
    input: GovernmentAuditInput,
  ): Promise<GovernmentAuditWriteResult> {
    validateInput(input);

    const occurredAt = new Date().toISOString();

    const baseEvent: Omit<
      GovernmentAuditEvent,
      "eventHash"
    > = {
      eventId: randomUUID(),
      schemaVersion: "1.0",
      action: input.action,
      outcome: input.outcome,
      severity: input.severity,
      actor: {
        actorId: input.actor.actorId,
        actorType: input.actor.actorType,
        ...(input.actor.role
          ? { role: input.actor.role }
          : {}),
      },
      resource: {
        resourceType: input.resource.resourceType,
        resourceId: input.resource.resourceId,
        ...(input.resource.agencyId
          ? { agencyId: input.resource.agencyId }
          : {}),
      },
      occurredAt,
      ...(input.correlationId
        ? { correlationId: input.correlationId }
        : {}),
      ...(input.reasonCode
        ? { reasonCode: input.reasonCode }
        : {}),
      metadata: sanitizeMetadata(input.metadata),
      previousHash: this.previousHash,
    };

    const event: GovernmentAuditEvent = {
      ...baseEvent,
      eventHash: calculateEventHash(baseEvent),
    };

    let result: GovernmentAuditWriteResult;

    try {
      result = await this.sink.append(event);
    } catch {
      throw new GovernmentAuditError(
        "Government audit event could not be persisted.",
        "AUDIT_WRITE_FAILED",
      );
    }

    if (!result.accepted || !result.auditId) {
      throw new GovernmentAuditError(
        "Audit sink did not confirm event acceptance.",
        "AUDIT_WRITE_FAILED",
      );
    }

    this.previousHash = event.eventHash;

    return result;
  }

  async recordFailure(
    input: Omit<
      GovernmentAuditInput,
      "outcome" | "severity"
    > & {
      severity?: GovernmentAuditSeverity;
    },
  ): Promise<GovernmentAuditWriteResult> {
    return this.record({
      ...input,
      outcome: "FAILURE",
      severity: input.severity ?? "ERROR",
    });
  }

  async recordDeniedOperation(
    input: Omit<
      GovernmentAuditInput,
      "outcome" | "severity"
    >,
  ): Promise<GovernmentAuditWriteResult> {
    return this.record({
      ...input,
      outcome: "DENIED",
      severity: "WARNING",
      action: "UNAUTHORIZED_OPERATION_ATTEMPTED",
    });
  }

  async recordActivationAttempt(
    input: {
      actor: GovernmentAuditActor;
      integrationId: string;
      agencyId: string;
      approved: boolean;
      reasonCode?: string;
      correlationId?: string;
    },
  ): Promise<GovernmentAuditWriteResult> {
    return this.record({
      action: input.approved
        ? "INTEGRATION_ACTIVATION_REQUESTED"
        : "INTEGRATION_ACTIVATION_REJECTED",
      outcome: input.approved
        ? "PENDING"
        : "DENIED",
      severity: input.approved
        ? "INFO"
        : "WARNING",
      actor: input.actor,
      resource: {
        resourceType: "INTEGRATION",
        resourceId: input.integrationId,
        agencyId: input.agencyId,
      },
      reasonCode: input.reasonCode,
      correlationId: input.correlationId,
      metadata: {
        changeCategory: "ACTIVATION_REQUEST",
      },
    });
  }

  async recordVerification(
    input: {
      actor: GovernmentAuditActor;
      integrationId: string;
      agencyId: string;
      successful: boolean;
      verificationMethod: string;
      correlationId?: string;
    },
  ): Promise<GovernmentAuditWriteResult> {
    return this.record({
      action: input.successful
        ? "VERIFICATION_COMPLETED"
        : "VERIFICATION_STARTED",
      outcome: input.successful
        ? "SUCCESS"
        : "FAILURE",
      severity: input.successful
        ? "INFO"
        : "ERROR",
      actor: input.actor,
      resource: {
        resourceType: "INTEGRATION",
        resourceId: input.integrationId,
        agencyId: input.agencyId,
      },
      correlationId: input.correlationId,
      metadata: {
        verificationMethod: input.verificationMethod,
      },
    });
  }
}

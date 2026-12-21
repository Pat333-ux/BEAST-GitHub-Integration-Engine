
import { randomUUID } from "node:crypto";

import {
  auditEventSchema,
  createAuditEventSchema,
  auditSearchFilterSchema,
} from "./audit.schema";

import type {
  AuditEvent,
  CreateAuditEventInput,
  AuditRepository,
  AuditSearchFilter,
  AuditSearchResult,
} from "./audit.types";

export class AuditValidationError extends Error {
  constructor(
    message: string,
    public readonly issues?: unknown,
  ) {
    super(message);
    this.name = "AuditValidationError";
  }
}

export class AuditService {
  constructor(
    private readonly repository: AuditRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /**
   * Validate, construct, and persist an audit event.
   *
   * Actor identity must be supplied by a trusted application
   * layer, never accepted directly from an untrusted request body.
   */
  async record(input: CreateAuditEventInput): Promise<AuditEvent> {
    const inputResult = createAuditEventSchema.safeParse(input);

    if (!inputResult.success) {
      throw new AuditValidationError(
        "Audit event input failed validation.",
        inputResult.error.issues,
      );
    }

    const now = this.clock();

    if (Number.isNaN(now.getTime())) {
      throw new AuditValidationError(
        "Audit service clock returned an invalid date.",
      );
    }

    const occurredAt = inputResult.data.occurredAt
      ? new Date(inputResult.data.occurredAt)
      : now;

    if (Number.isNaN(occurredAt.getTime())) {
      throw new AuditValidationError(
        "Audit event occurrence timestamp is invalid.",
      );
    }

    const eventCandidate = {
      ...inputResult.data,
      auditId: randomUUID(),
      occurredAt: occurredAt.toISOString(),
      recordedAt: now.toISOString(),
    };

    const eventResult = auditEventSchema.safeParse(eventCandidate);

    if (!eventResult.success) {
      throw new AuditValidationError(
        "Constructed audit event failed validation.",
        eventResult.error.issues,
      );
    }

    // Do not swallow persistence failures. Security-sensitive
    // operations must be able to fail closed when audit storage fails.
    await this.repository.append(eventResult.data);

    return eventResult.data as AuditEvent;
  }

  /**
   * Retrieve one audit event by its unique identifier.
   */
  async findById(auditId: string): Promise<AuditEvent | null> {
    const normalizedId = auditId.trim();

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        normalizedId,
      )
    ) {
      throw new AuditValidationError(
        "A valid audit UUID is required.",
      );
    }

    return this.repository.findById(normalizedId);
  }

  /**
   * Search audit records using validated filters.
   *
   * Authorization to view audit records must be enforced
   * by the calling route or application service.
   */
  async search(
    filter: AuditSearchFilter,
  ): Promise<AuditSearchResult> {
    const result = auditSearchFilterSchema.safeParse(filter);

    if (!result.success) {
      throw new AuditValidationError(
        "Audit search filter failed validation.",
        result.error.issues,
      );
    }

    return this.repository.search(
      result.data as AuditSearchFilter,
    );
  }
}

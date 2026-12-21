
import {
  EventDeadLetterRecord,
  EventDeadLetterRepository,
  EventEnvelope
} from "./event.types";

export interface DeadLetterServiceOptions {
  maximumAttempts: number;
  retentionDays: number;
}

export interface DeadLetterCreateRequest {
  event: EventEnvelope;
  attempts: number;
  failureCode: string;
  failureSummary: string;
  failedAt: string;
  workerId: string;
}

export interface DeadLetterAuditSink {
  record(entry: {
    action: "CREATED" | "REPLAY_REQUESTED" | "RESOLVED";
    deadLetterId: string;
    eventId: string;
    actorId: string;
    occurredAt: string;
    reason: string;
  }): Promise<void>;
}

export interface DeadLetterReplayRequest {
  deadLetterId: string;
  requestedBy: string;
  reason: string;
}

export interface DeadLetterReplayPublisher {
  republish(
    event: EventEnvelope
  ): Promise<{ accepted: boolean; eventId: string }>;
}

export class EventDeadLetterService {
  constructor(
    private readonly repository: EventDeadLetterRepository,
    private readonly audit: DeadLetterAuditSink,
    private readonly publisher: DeadLetterReplayPublisher,
    private readonly options: DeadLetterServiceOptions
  ) {
    if (
      !Number.isInteger(options.maximumAttempts) ||
      options.maximumAttempts < 1
    ) {
      throw new Error("maximumAttempts must be positive.");
    }

    if (
      !Number.isInteger(options.retentionDays) ||
      options.retentionDays < 1
    ) {
      throw new Error("retentionDays must be positive.");
    }
  }

  async moveToDeadLetter(
    request: DeadLetterCreateRequest
  ): Promise<EventDeadLetterRecord> {
    if (request.attempts < this.options.maximumAttempts) {
      throw new Error(
        "Event has not reached the maximum permitted attempts."
      );
    }

    if (
      !request.failureCode.trim() ||
      !request.failureSummary.trim() ||
      !request.workerId.trim()
    ) {
      throw new Error(
        "Dead-letter failure information is incomplete."
      );
    }

    const now = new Date().toISOString();

    const record: EventDeadLetterRecord = {
      deadLetterId: crypto.randomUUID(),
      eventId: request.event.eventId,
      eventType: request.event.eventType,
      eventVersion: request.event.eventVersion,
      payload: request.event.payload,
      failureCode: request.failureCode,
      failureSummary: request.failureSummary,
      attempts: request.attempts,
      failedAt: request.failedAt,
      createdAt: now,
      expiresAt: new Date(
        Date.now() +
        this.options.retentionDays * 24 * 60 * 60 * 1000
      ).toISOString(),
      status: "OPEN"
    };

    const saved = await this.repository.create(record);

    await this.audit.record({
      action: "CREATED",
      deadLetterId: saved.deadLetterId,
      eventId: saved.eventId,
      actorId: request.workerId,
      occurredAt: now,
      reason: "Maximum processing attempts reached."
    });

    return saved;
  }

  async requestReplay(
    request: DeadLetterReplayRequest,
    authorized: boolean
  ): Promise<{ accepted: boolean; eventId?: string }> {
    if (!authorized) {
      throw new Error(
        "Actor is not authorized to replay dead-letter events."
      );
    }

    if (!request.requestedBy.trim() || !request.reason.trim()) {
      throw new Error(
        "Replay actor and reason are required."
      );
    }

    const record = await this.repository.findById(
      request.deadLetterId
    );

    if (!record || record.status !== "OPEN") {
      throw new Error(
        "Open dead-letter record was not found."
      );
    }

    if (new Date(record.expiresAt).getTime() <= Date.now()) {
      throw new Error(
        "Expired dead-letter records cannot be replayed."
      );
    }

    await this.audit.record({
      action: "REPLAY_REQUESTED",
      deadLetterId: record.deadLetterId,
      eventId: record.eventId,
      actorId: request.requestedBy,
      occurredAt: new Date().toISOString(),
      reason: request.reason
    });

    const result = await this.publisher.republish({
      eventId: crypto.randomUUID(),
      eventType: record.eventType,
      eventVersion: record.eventVersion,
      category: "SYSTEM",
      priority: "NORMAL",
      occurredAt: new Date().toISOString(),
      receivedAt: new Date().toISOString(),
      source: {
        type: "INTERNAL",
        id: "DEAD_LETTER_REPLAY"
      },
      correlationId: record.eventId,
      causationId: record.eventId,
      idempotencyKey: `dead-letter-replay:${record.deadLetterId}:${crypto.randomUUID()}`,
      classification: "INTERNAL",
      payload: record.payload,
      metadata: {
        replayedFromDeadLetter: record.deadLetterId
      }
    });

    if (!result.accepted) {
      return { accepted: false };
    }

    return {
      accepted: true,
      eventId: result.eventId
    };
  }

  async resolve(
    deadLetterId: string,
    resolvedBy: string,
    reason: string,
    authorized: boolean
  ): Promise<boolean> {
    if (!authorized) {
      throw new Error(
        "Actor is not authorized to resolve dead-letter records."
      );
    }

    if (!resolvedBy.trim() || !reason.trim()) {
      throw new Error(
        "Resolution actor and reason are required."
      );
    }

    const record = await this.repository.findById(deadLetterId);

    if (!record || record.status !== "OPEN") {
      return false;
    }

    await this.repository.updateStatus(
      deadLetterId,
      "RESOLVED"
    );

    await this.audit.record({
      action: "RESOLVED",
      deadLetterId,
      eventId: record.eventId,
      actorId: resolvedBy,
      occurredAt: new Date().toISOString(),
      reason
    });

    return true;
  }
}

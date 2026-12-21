
import {
  EventDeadLetterRecord,
  EventDeadLetterRepository,
  EventEnvelope,
  EventRecord,
  EventRepository
} from "./event.types";

export interface EventSqlResult<T> {
  rows: T[];
  rowCount?: number;
}

export interface EventSqlDatabase {
  query<T>(
    sql: string,
    parameters?: unknown[]
  ): Promise<EventSqlResult<T>>;
}

interface StoredEventRow {
  event_id: string;
  idempotency_key: string;
  event_type: string;
  event_version: string;
  status: string;
  attempts: number;
  envelope: EventEnvelope;
  created_at: string | Date;
  updated_at: string | Date;
}

interface StoredDeadLetterRow {
  dead_letter_id: string;
  event_id: string;
  event_type: string;
  event_version: string;
  payload: unknown;
  failure_code: string;
  failure_summary: string;
  attempts: number;
  failed_at: string | Date;
  created_at: string | Date;
  expires_at: string | Date;
  status: string;
}

function toIso(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new Error("Database returned an invalid timestamp.");
  }

  return date.toISOString();
}

function mapEventRow(row: StoredEventRow): EventRecord {
  return {
    ...row.envelope,
    eventId: row.event_id,
    status: row.status as EventRecord["status"],
    attempts: row.attempts,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}

function mapDeadLetterRow(
  row: StoredDeadLetterRow
): EventDeadLetterRecord {
  return {
    deadLetterId: row.dead_letter_id,
    eventId: row.event_id,
    eventType: row.event_type,
    eventVersion: row.event_version,
    payload: row.payload,
    failureCode: row.failure_code,
    failureSummary: row.failure_summary,
    attempts: row.attempts,
    failedAt: toIso(row.failed_at),
    createdAt: toIso(row.created_at),
    expiresAt: toIso(row.expires_at),
    status: row.status as EventDeadLetterRecord["status"]
  };
}

export class PostgresEventRepository
  implements EventRepository {
  constructor(private readonly database: EventSqlDatabase) {}

  async create(record: EventRecord): Promise<void> {
    const result = await this.database.query<{ event_id: string }>(
      `
        INSERT INTO integration_events (
          event_id,
          idempotency_key,
          event_type,
          event_version,
          status,
          attempts,
          envelope,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING event_id
      `,
      [
        record.eventId,
        record.idempotencyKey,
        record.eventType,
        record.eventVersion,
        record.status,
        record.attempts,
        JSON.stringify(record),
        record.createdAt,
        record.updatedAt
      ]
    );

    if (result.rows.length === 0) {
      throw new Error(
        "An event with this idempotency key already exists."
      );
    }
  }

  async findById(eventId: string): Promise<EventRecord | null> {
    const result = await this.database.query<StoredEventRow>(
      `
        SELECT
          event_id,
          idempotency_key,
          event_type,
          event_version,
          status,
          attempts,
          envelope,
          created_at,
          updated_at
        FROM integration_events
        WHERE event_id = $1
        LIMIT 1
      `,
      [eventId]
    );

    const row = result.rows[0];
    return row ? mapEventRow(row) : null;
  }

  async findByIdempotencyKey(
    idempotencyKey: string
  ): Promise<EventRecord | null> {
    const result = await this.database.query<StoredEventRow>(
      `
        SELECT
          event_id,
          idempotency_key,
          event_type,
          event_version,
          status,
          attempts,
          envelope,
          created_at,
          updated_at
        FROM integration_events
        WHERE idempotency_key = $1
        LIMIT 1
      `,
      [idempotencyKey]
    );

    const row = result.rows[0];
    return row ? mapEventRow(row) : null;
  }

  async updateStatus(
    eventId: string,
    status: EventRecord["status"]
  ): Promise<void> {
    const result = await this.database.query<{ event_id: string }>(
      `
        UPDATE integration_events
        SET
          status = $2,
          updated_at = NOW()
        WHERE event_id = $1
        RETURNING event_id
      `,
      [eventId, status]
    );

    if (result.rows.length === 0) {
      throw new Error("Event record was not found.");
    }
  }
}

export class PostgresEventDeadLetterRepository
  implements EventDeadLetterRepository {
  constructor(private readonly database: EventSqlDatabase) {}

  async create(
    record: EventDeadLetterRecord
  ): Promise<EventDeadLetterRecord> {
    const result =
      await this.database.query<StoredDeadLetterRow>(
        `
          INSERT INTO integration_event_dead_letters (
            dead_letter_id,
            event_id,
            event_type,
            event_version,
            payload,
            failure_code,
            failure_summary,
            attempts,
            failed_at,
            created_at,
            expires_at,
            status
          )
          VALUES (
            $1, $2, $3, $4, $5::jsonb, $6, $7,
            $8, $9, $10, $11, $12
          )
          RETURNING
            dead_letter_id,
            event_id,
            event_type,
            event_version,
            payload,
            failure_code,
            failure_summary,
            attempts,
            failed_at,
            created_at,
            expires_at,
            status
        `,
        [
          record.deadLetterId,
          record.eventId,
          record.eventType,
          record.eventVersion,
          JSON.stringify(record.payload),
          record.failureCode,
          record.failureSummary,
          record.attempts,
          record.failedAt,
          record.createdAt,
          record.expiresAt,
          record.status
        ]
      );

    const saved = result.rows[0];

    if (!saved) {
      throw new Error("Dead-letter record could not be saved.");
    }

    return mapDeadLetterRow(saved);
  }

  async findById(
    deadLetterId: string
  ): Promise<EventDeadLetterRecord | null> {
    const result =
      await this.database.query<StoredDeadLetterRow>(
        `
          SELECT
            dead_letter_id,
            event_id,
            event_type,
            event_version,
            payload,
            failure_code,
            failure_summary,
            attempts,
            failed_at,
            created_at,
            expires_at,
            status
          FROM integration_event_dead_letters
          WHERE dead_letter_id = $1
          LIMIT 1
        `,
        [deadLetterId]
      );

    const row = result.rows[0];
    return row ? mapDeadLetterRow(row) : null;
  }

  async updateStatus(
    deadLetterId: string,
    status: EventDeadLetterRecord["status"]
  ): Promise<void> {
    const result = await this.database.query<{ dead_letter_id: string }>(
      `
        UPDATE integration_event_dead_letters
        SET status = $2
        WHERE dead_letter_id = $1
        RETURNING dead_letter_id
      `,
      [deadLetterId, status]
    );

    if (result.rows.length === 0) {
      throw new Error("Dead-letter record was not found.");
    }
  }
}

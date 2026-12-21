
import type {
  OutboundDeliveryRecord,
  OutboundDeliveryRepository,
  OutboundDeliveryStatus,
} from "./webhook.outbound.service";

export interface SqlQueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface SqlDatabase {
  query<T>(
    sql: string,
    parameters?: unknown[]
  ): Promise<SqlQueryResult<T>>;
}

export type StoredDeliveryRow = {
  id: string;
  event_id: string;
  subscription_id: string;
  integration_id: string;
  status: OutboundDeliveryStatus;
  attempt: number;
  created_at: Date | string;
  updated_at: Date | string;
  next_attempt_at: Date | string | null;
  http_status: number | null;
  response_excerpt: string | null;
  failure_code: string | null;
  transport_accepted: boolean | null;
};

export type DeliveryUpdate = Partial<
  Pick<
    OutboundDeliveryRecord,
    | "status"
    | "attempt"
    | "updatedAt"
    | "nextAttemptAt"
    | "httpStatus"
    | "responseExcerpt"
    | "failureCode"
    | "transportAccepted"
  >
>;

const ALLOWED_UPDATE_COLUMNS: Record<
  keyof DeliveryUpdate,
  string
> = {
  status: "status",
  attempt: "attempt",
  updatedAt: "updated_at",
  nextAttemptAt: "next_attempt_at",
  httpStatus: "http_status",
  responseExcerpt: "response_excerpt",
  failureCode: "failure_code",
  transportAccepted: "transport_accepted",
};

function toIso(value: Date | string | null): string | undefined {
  if (value === null) return undefined;

  const date = value instanceof Date
    ? value
    : new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new Error("INVALID_STORED_DELIVERY_TIMESTAMP");
  }

  return date.toISOString();
}

function mapStoredDelivery(
  row: StoredDeliveryRow
): OutboundDeliveryRecord {
  return {
    id: row.id,
    eventId: row.event_id,
    subscriptionId: row.subscription_id,
    integrationId: row.integration_id,
    status: row.status,
    attempt: row.attempt,
    createdAt: toIso(row.created_at)!,
    updatedAt: toIso(row.updated_at)!,
    nextAttemptAt:
      toIso(row.next_attempt_at),
    httpStatus:
      row.http_status ?? undefined,
    responseExcerpt:
      row.response_excerpt ?? undefined,
    failureCode:
      row.failure_code ?? undefined,
    transportAccepted:
      row.transport_accepted ?? undefined,
  };
}

export class PostgresOutboundDeliveryRepository
  implements OutboundDeliveryRepository {
  constructor(
    private readonly database: SqlDatabase
  ) {}

  async create(
    record: OutboundDeliveryRecord
  ): Promise<void> {
    await this.database.query(
      `
      INSERT INTO webhook_outbound_deliveries (
        id,
        event_id,
        subscription_id,
        integration_id,
        status,
        attempt,
        created_at,
        updated_at,
        next_attempt_at,
        http_status,
        response_excerpt,
        failure_code,
        transport_accepted
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, $11, $12, $13
      )
      ON CONFLICT (event_id, subscription_id)
      DO NOTHING
      `,
      [
        record.id,
        record.eventId,
        record.subscriptionId,
        record.integrationId,
        record.status,
        record.attempt,
        record.createdAt,
        record.updatedAt,
        record.nextAttemptAt ?? null,
        record.httpStatus ?? null,
        record.responseExcerpt ?? null,
        record.failureCode ?? null,
        record.transportAccepted ?? false,
      ]
    );
  }

  async update(
    id: string,
    update: Partial<OutboundDeliveryRecord>
  ): Promise<void> {
    const entries = Object.entries(update).filter(
      ([key, value]) =>
        value !== undefined &&
        key in ALLOWED_UPDATE_COLUMNS
    ) as Array<[keyof DeliveryUpdate, unknown]>;

    if (entries.length === 0) return;

    const assignments = entries.map(
      ([key], index) =>
        `${ALLOWED_UPDATE_COLUMNS[key]} = $${index + 2}`
    );

    const values = entries.map(([, value]) => value);

    const result = await this.database.query(
      `
      UPDATE webhook_outbound_deliveries
      SET ${assignments.join(", ")}
      WHERE id = $1
      `,
      [id, ...values]
    );

    if (result.rowCount !== 1) {
      throw new Error("OUTBOUND_DELIVERY_NOT_FOUND");
    }
  }

  async findByEventAndSubscription(
    eventId: string,
    subscriptionId: string
  ): Promise<OutboundDeliveryRecord | null> {
    const result = await this.database.query<StoredDeliveryRow>(
      `
      SELECT *
      FROM webhook_outbound_deliveries
      WHERE event_id = $1
        AND subscription_id = $2
      LIMIT 1
      `,
      [eventId, subscriptionId]
    );

    const row = result.rows[0];

    return row ? mapStoredDelivery(row) : null;
  }

  async findById(
    id: string
  ): Promise<OutboundDeliveryRecord | null> {
    const result = await this.database.query<StoredDeliveryRow>(
      `
      SELECT *
      FROM webhook_outbound_deliveries
      WHERE id = $1
      LIMIT 1
      `,
      [id]
    );

    const row = result.rows[0];

    return row ? mapStoredDelivery(row) : null;
  }

  async findDueRetries(
    now: Date,
    limit = 100
  ): Promise<OutboundDeliveryRecord[]> {
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 1000
    ) {
      throw new Error("INVALID_RETRY_BATCH_LIMIT");
    }

    const result = await this.database.query<StoredDeliveryRow>(
      `
      SELECT *
      FROM webhook_outbound_deliveries
      WHERE status = 'RETRY_SCHEDULED'
        AND next_attempt_at <= $1
      ORDER BY next_attempt_at ASC
      LIMIT $2
      `,
      [now.toISOString(), limit]
    );

    return result.rows.map(mapStoredDelivery);
  }

  async claimDueRetry(
    id: string,
    expectedAttempt: number,
    now: Date
  ): Promise<boolean> {
    const result = await this.database.query(
      `
      UPDATE webhook_outbound_deliveries
      SET status = 'SENDING',
          attempt = $2,
          updated_at = $3
      WHERE id = $1
        AND status = 'RETRY_SCHEDULED'
        AND next_attempt_at <= $3
      `,
      [
        id,
        expectedAttempt,
        now.toISOString(),
      ]
    );

    return result.rowCount === 1;
  }

  async findByIdForRetry(
    id: string
  ): Promise<OutboundDeliveryRecord | null> {
    return this.findById(id);
  }
}

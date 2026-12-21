
import type {
  AuditEvent,
  AuditRepository,
  AuditSearchFilter,
  AuditSearchResult,
} from "./audit.types";

interface QueryResult<Row> {
  rows: Row[];
  rowCount: number | null;
}

export interface AuditDatabase {
  query<Row = Record<string, unknown>>(
    sql: string,
    values?: unknown[],
  ): Promise<QueryResult<Row>>;
}

interface AuditDatabaseRow {
  audit_id: string;
  schema_version: number;
  category: AuditEvent["category"];
  action: string;
  outcome: AuditEvent["outcome"];
  severity: AuditEvent["severity"];
  actor: AuditEvent["actor"];
  resource: AuditEvent["resource"] | null;
  request_context: AuditEvent["requestContext"] | null;
  data_classification: AuditEvent["dataClassification"] | null;
  reason_codes: string[];
  metadata: AuditEvent["metadata"];
  occurred_at: Date | string;
  recorded_at: Date | string;
}

interface AuditCursor {
  occurredAt: string;
  auditId: string;
}

export class PostgresAuditRepository implements AuditRepository {
  constructor(private readonly database: AuditDatabase) {}

  async append(event: AuditEvent): Promise<void> {
    const sql = `
      INSERT INTO integration_audit_events (
        audit_id,
        schema_version,
        category,
        action,
        outcome,
        severity,
        actor,
        resource,
        request_context,
        data_classification,
        reason_codes,
        metadata,
        occurred_at,
        recorded_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6,
        $7::jsonb, $8::jsonb, $9::jsonb,
        $10::jsonb, $11::jsonb, $12::jsonb,
        $13, $14
      )
    `;

    await this.database.query(sql, [
      event.auditId,
      event.schemaVersion,
      event.category,
      event.action,
      event.outcome,
      event.severity,
      JSON.stringify(event.actor),
      event.resource ? JSON.stringify(event.resource) : null,
      event.requestContext
        ? JSON.stringify(event.requestContext)
        : null,
      event.dataClassification
        ? JSON.stringify(event.dataClassification)
        : null,
      JSON.stringify(event.reasonCodes),
      JSON.stringify(event.metadata),
      event.occurredAt,
      event.recordedAt,
    ]);
  }

  async findById(auditId: string): Promise<AuditEvent | null> {
    const result = await this.database.query<AuditDatabaseRow>(
      `
        SELECT *
        FROM integration_audit_events
        WHERE audit_id = $1
        LIMIT 1
      `,
      [auditId],
    );

    return result.rows[0]
      ? this.mapRow(result.rows[0])
      : null;
  }

  async search(
    filter: AuditSearchFilter,
  ): Promise<AuditSearchResult> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    const addCondition = (
      expression: string,
      value: unknown,
    ): void => {
      values.push(value);
      conditions.push(
        expression.replace("?", `$${values.length}`),
      );
    };

    if (filter.auditId) {
      addCondition("audit_id = ?", filter.auditId);
    }

    if (filter.categories?.length) {
      addCondition("category = ANY(?)", filter.categories);
    }

    if (filter.outcomes?.length) {
      addCondition("outcome = ANY(?)", filter.outcomes);
    }

    if (filter.severities?.length) {
      addCondition("severity = ANY(?)", filter.severities);
    }

    if (filter.actorId) {
      addCondition("actor->>'actorId' = ?", filter.actorId);
    }

    if (filter.actorTypes?.length) {
      addCondition(
        "actor->>'actorType' = ANY(?)",
        filter.actorTypes,
      );
    }

    if (filter.resourceType) {
      addCondition(
        "resource->>'resourceType' = ?",
        filter.resourceType,
      );
    }

    if (filter.resourceId) {
      addCondition(
        "resource->>'resourceId' = ?",
        filter.resourceId,
      );
    }

    if (filter.correlationId) {
      addCondition(
        "request_context->>'correlationId' = ?",
        filter.correlationId,
      );
    }

    if (filter.from) {
      addCondition("occurred_at >= ?", filter.from);
    }

    if (filter.to) {
      addCondition("occurred_at <= ?", filter.to);
    }

    if (filter.cursor) {
      const cursor = this.decodeCursor(filter.cursor);
      values.push(cursor.occurredAt, cursor.occurredAt, cursor.auditId);

      const timestampPosition = values.length - 2;
      const idPosition = values.length;

      conditions.push(
        `(occurred_at, audit_id) < ($${timestampPosition}, $${idPosition})`,
      );
    }

    const requestedLimit = filter.limit ?? 50;
    const limit = Math.min(Math.max(requestedLimit, 1), 200);

    values.push(limit + 1);

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    const result = await this.database.query<AuditDatabaseRow>(
      `
        SELECT *
        FROM integration_audit_events
        ${whereClause}
        ORDER BY occurred_at DESC, audit_id DESC
        LIMIT $${values.length}
      `,
      values,
    );

    const hasMore = result.rows.length > limit;
    const selectedRows = result.rows.slice(0, limit);
    const events = selectedRows.map((row) => this.mapRow(row));

    const lastEvent = events[events.length - 1];

    return {
      events,
      hasMore,
      nextCursor:
        hasMore && lastEvent
          ? this.encodeCursor({
              occurredAt: lastEvent.occurredAt.toISOString(),
              auditId: lastEvent.auditId,
            })
          : undefined,
    };
  }

  private mapRow(row: AuditDatabaseRow): AuditEvent {
    return {
      auditId: row.audit_id,
      schemaVersion: 1,
      category: row.category,
      action: row.action,
      outcome: row.outcome,
      severity: row.severity,
      actor: row.actor,
      resource: row.resource ?? undefined,
      requestContext: row.request_context ?? undefined,
      dataClassification: row.data_classification ?? undefined,
      reasonCodes: row.reason_codes ?? [],
      metadata: row.metadata ?? {},
      occurredAt: new Date(row.occurred_at),
      recordedAt: new Date(row.recorded_at),
    };
  }

  private encodeCursor(cursor: AuditCursor): string {
    return Buffer.from(JSON.stringify(cursor)).toString("base64url");
  }

  private decodeCursor(value: string): AuditCursor {
    try {
      const decoded = JSON.parse(
        Buffer.from(value, "base64url").toString("utf8"),
      ) as Partial<AuditCursor>;

      if (
        typeof decoded.occurredAt !== "string" ||
        Number.isNaN(Date.parse(decoded.occurredAt)) ||
        typeof decoded.auditId !== "string" ||
        !decoded.auditId.trim()
      ) {
        throw new Error("Invalid cursor fields.");
      }

      return {
        occurredAt: decoded.occurredAt,
        auditId: decoded.auditId,
      };
    } catch {
      throw new Error("INVALID_AUDIT_CURSOR");
    }
  }
}

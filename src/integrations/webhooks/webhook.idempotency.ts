
/**
 * BEAST GitHub Integration Engine
 * File: src/integrations/webhooks/webhook.idempotency.ts
 *
 * Provider-scoped webhook idempotency protection.
 *
 * Guarantees:
 * - Repeated deliveries with the same key and payload are duplicates.
 * - Reuse of a key with a different payload is a conflict.
 * - Concurrent requests are protected by an atomic repository operation.
 * - Expired records can be replaced.
 *
 * Production requirement:
 * The repository implementation must use a durable database with
 * a unique constraint and transactional insert/update behavior.
 */

import {
  createHash,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

import type {
  WebhookIdempotencyRecord,
} from "./webhook.types";

export type IdempotencyDecision =
  | "NEW"
  | "DUPLICATE"
  | "CONFLICT";

export interface IdempotencyCheckInput {
  readonly providerId: string;
  readonly idempotencyKey: string;
  readonly rawBody: Uint8Array;
  readonly receiptId?: string;
  readonly now?: Date;
}

export interface IdempotencyCheckResult {
  readonly decision: IdempotencyDecision;
  readonly record: WebhookIdempotencyRecord;
  readonly duplicate: boolean;
  readonly conflict: boolean;
}

export interface IdempotencyRepository {
  /**
   * Atomically creates a record if no unexpired record exists.
   *
   * If a record already exists, the repository must return the
   * existing record without overwriting its payload hash.
   */
  createIfAbsent(
    record: WebhookIdempotencyRecord
  ): Promise<{
    created: boolean;
    record: WebhookIdempotencyRecord;
  }>;

  find(
    providerId: string,
    idempotencyKey: string
  ): Promise<WebhookIdempotencyRecord | undefined>;

  update(
    providerId: string,
    idempotencyKey: string,
    update: Partial<
      Pick<
        WebhookIdempotencyRecord,
        "lastSeenAt" | "duplicateCount"
      >
    >
  ): Promise<WebhookIdempotencyRecord>;

  /**
   * Atomically replaces an expired record only when its current
   * expiry matches the expected expiry.
   */
  replaceExpired(
    providerId: string,
    idempotencyKey: string,
    expectedExpiresAt: string,
    replacement: WebhookIdempotencyRecord
  ): Promise<boolean>;
}

export interface IdempotencyServiceOptions {
  readonly retentionSeconds?: number;
  readonly maximumRetentionSeconds?: number;
}

const DEFAULT_RETENTION_SECONDS = 86_400;
const DEFAULT_MAXIMUM_RETENTION_SECONDS = 604_800;

function createPayloadHash(rawBody: Uint8Array): string {
  return createHash("sha256")
    .update(rawBody)
    .digest("hex");
}

function hashesMatch(
  first: string,
  second: string
): boolean {
  if (
    !/^[a-fA-F0-9]{64}$/.test(first) ||
    !/^[a-fA-F0-9]{64}$/.test(second)
  ) {
    return false;
  }

  const firstBuffer = Buffer.from(first, "hex");
  const secondBuffer = Buffer.from(second, "hex");

  return timingSafeEqual(firstBuffer, secondBuffer);
}

function createRecord(
  input: IdempotencyCheckInput,
  payloadHash: string,
  retentionSeconds: number
): WebhookIdempotencyRecord {
  const now = input.now ?? new Date();

  const expiresAt = new Date(
    now.getTime() + retentionSeconds * 1000
  );

  return {
    idempotencyKey: input.idempotencyKey,
    providerId: input.providerId,
    payloadHash,
    firstSeenAt: now.toISOString(),
    lastSeenAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    receiptId: input.receiptId ?? randomUUID(),
    duplicateCount: 0,
  };
}

function isExpired(
  record: WebhookIdempotencyRecord,
  now: Date
): boolean {
  return Date.parse(record.expiresAt) <= now.getTime();
}

function validateInput(input: IdempotencyCheckInput): void {
  if (!input.providerId.trim()) {
    throw new Error("Provider ID is required.");
  }

  if (!input.idempotencyKey.trim()) {
    throw new Error("Idempotency key is required.");
  }

  if (input.idempotencyKey.length > 200) {
    throw new Error("Idempotency key is too long.");
  }

  if (input.rawBody.byteLength === 0) {
    throw new Error("Webhook payload cannot be empty.");
  }
}

export class WebhookIdempotencyService {
  private readonly retentionSeconds: number;

  constructor(
    private readonly repository: IdempotencyRepository,
    options: IdempotencyServiceOptions = {}
  ) {
    const retention =
      options.retentionSeconds ??
      DEFAULT_RETENTION_SECONDS;

    const maximumRetention =
      options.maximumRetentionSeconds ??
      DEFAULT_MAXIMUM_RETENTION_SECONDS;

    if (
      !Number.isInteger(retention) ||
      !Number.isInteger(maximumRetention) ||
      retention < 1 ||
      maximumRetention < 1 ||
      retention > maximumRetention ||
      maximumRetention > 2_592_000
    ) {
      throw new Error(
        "Invalid idempotency retention configuration."
      );
    }

    this.retentionSeconds = retention;
  }

  async check(
    input: IdempotencyCheckInput
  ): Promise<IdempotencyCheckResult> {
    validateInput(input);

    const now = input.now ?? new Date();
    const payloadHash = createPayloadHash(input.rawBody);

    const candidate = createRecord(
      input,
      payloadHash,
      this.retentionSeconds
    );

    const result = await this.repository.createIfAbsent(
      candidate
    );

    if (result.created) {
      return {
        decision: "NEW",
        record: result.record,
        duplicate: false,
        conflict: false,
      };
    }

    const existing = result.record;

    if (isExpired(existing, now)) {
      const replaced = await this.repository.replaceExpired(
        input.providerId,
        input.idempotencyKey,
        existing.expiresAt,
        candidate
      );

      if (replaced) {
        return {
          decision: "NEW",
          record: candidate,
          duplicate: false,
          conflict: false,
        };
      }

      // A concurrent request may have replaced the record.
      // Read the current version before deciding.
      const current = await this.repository.find(
        input.providerId,
        input.idempotencyKey
      );

      if (!current) {
        throw new Error(
          "Idempotency record disappeared during replacement."
        );
      }

      return this.evaluateExisting(
        input,
        current,
        payloadHash,
        now
      );
    }

    return this.evaluateExisting(
      input,
      existing,
      payloadHash,
      now
    );
  }

  private async evaluateExisting(
    input: IdempotencyCheckInput,
    existing: WebhookIdempotencyRecord,
    payloadHash: string,
    now: Date
  ): Promise<IdempotencyCheckResult> {
    if (
      !hashesMatch(existing.payloadHash, payloadHash)
    ) {
      return {
        decision: "CONFLICT",
        record: existing,
        duplicate: false,
        conflict: true,
      };
    }

    const updated = await this.repository.update(
      input.providerId,
      input.idempotencyKey,
      {
        lastSeenAt: now.toISOString(),
        duplicateCount: existing.duplicateCount + 1,
      }
    );

    return {
      decision: "DUPLICATE",
      record: updated,
      duplicate: true,
      conflict: false,
    };
  }
}

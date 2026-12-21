
/**
 * BEAST GitHub Integration Engine
 * File: src/integrations/webhooks/webhook.replay-protection.ts
 *
 * Replay protection for authenticated inbound webhooks.
 *
 * This service complements signature verification and idempotency.
 * It does not replace either control.
 *
 * Production requirements:
 * - Use a durable, shared repository across application instances.
 * - Enforce atomic event-key reservation.
 * - Synchronize application clocks.
 * - Only reserve events after successful signature verification.
 */

import { createHash } from "node:crypto";

export type ReplayDecision =
  | "ACCEPT"
  | "DUPLICATE"
  | "STALE"
  | "FUTURE_TIMESTAMP"
  | "INVALID_TIMESTAMP"
  | "CONFLICT";

export interface ReplayCheckInput {
  readonly providerId: string;
  readonly eventId: string;
  readonly timestamp: string;
  readonly payloadHash: string;
  readonly now?: Date;
}

export interface ReplayRecord {
  readonly providerId: string;
  readonly eventId: string;
  readonly payloadHash: string;
  readonly eventTimestamp: string;
  readonly firstSeenAt: string;
  readonly expiresAt: string;
}

export interface ReplayCheckResult {
  readonly decision: ReplayDecision;
  readonly accepted: boolean;
  readonly duplicate: boolean;
  readonly record?: ReplayRecord;
  readonly reason?: string;
}

export interface ReplayProtectionRepository {
  /**
   * Atomically reserve a provider/event pair.
   *
   * If already reserved, return the existing record.
   * Never overwrite the existing payload hash during reservation.
   */
  reserveIfAbsent(
    record: ReplayRecord
  ): Promise<{
    reserved: boolean;
    record: ReplayRecord;
  }>;

  find(
    providerId: string,
    eventId: string
  ): Promise<ReplayRecord | undefined>;

  /**
   * Atomically removes an expired record and reserves its replacement.
   * Must compare the expected expiry to avoid concurrent replacement.
   */
  replaceExpired(
    providerId: string,
    eventId: string,
    expectedExpiresAt: string,
    replacement: ReplayRecord
  ): Promise<boolean>;
}

export interface ReplayProtectionOptions {
  readonly maximumAgeSeconds?: number;
  readonly maximumFutureSkewSeconds?: number;
  readonly retentionSeconds?: number;
}

const DEFAULT_MAXIMUM_AGE_SECONDS = 300;
const DEFAULT_MAXIMUM_FUTURE_SKEW_SECONDS = 60;
const DEFAULT_RETENTION_SECONDS = 86_400;

const MAXIMUM_ALLOWED_WINDOW_SECONDS = 3600;
const MAXIMUM_ALLOWED_RETENTION_SECONDS = 2_592_000;

function parseEventTimestamp(
  value: string
): Date | undefined {
  if (!/^\d{10,13}$/.test(value)) {
    return undefined;
  }

  const numeric = Number(value);

  if (!Number.isSafeInteger(numeric)) {
    return undefined;
  }

  const milliseconds =
    value.length === 10
      ? numeric * 1000
      : numeric;

  const parsed = new Date(milliseconds);

  return Number.isNaN(parsed.getTime())
    ? undefined
    : parsed;
}

function normalizePayloadHash(value: string): string {
  return value.toLowerCase();
}

function validatePayloadHash(value: string): boolean {
  return /^[a-fA-F0-9]{64}$/.test(value);
}

function createReplayRecord(
  input: ReplayCheckInput,
  eventTimestamp: Date,
  retentionSeconds: number,
  now: Date
): ReplayRecord {
  const expiresAt = new Date(
    now.getTime() + retentionSeconds * 1000
  );

  return {
    providerId: input.providerId,
    eventId: input.eventId,
    payloadHash: normalizePayloadHash(input.payloadHash),
    eventTimestamp: eventTimestamp.toISOString(),
    firstSeenAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };
}

function validateIdentifier(
  value: string,
  field: string
): void {
  if (
    !value.trim() ||
    value.length > 200 ||
    /[\r\n]/.test(value)
  ) {
    throw new Error(`Invalid ${field}.`);
  }
}

export class WebhookReplayProtectionService {
  private readonly maximumAgeSeconds: number;
  private readonly maximumFutureSkewSeconds: number;
  private readonly retentionSeconds: number;

  constructor(
    private readonly repository: ReplayProtectionRepository,
    options: ReplayProtectionOptions = {}
  ) {
    this.maximumAgeSeconds =
      options.maximumAgeSeconds ??
      DEFAULT_MAXIMUM_AGE_SECONDS;

    this.maximumFutureSkewSeconds =
      options.maximumFutureSkewSeconds ??
      DEFAULT_MAXIMUM_FUTURE_SKEW_SECONDS;

    this.retentionSeconds =
      options.retentionSeconds ??
      DEFAULT_RETENTION_SECONDS;

    if (
      !Number.isInteger(this.maximumAgeSeconds) ||
      this.maximumAgeSeconds < 1 ||
      this.maximumAgeSeconds >
        MAXIMUM_ALLOWED_WINDOW_SECONDS
    ) {
      throw new Error(
        "Maximum event age must be between 1 and 3600 seconds."
      );
    }

    if (
      !Number.isInteger(this.maximumFutureSkewSeconds) ||
      this.maximumFutureSkewSeconds < 0 ||
      this.maximumFutureSkewSeconds >
        MAXIMUM_ALLOWED_WINDOW_SECONDS
    ) {
      throw new Error(
        "Future timestamp tolerance must be between 0 and 3600 seconds."
      );
    }

    if (
      !Number.isInteger(this.retentionSeconds) ||
      this.retentionSeconds < 1 ||
      this.retentionSeconds >
        MAXIMUM_ALLOWED_RETENTION_SECONDS
    ) {
      throw new Error(
        "Replay retention must be between 1 and 2592000 seconds."
      );
    }
  }

  async check(
    input: ReplayCheckInput
  ): Promise<ReplayCheckResult> {
    validateIdentifier(input.providerId, "provider ID");
    validateIdentifier(input.eventId, "event ID");

    if (!validatePayloadHash(input.payloadHash)) {
      return {
        decision: "CONFLICT",
        accepted: false,
        duplicate: false,
        reason: "Invalid payload hash format.",
      };
    }

    const now = input.now ?? new Date();

    const eventTimestamp = parseEventTimestamp(
      input.timestamp
    );

    if (!eventTimestamp) {
      return {
        decision: "INVALID_TIMESTAMP",
        accepted: false,
        duplicate: false,
        reason: "Event timestamp is invalid.",
      };
    }

    const ageMilliseconds =
      now.getTime() - eventTimestamp.getTime();

    if (
      ageMilliseconds >
      this.maximumAgeSeconds * 1000
    ) {
      return {
        decision: "STALE",
        accepted: false,
        duplicate: false,
        reason: "Event timestamp is outside the permitted age window.",
      };
    }

    if (
      ageMilliseconds <
      -this.maximumFutureSkewSeconds * 1000
    ) {
      return {
        decision: "FUTURE_TIMESTAMP",
        accepted: false,
        duplicate: false,
        reason: "Event timestamp is too far in the future.",
      };
    }

    const candidate = createReplayRecord(
      input,
      eventTimestamp,
      this.retentionSeconds,
      now
    );

    const reservation =
      await this.repository.reserveIfAbsent(candidate);

    if (reservation.reserved) {
      return {
        decision: "ACCEPT",
        accepted: true,
        duplicate: false,
        record: reservation.record,
      };
    }

    const existing = reservation.record;

    if (
      Date.parse(existing.expiresAt) <= now.getTime()
    ) {
      const replaced = await this.repository.replaceExpired(
        input.providerId,
        input.eventId,
        existing.expiresAt,
        candidate
      );

      if (replaced) {
        return {
          decision: "ACCEPT",
          accepted: true,
          duplicate: false,
          record: candidate,
        };
      }

      const current = await this.repository.find(
        input.providerId,
        input.eventId
      );

      if (!current) {
        return {
          decision: "CONFLICT",
          accepted: false,
          duplicate: false,
          reason:
            "Replay record changed during concurrent replacement.",
        };
      }

      return this.compareExisting(
        current,
        input.payloadHash
      );
    }

    return this.compareExisting(
      existing,
      input.payloadHash
    );
  }

  private compareExisting(
    existing: ReplayRecord,
    incomingPayloadHash: string
  ): ReplayCheckResult {
    const existingHash = normalizePayloadHash(
      existing.payloadHash
    );

    const incomingHash = normalizePayloadHash(
      incomingPayloadHash
    );

    const hashesEqual =
      existingHash === incomingHash;

    if (hashesEqual) {
      return {
        decision: "DUPLICATE",
        accepted: false,
        duplicate: true,
        record: existing,
        reason:
          "This provider event has already been reserved.",
      };
    }

    return {
      decision: "CONFLICT",
      accepted: false,
      duplicate: false,
      record: existing,
      reason:
        "The provider reused an event ID with a different payload.",
    };
  }
}

/**
 * Produces a stable event fingerprint for diagnostics or
 * correlation. It must not be used as a replacement for
 * authenticated provider event IDs or signature verification.
 */
export function createWebhookReplayFingerprint(
  providerId: string,
  eventId: string,
  payloadHash: string
): string {
  validateIdentifier(providerId, "provider ID");
  validateIdentifier(eventId, "event ID");

  if (!validatePayloadHash(payloadHash)) {
    throw new Error("Invalid payload hash.");
  }

  return createHash("sha256")
    .update(providerId)
    .update("\0")
    .update(eventId)
    .update("\0")
    .update(normalizePayloadHash(payloadHash))
    .digest("hex");
}

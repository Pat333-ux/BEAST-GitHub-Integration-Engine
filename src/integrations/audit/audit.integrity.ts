
import { createHash, randomUUID } from "node:crypto";

import type { AuditEvent } from "./audit.types";

export interface AuditIntegrityRecord {
  auditId: string;
  sequence: number;
  previousHash: string;
  eventHash: string;
  recordedAt: string;
}

export interface AuditIntegrityCheckpoint {
  checkpointId: string;
  sequence: number;
  lastAuditId: string;
  chainHash: string;
  createdAt: string;
  algorithm: "SHA-256";
}

export interface AuditIntegrityStore {
  appendIntegrityRecord(
    record: AuditIntegrityRecord,
  ): Promise<void>;

  findIntegrityRecord(
    auditId: string,
  ): Promise<AuditIntegrityRecord | null>;

  getIntegrityRecords(
    afterSequence: number,
    limit: number,
  ): Promise<AuditIntegrityRecord[]>;

  getLatestIntegrityRecord(): Promise<AuditIntegrityRecord | null>;

  saveCheckpoint(
    checkpoint: AuditIntegrityCheckpoint,
  ): Promise<void>;

  getLatestCheckpoint(): Promise<AuditIntegrityCheckpoint | null>;
}

export interface AuditIntegrityVerificationResult {
  valid: boolean;
  checkedRecords: number;
  firstSequence: number | null;
  lastSequence: number | null;
  lastVerifiedHash: string | null;
  failure:
    | null
    | "MISSING_RECORD"
    | "SEQUENCE_GAP"
    | "PREVIOUS_HASH_MISMATCH"
    | "EVENT_HASH_MISMATCH"
    | "CHECKPOINT_MISMATCH";
  failureAuditId?: string;
  verifiedAt: string;
}

export interface AuditIntegrityOptions {
  batchSize?: number;
  maximumFutureClockSkewMs?: number;
}

const GENESIS_HASH = "0".repeat(64);
const HASH_PATTERN = /^[a-f0-9]{64}$/i;

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }

  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(",")}]`;
  }

  const object = value as Record<string, unknown>;

  const entries = Object.keys(object)
    .sort()
    .filter((key) => object[key] !== undefined)
    .map(
      (key) =>
        `${JSON.stringify(key)}:${canonicalize(object[key])}`,
    );

  return `{${entries.join(",")}}`;
}

function sha256(value: string): string {
  return createHash("sha256")
    .update(value, "utf8")
    .digest("hex");
}

export class AuditIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuditIntegrityError";
  }
}

export class AuditIntegrityService {
  private readonly batchSize: number;

  constructor(
    private readonly store: AuditIntegrityStore,
    options: AuditIntegrityOptions = {},
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.batchSize = options.batchSize ?? 500;

    if (
      !Number.isInteger(this.batchSize) ||
      this.batchSize < 1 ||
      this.batchSize > 5000
    ) {
      throw new AuditIntegrityError(
        "Integrity batch size must be between 1 and 5000.",
      );
    }
  }

  /**
   * Calculate a stable SHA-256 digest of an audit event.
   */
  calculateEventHash(event: AuditEvent): string {
    return sha256(canonicalize(event));
  }

  /**
   * Append an event to the integrity chain.
   *
   * The caller must ensure that audit persistence and integrity
   * persistence are coordinated transactionally in production.
   */
  async append(event: AuditEvent): Promise<AuditIntegrityRecord> {
    const existing = await this.store.findIntegrityRecord(
      event.auditId,
    );

    if (existing) {
      throw new AuditIntegrityError(
        "An integrity record already exists for this audit event.",
      );
    }

    const latest = await this.store.getLatestIntegrityRecord();

    const sequence = latest ? latest.sequence + 1 : 1;
    const previousHash = latest?.eventHash ?? GENESIS_HASH;

    const eventHash = this.calculateEventHash(event);

    const record: AuditIntegrityRecord = {
      auditId: event.auditId,
      sequence,
      previousHash,
      eventHash,
      recordedAt: this.clock().toISOString(),
    };

    await this.store.appendIntegrityRecord(record);

    return record;
  }

  /**
   * Create a checkpoint representing the current chain head.
   */
  async createCheckpoint(): Promise<AuditIntegrityCheckpoint> {
    const latest = await this.store.getLatestIntegrityRecord();

    if (!latest) {
      throw new AuditIntegrityError(
        "Cannot checkpoint an empty audit integrity chain.",
      );
    }

    const checkpoint: AuditIntegrityCheckpoint = {
      checkpointId: randomUUID(),
      sequence: latest.sequence,
      lastAuditId: latest.auditId,
      chainHash: latest.eventHash,
      createdAt: this.clock().toISOString(),
      algorithm: "SHA-256",
    };

    await this.store.saveCheckpoint(checkpoint);

    return checkpoint;
  }

  /**
   * Verify sequence continuity and hash linkage.
   *
   * Event hashes are compared with the corresponding stored
   * audit events. A checkpoint is checked when one exists.
   */
  async verify(
    loadEvent: (auditId: string) => Promise<AuditEvent | null>,
    afterSequence = 0,
  ): Promise<AuditIntegrityVerificationResult> {
    if (
      !Number.isInteger(afterSequence) ||
      afterSequence < 0
    ) {
      throw new AuditIntegrityError(
        "Verification starting sequence must be a non-negative integer.",
      );
    }

    let expectedSequence = afterSequence + 1;
    let previousHash = GENESIS_HASH;
    let checkedRecords = 0;
    let firstSequence: number | null = null;
    let lastSequence: number | null = null;
    let lastVerifiedHash: string | null = null;

    if (afterSequence > 0) {
      const priorRecords = await this.store.getIntegrityRecords(
        afterSequence - 1,
        1,
      );

      const prior = priorRecords.find(
        (record) => record.sequence === afterSequence,
      );

      if (!prior) {
        return this.failure(
          checkedRecords,
          firstSequence,
          lastSequence,
          lastVerifiedHash,
          "MISSING_RECORD",
        );
      }

      previousHash = prior.eventHash;
      lastSequence = prior.sequence;
      lastVerifiedHash = prior.eventHash;
    }

    while (true) {
      const records = await this.store.getIntegrityRecords(
        expectedSequence - 1,
        this.batchSize,
      );

      if (records.length === 0) {
        break;
      }

      for (const record of records) {
        if (record.sequence !== expectedSequence) {
          return this.failure(
            checkedRecords,
            firstSequence,
            lastSequence,
            lastVerifiedHash,
            "SEQUENCE_GAP",
            record.auditId,
          );
        }

        if (
          !HASH_PATTERN.test(record.eventHash) ||
          !HASH_PATTERN.test(record.previousHash)
        ) {
          return this.failure(
            checkedRecords,
            firstSequence,
            lastSequence,
            lastVerifiedHash,
            "EVENT_HASH_MISMATCH",
            record.auditId,
          );
        }

        if (record.previousHash !== previousHash) {
          return this.failure(
            checkedRecords,
            firstSequence,
            lastSequence,
            lastVerifiedHash,
            "PREVIOUS_HASH_MISMATCH",
            record.auditId,
          );
        }

        const event = await loadEvent(record.auditId);

        if (!event) {
          return this.failure(
            checkedRecords,
            firstSequence,
            lastSequence,
            lastVerifiedHash,
            "MISSING_RECORD",
            record.auditId,
          );
        }

        if (this.calculateEventHash(event) !== record.eventHash) {
          return this.failure(
            checkedRecords,
            firstSequence,
            lastSequence,
            lastVerifiedHash,
            "EVENT_HASH_MISMATCH",
            record.auditId,
          );
        }

        firstSequence ??= record.sequence;
        lastSequence = record.sequence;
        lastVerifiedHash = record.eventHash;
        previousHash = record.eventHash;

        checkedRecords += 1;
        expectedSequence += 1;
      }

      if (records.length < this.batchSize) {
        break;
      }
    }

    const checkpoint = await this.store.getLatestCheckpoint();

    if (
      checkpoint &&
      lastSequence !== null &&
      checkpoint.sequence <= lastSequence
    ) {
      const checkpointRecord =
        await this.store.getIntegrityRecords(
          checkpoint.sequence - 1,
          1,
        );

      const matched = checkpointRecord.find(
        (record) =>
          record.sequence === checkpoint.sequence &&
          record.auditId === checkpoint.lastAuditId &&
          record.eventHash === checkpoint.chainHash,
      );

      if (!matched) {
        return this.failure(
          checkedRecords,
          firstSequence,
          lastSequence,
          lastVerifiedHash,
          "CHECKPOINT_MISMATCH",
        );
      }
    }

    return {
      valid: true,
      checkedRecords,
      firstSequence,
      lastSequence,
      lastVerifiedHash,
      failure: null,
      verifiedAt: this.clock().toISOString(),
    };
  }

  private failure(
    checkedRecords: number,
    firstSequence: number | null,
    lastSequence: number | null,
    lastVerifiedHash: string | null,
    failure: AuditIntegrityVerificationResult["failure"],
    failureAuditId?: string,
  ): AuditIntegrityVerificationResult {
    return {
      valid: false,
      checkedRecords,
      firstSequence,
      lastSequence,
      lastVerifiedHash,
      failure,
      failureAuditId,
      verifiedAt: this.clock().toISOString(),
    };
  }
}

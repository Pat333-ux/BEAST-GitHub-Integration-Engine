
import type {
  IntegrationCategory,
  IntegrationRecord,
} from "./integration.types";
import type { IntegrationStatus } from "./integration-status";

/**
 * Integration Registry Repository
 *
 * The repository isolates registry operations from storage technology.
 *
 * InMemoryIntegrationRepository is intended for development and testing.
 * It is not durable storage and must not be treated as production persistence.
 *
 * A production deployment should provide a database-backed implementation
 * with transactions, uniqueness constraints, access controls, and backups.
 */

export interface IntegrationRepositorySearch {
  category?: IntegrationCategory;
  status?: IntegrationStatus;
  enabled?: boolean;
  owner?: string;
  discoveryOnly?: boolean;
  text?: string;
  limit?: number;
  offset?: number;
}

export interface IntegrationRepository {
  create(record: IntegrationRecord): Promise<IntegrationRecord>;

  createMany(
    records: readonly IntegrationRecord[],
  ): Promise<IntegrationRecord[]>;

  findById(id: string): Promise<IntegrationRecord | null>;

  findByCode(code: string): Promise<IntegrationRecord | null>;

  update(
    id: string,
    changes: Partial<IntegrationRecord>,
  ): Promise<IntegrationRecord | null>;

  list(
    search?: IntegrationRepositorySearch,
  ): Promise<IntegrationRecord[]>;

  count(search?: IntegrationRepositorySearch): Promise<number>;

  existsById(id: string): Promise<boolean>;

  existsByCode(code: string): Promise<boolean>;
}

export class DuplicateIntegrationError extends Error {
  constructor(
    public readonly field: "id" | "code",
    public readonly value: string,
  ) {
    super(`An integration with this ${field} already exists: ${value}`);
    this.name = "DuplicateIntegrationError";
  }
}

export class InvalidIntegrationRepositoryInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidIntegrationRepositoryInputError";
  }
}

function cloneRecord(record: IntegrationRecord): IntegrationRecord {
  return structuredClone(record);
}

function normalizeSearchText(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function validateIdentifier(value: string, field: string): void {
  if (!value || !value.trim()) {
    throw new InvalidIntegrationRepositoryInputError(
      `${field} must be a non-empty string.`,
    );
  }
}

function validatePagination(
  limit?: number,
  offset?: number,
): void {
  if (
    limit !== undefined &&
    (!Number.isInteger(limit) || limit < 1 || limit > 500)
  ) {
    throw new InvalidIntegrationRepositoryInputError(
      "Search limit must be an integer between 1 and 500.",
    );
  }

  if (
    offset !== undefined &&
    (!Number.isInteger(offset) || offset < 0)
  ) {
    throw new InvalidIntegrationRepositoryInputError(
      "Search offset must be a non-negative integer.",
    );
  }
}

function matchesSearch(
  record: IntegrationRecord,
  search: IntegrationRepositorySearch,
): boolean {
  if (search.category && record.category !== search.category) {
    return false;
  }

  if (search.status && record.status !== search.status) {
    return false;
  }

  if (
    search.enabled !== undefined &&
    record.enabled !== search.enabled
  ) {
    return false;
  }

  if (
    search.owner &&
    normalizeSearchText(record.owner) !==
      normalizeSearchText(search.owner)
  ) {
    return false;
  }

  if (
    search.discoveryOnly !== undefined &&
    record.metadata?.discoveryOnly !== search.discoveryOnly
  ) {
    return false;
  }

  if (search.text?.trim()) {
    const query = normalizeSearchText(search.text);

    const searchableContent = [
      record.id,
      record.code,
      record.name,
      record.description,
      record.owner,
      record.category,
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase();

    if (!searchableContent.includes(query)) {
      return false;
    }
  }

  return true;
}

export class InMemoryIntegrationRepository
  implements IntegrationRepository
{
  private readonly recordsById = new Map<string, IntegrationRecord>();

  private readonly idsByCode = new Map<string, string>();

  async create(
    record: IntegrationRecord,
  ): Promise<IntegrationRecord> {
    validateIdentifier(record.id, "Integration ID");
    validateIdentifier(record.code, "Integration code");

    if (this.recordsById.has(record.id)) {
      throw new DuplicateIntegrationError("id", record.id);
    }

    const normalizedCode = record.code.trim().toUpperCase();

    if (this.idsByCode.has(normalizedCode)) {
      throw new DuplicateIntegrationError("code", record.code);
    }

    const storedRecord = cloneRecord({
      ...record,
      code: normalizedCode,
    });

    this.recordsById.set(storedRecord.id, storedRecord);
    this.idsByCode.set(normalizedCode, storedRecord.id);

    return cloneRecord(storedRecord);
  }

  async createMany(
    records: readonly IntegrationRecord[],
  ): Promise<IntegrationRecord[]> {
    const batchIds = new Set<string>();
    const batchCodes = new Set<string>();

    for (const record of records) {
      validateIdentifier(record.id, "Integration ID");
      validateIdentifier(record.code, "Integration code");

      const normalizedCode = record.code.trim().toUpperCase();

      if (
        this.recordsById.has(record.id) ||
        batchIds.has(record.id)
      ) {
        throw new DuplicateIntegrationError("id", record.id);
      }

      if (
        this.idsByCode.has(normalizedCode) ||
        batchCodes.has(normalizedCode)
      ) {
        throw new DuplicateIntegrationError("code", record.code);
      }

      batchIds.add(record.id);
      batchCodes.add(normalizedCode);
    }

    // Validate the complete batch before writing any records.
    const storedRecords = records.map((record) =>
      cloneRecord({
        ...record,
        code: record.code.trim().toUpperCase(),
      }),
    );

    for (const record of storedRecords) {
      this.recordsById.set(record.id, record);
      this.idsByCode.set(record.code, record.id);
    }

    return storedRecords.map(cloneRecord);
  }

  async findById(id: string): Promise<IntegrationRecord | null> {
    validateIdentifier(id, "Integration ID");

    const record = this.recordsById.get(id);

    return record ? cloneRecord(record) : null;
  }

  async findByCode(code: string): Promise<IntegrationRecord | null> {
    validateIdentifier(code, "Integration code");

    const normalizedCode = code.trim().toUpperCase();
    const id = this.idsByCode.get(normalizedCode);

    if (!id) {
      return null;
    }

    const record = this.recordsById.get(id);

    return record ? cloneRecord(record) : null;
  }

  async update(
    id: string,
    changes: Partial<IntegrationRecord>,
  ): Promise<IntegrationRecord | null> {
    validateIdentifier(id, "Integration ID");

    const existing = this.recordsById.get(id);

    if (!existing) {
      return null;
    }

    if (changes.id !== undefined && changes.id !== existing.id) {
      throw new InvalidIntegrationRepositoryInputError(
        "Integration IDs cannot be changed through update.",
      );
    }

    const nextCode =
      changes.code === undefined
        ? existing.code
        : changes.code.trim().toUpperCase();

    validateIdentifier(nextCode, "Integration code");

    const existingCodeOwner = this.idsByCode.get(nextCode);

    if (existingCodeOwner && existingCodeOwner !== id) {
      throw new DuplicateIntegrationError("code", nextCode);
    }

    const updatedRecord = cloneRecord({
      ...existing,
      ...changes,
      id: existing.id,
      code: nextCode,
      updatedAt: new Date().toISOString(),
    });

    if (existing.code !== nextCode) {
      this.idsByCode.delete(existing.code);
      this.idsByCode.set(nextCode, id);
    }

    this.recordsById.set(id, updatedRecord);

    return cloneRecord(updatedRecord);
  }

  async list(
    search: IntegrationRepositorySearch = {},
  ): Promise<IntegrationRecord[]> {
    validatePagination(search.limit, search.offset);

    const matchingRecords = Array.from(this.recordsById.values())
      .filter((record) => matchesSearch(record, search))
      .sort((a, b) => a.name.localeCompare(b.name));

    const offset = search.offset ?? 0;
    const end =
      search.limit === undefined
        ? undefined
        : offset + search.limit;

    return matchingRecords
      .slice(offset, end)
      .map(cloneRecord);
  }

  async count(
    search: IntegrationRepositorySearch = {},
  ): Promise<number> {
    return Array.from(this.recordsById.values()).filter((record) =>
      matchesSearch(record, search),
    ).length;
  }

  async existsById(id: string): Promise<boolean> {
    validateIdentifier(id, "Integration ID");
    return this.recordsById.has(id);
  }

  async existsByCode(code: string): Promise<boolean> {
    validateIdentifier(code, "Integration code");

    return this.idsByCode.has(code.trim().toUpperCase());
  }
}

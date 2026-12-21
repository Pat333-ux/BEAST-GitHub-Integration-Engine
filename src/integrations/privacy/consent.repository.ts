
import {
  ConsentRecord,
  ConsentRepository
} from "./consent.types";

export class InMemoryConsentRepository
  implements ConsentRepository {
  private readonly records = new Map<string, ConsentRecord>();

  async create(
    record: ConsentRecord
  ): Promise<ConsentRecord> {
    if (this.records.has(record.consentId)) {
      throw new Error("Consent record already exists.");
    }

    const existingVersion = [...this.records.values()].find(
      (item) =>
        item.residentReference === record.residentReference &&
        item.version === record.version
    );

    if (existingVersion) {
      throw new Error(
        "Consent version already exists for this resident."
      );
    }

    const saved = structuredClone(record);
    this.records.set(record.consentId, saved);

    return structuredClone(saved);
  }

  async findById(
    consentId: string
  ): Promise<ConsentRecord | null> {
    const record = this.records.get(consentId);

    return record ? structuredClone(record) : null;
  }

  async findActiveForResident(
    residentReference: string
  ): Promise<ConsentRecord[]> {
    return [...this.records.values()]
      .filter(
        (record) =>
          record.residentReference === residentReference &&
          record.status === "ACTIVE"
      )
      .map((record) => structuredClone(record));
  }

  async update(
    consentId: string,
    changes: Partial<ConsentRecord>
  ): Promise<ConsentRecord> {
    const existing = this.records.get(consentId);

    if (!existing) {
      throw new Error("Consent record was not found.");
    }

    if (
      changes.consentId !== undefined &&
      changes.consentId !== existing.consentId
    ) {
      throw new Error("Consent ID cannot be changed.");
    }

    if (
      changes.residentReference !== undefined &&
      changes.residentReference !== existing.residentReference
    ) {
      throw new Error(
        "Resident reference cannot be changed."
      );
    }

    const updated: ConsentRecord = {
      ...existing,
      ...structuredClone(changes),
      consentId: existing.consentId,
      residentReference: existing.residentReference,
      updatedAt: new Date().toISOString()
    };

    this.records.set(consentId, updated);

    return structuredClone(updated);
  }

  async findByResidentAndRecipient(
    residentReference: string,
    recipientId: string
  ): Promise<ConsentRecord[]> {
    return [...this.records.values()]
      .filter(
        (record) =>
          record.residentReference === residentReference &&
          record.recipients.some(
            (recipient) => recipient.recipientId === recipientId
          )
      )
      .map((record) => structuredClone(record));
  }

  async findAll(): Promise<ConsentRecord[]> {
    return [...this.records.values()]
      .map((record) => structuredClone(record));
  }
}

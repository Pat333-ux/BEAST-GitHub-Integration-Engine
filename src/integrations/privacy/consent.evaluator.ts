
import type {
  ConsentEvaluationRequest,
  ConsentEvaluationResult,
  ConsentRecord,
  ConsentRepository,
} from "./consent.types";

export class ConsentEvaluator {
  constructor(private readonly repository: ConsentRepository) {}

  async evaluate(
    request: ConsentEvaluationRequest,
  ): Promise<ConsentEvaluationResult> {
    const evaluatedAt = request.evaluatedAt
      ? new Date(request.evaluatedAt)
      : new Date();

    if (Number.isNaN(evaluatedAt.getTime())) {
      return this.denied(
        evaluatedAt,
        ["INVALID_EVALUATION_TIME"],
      );
    }

    // Load both recipient-specific records and active resident records.
    // The union allows the evaluator to identify records that exist but
    // do not authorize the requested recipient.
    const [recipientRecords, activeResidentRecords] = await Promise.all([
      this.repository.findByResidentAndRecipient(
        request.residentReference,
        request.recipientId,
      ),
      this.repository.findActiveForResident(request.residentReference),
    ]);

    const records = this.uniqueRecords([
      ...recipientRecords,
      ...activeResidentRecords,
    ]);

    if (records.length === 0) {
      return this.denied(evaluatedAt, ["NO_ACTIVE_CONSENT"]);
    }

    const matchingRecord = records.find((record) =>
      this.matchesRequest(record, request, evaluatedAt),
    );

    if (matchingRecord) {
      return {
        permitted: true,
        consentId: matchingRecord.consentId,
        consentVersion: matchingRecord.version,
        evaluatedAt,
        permittedDataCategories: request.dataCategories,
        denialReasons: [],
      };
    }

    const denialReasons = this.getDenialReasons(
      records,
      request,
      evaluatedAt,
    );

    return this.denied(evaluatedAt, denialReasons);
  }

  private matchesRequest(
    record: ConsentRecord,
    request: ConsentEvaluationRequest,
    evaluatedAt: Date,
  ): boolean {
    if (record.status !== "ACTIVE") return false;

    if (record.effectiveAt.getTime() > evaluatedAt.getTime()) {
      return false;
    }

    if (
      record.expiresAt &&
      record.expiresAt.getTime() <= evaluatedAt.getTime()
    ) {
      return false;
    }

    if (!record.scope.recipientIds.includes(request.recipientId)) {
      return false;
    }

    if (!record.scope.purposes.includes(request.purpose)) {
      return false;
    }

    const categoriesAuthorized = request.dataCategories.every(
      (category) => record.scope.dataCategories.includes(category),
    );

    if (!categoriesAuthorized) return false;

    const actionsAuthorized = request.actions.every(
      (action) => record.scope.permittedActions.includes(action),
    );

    return actionsAuthorized;
  }

  private getDenialReasons(
    records: ConsentRecord[],
    request: ConsentEvaluationRequest,
    evaluatedAt: Date,
  ): string[] {
    const reasons = new Set<string>();

    const recipientRecords = records.filter((record) =>
      record.scope.recipientIds.includes(request.recipientId),
    );

    if (recipientRecords.length === 0) {
      reasons.add("RECIPIENT_NOT_AUTHORIZED");
      return [...reasons];
    }

    const activeRecords = recipientRecords.filter(
      (record) => record.status === "ACTIVE",
    );

    if (
      recipientRecords.some((record) => record.status === "WITHDRAWN")
    ) {
      reasons.add("CONSENT_WITHDRAWN");
    }

    if (
      recipientRecords.some((record) => record.status === "REVOKED")
    ) {
      reasons.add("CONSENT_REVOKED");
    }

    if (
      recipientRecords.some(
        (record) =>
          record.expiresAt &&
          record.expiresAt.getTime() <= evaluatedAt.getTime(),
      )
    ) {
      reasons.add("CONSENT_EXPIRED");
    }

    if (
      recipientRecords.some(
        (record) => record.effectiveAt.getTime() > evaluatedAt.getTime(),
      )
    ) {
      reasons.add("CONSENT_NOT_YET_EFFECTIVE");
    }

    if (activeRecords.length === 0) {
      if (reasons.size === 0) {
        reasons.add("NO_ACTIVE_CONSENT");
      }
      return [...reasons];
    }

    const effectiveRecords = activeRecords.filter(
      (record) =>
        record.effectiveAt.getTime() <= evaluatedAt.getTime() &&
        (!record.expiresAt ||
          record.expiresAt.getTime() > evaluatedAt.getTime()),
    );

    if (effectiveRecords.length === 0) {
      if (reasons.size === 0) {
        reasons.add("NO_ACTIVE_CONSENT");
      }
      return [...reasons];
    }

    if (
      !effectiveRecords.some((record) =>
        record.scope.purposes.includes(request.purpose),
      )
    ) {
      reasons.add("PURPOSE_NOT_AUTHORIZED");
    }

    if (
      !effectiveRecords.some((record) =>
        request.dataCategories.every((category) =>
          record.scope.dataCategories.includes(category),
        ),
      )
    ) {
      reasons.add("DATA_CATEGORY_NOT_AUTHORIZED");
    }

    if (
      !effectiveRecords.some((record) =>
        request.actions.every((action) =>
          record.scope.permittedActions.includes(action),
        ),
      )
    ) {
      reasons.add("ACTION_NOT_AUTHORIZED");
    }

    if (reasons.size === 0) {
      reasons.add("NO_SINGLE_CONSENT_COVERS_REQUEST");
    }

    return [...reasons];
  }

  private uniqueRecords(records: ConsentRecord[]): ConsentRecord[] {
    const byId = new Map<string, ConsentRecord>();

    for (const record of records) {
      byId.set(record.consentId, record);
    }

    return [...byId.values()];
  }

  private denied(
    evaluatedAt: Date,
    denialReasons: string[],
  ): ConsentEvaluationResult {
    return {
      permitted: false,
      evaluatedAt,
      permittedDataCategories: [],
      denialReasons,
    };
  }
}


import {
  IntegrationStatus,
  type IntegrationStatus as IntegrationStatusType,
} from "./integration-status";

import type {
  IntegrationRecord,
  IntegrationVerificationRequest,
} from "./integration.types";

import {
  validateIntegrationTransition,
  isProductionEligible,
} from "./integration-transition.rules";

import {
  DuplicateIntegrationError,
  type IntegrationRepository,
  type IntegrationRepositorySearch,
} from "./integration.repository";

import { INTEGRATION_CATALOG } from "./integration.catalog";

export class IntegrationNotFoundError extends Error {
  constructor(id: string) {
    super(`Integration not found: ${id}`);
    this.name = "IntegrationNotFoundError";
  }
}

export class IntegrationServiceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IntegrationServiceValidationError";
  }
}

export interface IntegrationRegistrationInput {
  id: string;
  code: string;
  name: string;
  description: string;
  category: IntegrationRecord["category"];
  owner: string;
  enabled?: boolean;
  metadata?: Record<string, unknown>;
}

export interface IntegrationStatusChangeInput {
  targetStatus: IntegrationStatusType;
  reason: string;
  changedBy: string;
}

export interface IntegrationEvidenceInput {
  type: IntegrationRecord["evidence"][number]["type"];
  reference: string;
  verifiedBy: string;
  verifiedAt: string;
  expiresAt?: string;
  notes?: string;
}

export interface IntegrationServiceOptions {
  allowCatalogSeeding?: boolean;
}

const DEFAULT_CATALOG_SEEDING = true;

function requireText(value: string, field: string): void {
  if (!value || !value.trim()) {
    throw new IntegrationServiceValidationError(
      `${field} is required.`,
    );
  }
}

function validateTimestamp(value: string, field: string): void {
  if (!value || Number.isNaN(Date.parse(value))) {
    throw new IntegrationServiceValidationError(
      `${field} must be a valid timestamp.`,
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

export class IntegrationRegistryService {
  private readonly allowCatalogSeeding: boolean;

  constructor(
    private readonly repository: IntegrationRepository,
    options: IntegrationServiceOptions = {},
  ) {
    this.allowCatalogSeeding =
      options.allowCatalogSeeding ?? DEFAULT_CATALOG_SEEDING;
  }

  /**
   * Inserts discovery-only catalog entries that are not already present.
   *
   * Catalog seeding never enables an integration or changes its status.
   */
  async seedCatalog(): Promise<number> {
    if (!this.allowCatalogSeeding) {
      return 0;
    }

    const existing = await this.repository.list({ limit: 500 });
    const existingIds = new Set(existing.map((record) => record.id));

    const missing = INTEGRATION_CATALOG.filter(
      (record) => !existingIds.has(record.id),
    );

    if (missing.length === 0) {
      return 0;
    }

    try {
      await this.repository.createMany(missing);
      return missing.length;
    } catch (error) {
      // Another process may have seeded the same catalog concurrently.
      if (error instanceof DuplicateIntegrationError) {
        return 0;
      }

      throw error;
    }
  }

  async register(
    input: IntegrationRegistrationInput,
  ): Promise<IntegrationRecord> {
    requireText(input.id, "Integration ID");
    requireText(input.code, "Integration code");
    requireText(input.name, "Integration name");
    requireText(input.description, "Integration description");
    requireText(input.owner, "Integration owner");

    // New integrations always begin disabled and planned.
    // Callers cannot use registration to bypass the approval lifecycle.
    const record = {
      id: input.id.trim(),
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      description: input.description.trim(),
      category: input.category,
      status: IntegrationStatus.PLANNED,
      enabled: false,
      owner: input.owner.trim(),
      communicationMethods: [],
      authenticationMethods: [],
      dataClassifications: [],
      endpoints: [],
      capabilities: {
        inboundWebhooks: false,
        outboundWebhooks: false,
        outboundApi: false,
        inboundApi: false,
        fileExchange: false,
        residentDataExchange: false,
      },
      retryPolicy: {
        maxAttempts: 0,
        initialDelayMs: 0,
        maxDelayMs: 0,
        multiplier: 1,
      },
      authorizationScopes: [],
      evidence: [],
      metadata: {
        ...(input.metadata ?? {}),
        discoveryOnly: true,
        registeredBy: "INTEGRATION_REGISTRY_SERVICE",
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } satisfies IntegrationRecord;

    return this.repository.create(record);
  }

  async getById(id: string): Promise<IntegrationRecord> {
    requireText(id, "Integration ID");

    const record = await this.repository.findById(id);

    if (!record) {
      throw new IntegrationNotFoundError(id);
    }

    return record;
  }

  async getByCode(code: string): Promise<IntegrationRecord> {
    requireText(code, "Integration code");

    const record = await this.repository.findByCode(code);

    if (!record) {
      throw new IntegrationNotFoundError(code);
    }

    return record;
  }

  async search(
    search: IntegrationRepositorySearch = {},
  ): Promise<IntegrationRecord[]> {
    return this.repository.list(search);
  }

  async count(
    search: IntegrationRepositorySearch = {},
  ): Promise<number> {
    return this.repository.count(search);
  }

  async changeStatus(
    id: string,
    input: IntegrationStatusChangeInput,
  ): Promise<IntegrationRecord> {
    requireText(input.reason, "Status change reason");
    requireText(input.changedBy, "Status change actor");

    const record = await this.getById(id);

    const transitionResult = validateIntegrationTransition(
      record,
      input.targetStatus,
    );

    if (!transitionResult.valid) {
      throw new IntegrationServiceValidationError(
        transitionResult.reason ??
          `Transition from ${record.status} to ${input.targetStatus} is not allowed.`,
      );
    }

    if (input.targetStatus === IntegrationStatus.OPERATIONAL) {
      if (!isProductionEligible(record)) {
        throw new IntegrationServiceValidationError(
          "Integration is not production eligible. Required evidence and approvals must be verified first.",
        );
      }

      if (!record.endpoints.length) {
        throw new IntegrationServiceValidationError(
          "An operational integration must have at least one approved endpoint.",
        );
      }

      if (!record.authorizationScopes.length) {
        throw new IntegrationServiceValidationError(
          "An operational integration must have documented authorization scopes.",
        );
      }
    }

    const updated = await this.repository.update(id, {
      status: input.targetStatus,
      enabled: input.targetStatus === IntegrationStatus.OPERATIONAL,
      metadata: {
        ...record.metadata,
        lastStatusChange: {
          from: record.status,
          to: input.targetStatus,
          reason: input.reason,
          changedBy: input.changedBy,
          changedAt: new Date().toISOString(),
        },
      },
    });

    if (!updated) {
      throw new IntegrationNotFoundError(id);
    }

    return updated;
  }

  async addEvidence(
    id: string,
    input: IntegrationEvidenceInput,
  ): Promise<IntegrationRecord> {
    requireText(input.reference, "Evidence reference");
    requireText(input.verifiedBy, "Evidence verifier");
    validateTimestamp(input.verifiedAt, "Evidence verification date");

    if (input.expiresAt) {
      validateTimestamp(input.expiresAt, "Evidence expiry date");

      if (Date.parse(input.expiresAt) <= Date.now()) {
        throw new IntegrationServiceValidationError(
          "Evidence expiry date must be in the future.",
        );
      }
    }

    const record = await this.getById(id);

    const evidence = {
      type: input.type,
      reference: input.reference.trim(),
      verifiedBy: input.verifiedBy.trim(),
      verifiedAt: input.verifiedAt,
      ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
      ...(input.notes ? { notes: input.notes.trim() } : {}),
    };

    const updated = await this.repository.update(id, {
      evidence: [...record.evidence, evidence],
    });

    if (!updated) {
      throw new IntegrationNotFoundError(id);
    }

    return updated;
  }

  async setAuthorizationScopes(
    id: string,
    scopes: string[],
    approvedBy: string,
    approvalReference: string,
  ): Promise<IntegrationRecord> {
    requireText(approvedBy, "Authorization approver");
    requireText(approvalReference, "Authorization reference");

    if (!Array.isArray(scopes) || scopes.length === 0) {
      throw new IntegrationServiceValidationError(
        "At least one authorization scope is required.",
      );
    }

    const normalizedScopes = [
      ...new Set(scopes.map((scope) => scope.trim()).filter(Boolean)),
    ];

    if (normalizedScopes.length === 0) {
      throw new IntegrationServiceValidationError(
        "Authorization scopes cannot contain only blank values.",
      );
    }

    const record = await this.getById(id);

    const updated = await this.repository.update(id, {
      authorizationScopes: normalizedScopes,
      metadata: {
        ...record.metadata,
        authorizationApproval: {
          approvedBy: approvedBy.trim(),
          approvalReference: approvalReference.trim(),
          recordedAt: new Date().toISOString(),
        },
      },
    });

    if (!updated) {
      throw new IntegrationNotFoundError(id);
    }

    return updated;
  }

  async setEndpoints(
    id: string,
    endpoints: IntegrationRecord["endpoints"],
    approvedBy: string,
    approvalReference: string,
  ): Promise<IntegrationRecord> {
    requireText(approvedBy, "Endpoint approver");
    requireText(approvalReference, "Endpoint approval reference");

    if (!Array.isArray(endpoints) || endpoints.length === 0) {
      throw new IntegrationServiceValidationError(
        "At least one endpoint is required.",
      );
    }

    for (const endpoint of endpoints) {
      if (
        !endpoint.url ||
        !["https:", "http:"].includes(
          new URL(endpoint.url).protocol,
        )
      ) {
        throw new IntegrationServiceValidationError(
          "Every endpoint must have a valid HTTP or HTTPS URL.",
        );
      }

      if (endpoint.url.startsWith("http://")) {
        throw new IntegrationServiceValidationError(
          "Plain HTTP endpoints are not permitted for registered integrations.",
        );
      }
    }

    const record = await this.getById(id);

    const updated = await this.repository.update(id, {
      endpoints: structuredClone(endpoints),
      metadata: {
        ...record.metadata,
        endpointApproval: {
          approvedBy: approvedBy.trim(),
          approvalReference: approvalReference.trim(),
          recordedAt: new Date().toISOString(),
        },
      },
    });

    if (!updated) {
      throw new IntegrationNotFoundError(id);
    }

    return updated;
  }

  async getOperationalIntegrations(): Promise<IntegrationRecord[]> {
    return this.repository.list({
      status: IntegrationStatus.OPERATIONAL,
      enabled: true,
      limit: 500,
    });
  }

  async getDiscoveryTargets(): Promise<IntegrationRecord[]> {
    return this.repository.list({
      discoveryOnly: true,
      status: IntegrationStatus.PLANNED,
      enabled: false,
      limit: 500,
    });
  }

  /**
   * Returns a safe operational summary.
   * Does not expose credentials, tokens, or endpoint secrets.
   */
  async getRegistrySummary(): Promise<{
    total: number;
    planned: number;
    operational: number;
    enabled: number;
    disabled: number;
  }> {
    const records = await this.repository.list({ limit: 500 });

    return {
      total: await this.repository.count(),
      planned: records.filter(
        (record) => record.status === IntegrationStatus.PLANNED,
      ).length,
      operational: records.filter(
        (record) => record.status === IntegrationStatus.OPERATIONAL,
      ).length,
      enabled: records.filter((record) => record.enabled).length,
      disabled: records.filter((record) => !record.enabled).length,
    };
  }

  /**
   * Placeholder for a later verification workflow.
   *
   * This method deliberately does not mark integrations verified.
   * A real verifier must validate evidence against trusted approval
   * records, authority, signatures, and current security controls.
   */
  async recordVerificationRequest(
    id: string,
    request: IntegrationVerificationRequest,
  ): Promise<IntegrationRecord> {
    requireText(id, "Integration ID");

    if (!isRecord(request)) {
      throw new IntegrationServiceValidationError(
        "A valid verification request is required.",
      );
    }

    const record = await this.getById(id);

    const updated = await this.repository.update(id, {
      metadata: {
        ...record.metadata,
        verificationRequest: {
          request,
          receivedAt: new Date().toISOString(),
          state: "PENDING_INDEPENDENT_REVIEW",
        },
      },
    });

    if (!updated) {
      throw new IntegrationNotFoundError(id);
    }

    return updated;
  }
}

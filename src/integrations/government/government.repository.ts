
import {
  GovernmentAgencyIdentity,
  GovernmentAuthorizationEvidence,
  GovernmentIntegrationRecord,
  GovernmentIntegrationRepository,
  GovernmentIntegrationSearch,
  GovernmentProgramReference,
} from "./government.types";

/**
 * Government Integration Repository
 *
 * Provides an initial in-memory implementation of the
 * government integration persistence contract.
 *
 * This implementation is intended for development and testing.
 * It is not durable storage and must be replaced or supplemented
 * by a database-backed repository before production use.
 */

export class GovernmentRepositoryError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "AGENCY_NOT_FOUND"
      | "PROGRAM_NOT_FOUND"
      | "INTEGRATION_NOT_FOUND"
      | "DUPLICATE_AGENCY"
      | "DUPLICATE_PROGRAM"
      | "DUPLICATE_INTEGRATION"
      | "INVALID_UPDATE"
      | "REPOSITORY_CONFLICT",
  ) {
    super(message);
    this.name = "GovernmentRepositoryError";
  }
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export class InMemoryGovernmentIntegrationRepository
  implements GovernmentIntegrationRepository
{
  private readonly agencies = new Map<
    string,
    GovernmentAgencyIdentity
  >();

  private readonly programs = new Map<
    string,
    GovernmentProgramReference
  >();

  private readonly integrations = new Map<
    string,
    GovernmentIntegrationRecord
  >();

  private readonly authorizationEvidence = new Map<
    string,
    GovernmentAuthorizationEvidence
  >();

  async findAgency(
    agencyId: string,
  ): Promise<GovernmentAgencyIdentity | null> {
    const agency = this.agencies.get(agencyId);
    return agency ? clone(agency) : null;
  }

  async findProgram(
    programId: string,
  ): Promise<GovernmentProgramReference | null> {
    const program = this.programs.get(programId);
    return program ? clone(program) : null;
  }

  async findIntegration(
    integrationId: string,
  ): Promise<GovernmentIntegrationRecord | null> {
    const integration = this.integrations.get(integrationId);
    return integration ? clone(integration) : null;
  }

  async findByAgency(
    agencyId: string,
  ): Promise<GovernmentIntegrationRecord[]> {
    return [...this.integrations.values()]
      .filter((integration) => integration.agencyId === agencyId)
      .map((integration) => clone(integration));
  }

  async search(
    filters: GovernmentIntegrationSearch,
  ): Promise<GovernmentIntegrationRecord[]> {
    let results = [...this.integrations.values()];

    if (filters.agencyId) {
      results = results.filter(
        (item) => item.agencyId === filters.agencyId,
      );
    }

    if (filters.status) {
      results = results.filter(
        (item) => item.status === filters.status,
      );
    }

    if (filters.environment) {
      results = results.filter(
        (item) => item.environment === filters.environment,
      );
    }

    if (filters.enabled !== undefined) {
      results = results.filter(
        (item) => item.enabled === filters.enabled,
      );
    }

    if (filters.capability) {
      results = results.filter((item) =>
        item.capabilities.some(
          (capability) =>
            capability.capability === filters.capability,
        ),
      );
    }

    if (filters.level || filters.category || filters.jurisdiction) {
      results = results.filter((integration) => {
        const agency = this.agencies.get(integration.agencyId);

        if (!agency) {
          return false;
        }

        if (
          filters.level &&
          agency.level !== filters.level
        ) {
          return false;
        }

        if (
          filters.category &&
          agency.category !== filters.category
        ) {
          return false;
        }

        if (
          filters.jurisdiction &&
          !agency.jurisdiction
            .toLowerCase()
            .includes(filters.jurisdiction.toLowerCase())
        ) {
          return false;
        }

        return true;
      });
    }

    const limit = filters.limit ?? 50;

    return results
      .sort((a, b) => a.integrationId.localeCompare(b.integrationId))
      .slice(0, limit)
      .map((item) => clone(item));
  }

  async create(
    record: GovernmentIntegrationRecord,
  ): Promise<GovernmentIntegrationRecord> {
    if (this.integrations.has(record.integrationId)) {
      throw new GovernmentRepositoryError(
        `Integration ${record.integrationId} already exists.`,
        "DUPLICATE_INTEGRATION",
      );
    }

    if (!this.agencies.has(record.agencyId)) {
      throw new GovernmentRepositoryError(
        `Agency ${record.agencyId} must be registered before its integration.`,
        "AGENCY_NOT_FOUND",
      );
    }

    for (const programId of record.programIds) {
      const program = this.programs.get(programId);

      if (!program || program.agencyId !== record.agencyId) {
        throw new GovernmentRepositoryError(
          `Program ${programId} does not belong to agency ${record.agencyId}.`,
          "PROGRAM_NOT_FOUND",
        );
      }
    }

    for (const evidenceId of record.authorizationEvidenceIds) {
      const evidence = this.authorizationEvidence.get(evidenceId);

      if (!evidence || evidence.agencyId !== record.agencyId) {
        throw new GovernmentRepositoryError(
          `Authorization evidence ${evidenceId} is not registered for this agency.`,
          "INVALID_UPDATE",
        );
      }
    }

    const stored = clone(record);
    this.integrations.set(stored.integrationId, stored);

    return clone(stored);
  }

  async update(
    integrationId: string,
    changes: Partial<GovernmentIntegrationRecord>,
  ): Promise<GovernmentIntegrationRecord> {
    const existing = this.integrations.get(integrationId);

    if (!existing) {
      throw new GovernmentRepositoryError(
        `Integration ${integrationId} was not found.`,
        "INTEGRATION_NOT_FOUND",
      );
    }

    if (
      changes.integrationId !== undefined &&
      changes.integrationId !== integrationId
    ) {
      throw new GovernmentRepositoryError(
        "An integration identifier cannot be changed.",
        "INVALID_UPDATE",
      );
    }

    if (
      changes.agencyId !== undefined &&
      changes.agencyId !== existing.agencyId
    ) {
      throw new GovernmentRepositoryError(
        "An integration cannot be reassigned to another agency through a routine update.",
        "INVALID_UPDATE",
      );
    }

    const next: GovernmentIntegrationRecord = {
      ...existing,
      ...clone(changes),
      integrationId,
      agencyId: existing.agencyId,
      updatedAt: new Date().toISOString(),
    };

    if (next.enabled && next.status !== "OPERATIONAL") {
      throw new GovernmentRepositoryError(
        "An integration cannot be enabled unless its status is OPERATIONAL.",
        "INVALID_UPDATE",
      );
    }

    if (
      next.status === "OPERATIONAL" &&
      (!next.enabled ||
        next.authorizationEvidenceIds.length === 0 ||
        !next.lastVerifiedAt)
    ) {
      throw new GovernmentRepositoryError(
        "Operational status requires enabled state, authorization evidence, and verification.",
        "INVALID_UPDATE",
      );
    }

    for (const programId of next.programIds) {
      const program = this.programs.get(programId);

      if (!program || program.agencyId !== next.agencyId) {
        throw new GovernmentRepositoryError(
          `Program ${programId} does not belong to this agency.`,
          "PROGRAM_NOT_FOUND",
        );
      }
    }

    for (const evidenceId of next.authorizationEvidenceIds) {
      const evidence = this.authorizationEvidence.get(evidenceId);

      if (!evidence || evidence.agencyId !== next.agencyId) {
        throw new GovernmentRepositoryError(
          `Authorization evidence ${evidenceId} is not registered for this agency.`,
          "INVALID_UPDATE",
        );
      }
    }

    this.integrations.set(integrationId, clone(next));

    return clone(next);
  }

  async listAuthorizationEvidence(
    integrationId: string,
  ): Promise<GovernmentAuthorizationEvidence[]> {
    const integration = this.integrations.get(integrationId);

    if (!integration) {
      throw new GovernmentRepositoryError(
        `Integration ${integrationId} was not found.`,
        "INTEGRATION_NOT_FOUND",
      );
    }

    return integration.authorizationEvidenceIds
      .map((id) => this.authorizationEvidence.get(id))
      .filter(
        (
          evidence,
        ): evidence is GovernmentAuthorizationEvidence =>
          evidence !== undefined,
      )
      .map((evidence) => clone(evidence));
  }

  async registerAgency(
    agency: GovernmentAgencyIdentity,
  ): Promise<GovernmentAgencyIdentity> {
    if (this.agencies.has(agency.agencyId)) {
      throw new GovernmentRepositoryError(
        `Agency ${agency.agencyId} already exists.`,
        "DUPLICATE_AGENCY",
      );
    }

    const stored = clone(agency);
    this.agencies.set(stored.agencyId, stored);

    return clone(stored);
  }

  async registerProgram(
    program: GovernmentProgramReference,
  ): Promise<GovernmentProgramReference> {
    if (this.programs.has(program.programId)) {
      throw new GovernmentRepositoryError(
        `Program ${program.programId} already exists.`,
        "DUPLICATE_PROGRAM",
      );
    }

    if (!this.agencies.has(program.agencyId)) {
      throw new GovernmentRepositoryError(
        `Agency ${program.agencyId} must exist before registering its program.`,
        "AGENCY_NOT_FOUND",
      );
    }

    const stored = clone(program);
    this.programs.set(stored.programId, stored);

    return clone(stored);
  }

  async registerAuthorizationEvidence(
    evidence: GovernmentAuthorizationEvidence,
  ): Promise<GovernmentAuthorizationEvidence> {
    if (this.authorizationEvidence.has(evidence.evidenceId)) {
      throw new GovernmentRepositoryError(
        `Evidence ${evidence.evidenceId} already exists.`,
        "REPOSITORY_CONFLICT",
      );
    }

    if (!this.agencies.has(evidence.agencyId)) {
      throw new GovernmentRepositoryError(
        `Agency ${evidence.agencyId} must exist before registering evidence.`,
        "AGENCY_NOT_FOUND",
      );
    }

    const stored = clone(evidence);
    this.authorizationEvidence.set(stored.evidenceId, stored);

    return clone(stored);
  }

  async seedCatalog(
    agencies: GovernmentAgencyIdentity[],
    programs: GovernmentProgramReference[],
  ): Promise<void> {
    for (const agency of agencies) {
      const existing = this.agencies.get(agency.agencyId);

      if (!existing) {
        this.agencies.set(agency.agencyId, clone(agency));
      }
    }

    for (const program of programs) {
      if (!this.agencies.has(program.agencyId)) {
        throw new GovernmentRepositoryError(
          `Cannot seed program ${program.programId}: agency ${program.agencyId} is missing.`,
          "AGENCY_NOT_FOUND",
        );
      }

      const existing = this.programs.get(program.programId);

      if (!existing) {
        this.programs.set(program.programId, clone(program));
      }
    }
  }

  async getRepositorySummary(): Promise<{
    agencyCount: number;
    programCount: number;
    integrationCount: number;
    authorizationEvidenceCount: number;
    operationalIntegrationCount: number;
    enabledIntegrationCount: number;
  }> {
    const integrations = [...this.integrations.values()];

    return {
      agencyCount: this.agencies.size,
      programCount: this.programs.size,
      integrationCount: integrations.length,
      authorizationEvidenceCount: this.authorizationEvidence.size,
      operationalIntegrationCount: integrations.filter(
        (item) => item.status === "OPERATIONAL",
      ).length,
      enabledIntegrationCount: integrations.filter(
        (item) => item.enabled,
      ).length,
    };
  }
}

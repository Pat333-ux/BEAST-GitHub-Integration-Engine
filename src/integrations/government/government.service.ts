
import { randomUUID } from "node:crypto";

import {
  GovernmentAgencyIdentity,
  GovernmentAuthorizationEvidence,
  GovernmentCapabilityDeclaration,
  GovernmentIntegrationRecord,
  GovernmentIntegrationSearch,
  GovernmentProgramReference,
} from "./government.types";

import {
  governmentAgencyIdentitySchema,
  governmentAuthorizationEvidenceSchema,
  governmentIntegrationRecordSchema,
  governmentIntegrationRegistrationSchema,
  governmentIntegrationVerificationSchema,
  governmentProgramReferenceSchema,
} from "./government.schema";

import {
  GovernmentIntegrationAuditService,
  GovernmentAuditActor,
} from "./government.audit";

import {
  GovernmentRepositoryError,
  InMemoryGovernmentIntegrationRepository,
} from "./government.repository";

export class GovernmentIntegrationServiceError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "VALIDATION_FAILED"
      | "AGENCY_NOT_FOUND"
      | "PROGRAM_NOT_FOUND"
      | "INTEGRATION_NOT_FOUND"
      | "EVIDENCE_NOT_FOUND"
      | "AUTHORIZATION_REQUIRED"
      | "VERIFICATION_REQUIRED"
      | "INVALID_LIFECYCLE_TRANSITION"
      | "CAPABILITY_NOT_AUTHORIZED"
      | "AUDIT_REQUIRED"
      | "REPOSITORY_FAILURE",
  ) {
    super(message);
    this.name = "GovernmentIntegrationServiceError";
  }
}

export interface GovernmentServiceActor {
  actorId: string;
  actorType: "HUMAN" | "SERVICE" | "SYSTEM";
  role?: string;
}

export interface GovernmentServiceDependencies {
  repository: InMemoryGovernmentIntegrationRepository;
  audit: GovernmentIntegrationAuditService;
}

export interface GovernmentIntegrationServiceConfig {
  allowProductionActivation: boolean;
  allowSensitiveCapabilities: boolean;
}

const DEFAULT_CONFIG: GovernmentIntegrationServiceConfig = {
  allowProductionActivation: false,
  allowSensitiveCapabilities: false,
};

const REQUIRED_OPERATIONAL_EVIDENCE = new Set([
  "AGENCY_APPROVAL",
  "SECURITY_REVIEW",
  "PRIVACY_REVIEW",
  "API_ACCESS_APPROVAL",
  "TEST_APPROVAL",
  "PRODUCTION_APPROVAL",
]);

const SENSITIVE_CAPABILITIES = new Set([
  "ELIGIBILITY_DECISION_MAKE",
  "BENEFIT_PAYMENT_INITIATE",
]);

const ALLOWED_TRANSITIONS: Record<
  GovernmentIntegrationRecord["status"],
  GovernmentIntegrationRecord["status"][]
> = {
  PLANNED: ["RESEARCHING", "RETIRED"],
  RESEARCHING: [
    "ACCESS_REQUESTED",
    "PLANNED",
    "RETIRED",
  ],
  ACCESS_REQUESTED: [
    "AGREEMENT_PENDING",
    "RESEARCHING",
    "RETIRED",
  ],
  AGREEMENT_PENDING: [
    "CONFIGURED",
    "ACCESS_REQUESTED",
    "RETIRED",
  ],
  CONFIGURED: [
    "TESTING",
    "AGREEMENT_PENDING",
    "SUSPENDED",
    "RETIRED",
  ],
  TESTING: [
    "VERIFIED",
    "CONFIGURED",
    "SUSPENDED",
    "RETIRED",
  ],
  VERIFIED: [
    "OPERATIONAL",
    "TESTING",
    "SUSPENDED",
    "RETIRED",
  ],
  OPERATIONAL: [
    "DEGRADED",
    "SUSPENDED",
    "RETIRED",
  ],
  DEGRADED: [
    "OPERATIONAL",
    "SUSPENDED",
    "RETIRED",
  ],
  SUSPENDED: [
    "CONFIGURED",
    "TESTING",
    "VERIFIED",
    "RETIRED",
  ],
  RETIRED: [],
};

function toAuditActor(
  actor: GovernmentServiceActor,
): GovernmentAuditActor {
  return {
    actorId: actor.actorId,
    actorType: actor.actorType,
    ...(actor.role ? { role: actor.role } : {}),
  };
}

function assertActor(
  actor: GovernmentServiceActor,
): void {
  if (!actor.actorId?.trim()) {
    throw new GovernmentIntegrationServiceError(
      "An authenticated actor is required.",
      "AUTHORIZATION_REQUIRED",
    );
  }
}

function assertRepositoryError(
  error: unknown,
): never {
  if (error instanceof GovernmentRepositoryError) {
    const code =
      error.code === "AGENCY_NOT_FOUND"
        ? "AGENCY_NOT_FOUND"
        : error.code === "PROGRAM_NOT_FOUND"
          ? "PROGRAM_NOT_FOUND"
          : error.code === "INTEGRATION_NOT_FOUND"
            ? "INTEGRATION_NOT_FOUND"
            : "REPOSITORY_FAILURE";

    throw new GovernmentIntegrationServiceError(
      error.message,
      code,
    );
  }

  throw new GovernmentIntegrationServiceError(
    "Government integration repository operation failed.",
    "REPOSITORY_FAILURE",
  );
}

export class GovernmentIntegrationService {
  private readonly config: GovernmentIntegrationServiceConfig;

  constructor(
    private readonly dependencies: GovernmentServiceDependencies,
    config: Partial<GovernmentIntegrationServiceConfig> = {},
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
    };
  }

  async registerAgency(
    input: unknown,
    actor: GovernmentServiceActor,
  ): Promise<GovernmentAgencyIdentity> {
    assertActor(actor);

    const parsed = governmentAgencyIdentitySchema.safeParse(input);

    if (!parsed.success) {
      throw new GovernmentIntegrationServiceError(
        "Government agency information failed validation.",
        "VALIDATION_FAILED",
      );
    }

    let agency: GovernmentAgencyIdentity;

    try {
      agency = await this.dependencies.repository.registerAgency(
        parsed.data,
      );
    } catch (error) {
      assertRepositoryError(error);
    }

    await this.dependencies.audit.record({
      action: "AGENCY_REGISTERED",
      outcome: "SUCCESS",
      severity: "INFO",
      actor: toAuditActor(actor),
      resource: {
        resourceType: "AGENCY",
        resourceId: agency!.agencyId,
      },
      metadata: {
        agencyLevel: agency!.level,
      },
    });

    return agency!;
  }

  async registerProgram(
    input: unknown,
    actor: GovernmentServiceActor,
  ): Promise<GovernmentProgramReference> {
    assertActor(actor);

    const parsed = governmentProgramReferenceSchema.safeParse(input);

    if (!parsed.success) {
      throw new GovernmentIntegrationServiceError(
        "Government program information failed validation.",
        "VALIDATION_FAILED",
      );
    }

    let program: GovernmentProgramReference;

    try {
      program = await this.dependencies.repository.registerProgram(
        parsed.data,
      );
    } catch (error) {
      assertRepositoryError(error);
    }

    await this.dependencies.audit.record({
      action: "PROGRAM_REGISTERED",
      outcome: "SUCCESS",
      severity: "INFO",
      actor: toAuditActor(actor),
      resource: {
        resourceType: "PROGRAM",
        resourceId: program!.programId,
        agencyId: program!.agencyId,
      },
    });

    return program!;
  }

  async registerAuthorizationEvidence(
    input: unknown,
    actor: GovernmentServiceActor,
  ): Promise<GovernmentAuthorizationEvidence> {
    assertActor(actor);

    const parsed =
      governmentAuthorizationEvidenceSchema.safeParse(input);

    if (!parsed.success) {
      throw new GovernmentIntegrationServiceError(
        "Authorization evidence failed validation.",
        "VALIDATION_FAILED",
      );
    }

    if (
      !parsed.data.verifiedAt ||
      !parsed.data.verifiedBy
    ) {
      throw new GovernmentIntegrationServiceError(
        "Authorization evidence must be independently verified before registration.",
        "AUTHORIZATION_REQUIRED",
      );
    }

    let evidence: GovernmentAuthorizationEvidence;

    try {
      evidence =
        await this.dependencies.repository.registerAuthorizationEvidence(
          parsed.data,
        );
    } catch (error) {
      assertRepositoryError(error);
    }

    await this.dependencies.audit.record({
      action: "AUTHORIZATION_EVIDENCE_REGISTERED",
      outcome: "SUCCESS",
      severity: "INFO",
      actor: toAuditActor(actor),
      resource: {
        resourceType: "AUTHORIZATION_EVIDENCE",
        resourceId: evidence!.evidenceId,
        agencyId: evidence!.agencyId,
      },
      metadata: {
        evidenceType: evidence!.evidenceType,
      },
    });

    return evidence!;
  }

  async createIntegration(
    input: unknown,
    actor: GovernmentServiceActor,
  ): Promise<GovernmentIntegrationRecord> {
    assertActor(actor);

    const parsed =
      governmentIntegrationRegistrationSchema.safeParse(input);

    if (!parsed.success) {
      throw new GovernmentIntegrationServiceError(
        "Government integration registration failed validation.",
        "VALIDATION_FAILED",
      );
    }

    let record: GovernmentIntegrationRecord;

    try {
      const now = new Date().toISOString();

      record = await this.dependencies.repository.create({
        integrationId: randomUUID(),
        agencyId: parsed.data.agencyId,
        programIds: parsed.data.programIds ?? [],
        name: parsed.data.name,
        description: parsed.data.description,
        status: "PLANNED",
        connectionMethod: parsed.data.connectionMethod,
        authenticationMethods: [],
        endpoints: [],
        capabilities: [],
        authorizationEvidenceIds: [],
        environment: parsed.data.environment,
        owner: parsed.data.owner,
        technicalContact: parsed.data.technicalContact,
        operationalContact: parsed.data.operationalContact,
        enabled: false,
        createdAt: now,
        updatedAt: now,
      });
    } catch (error) {
      assertRepositoryError(error);
    }

    await this.dependencies.audit.record({
      action: "INTEGRATION_CREATED",
      outcome: "SUCCESS",
      severity: "INFO",
      actor: toAuditActor(actor),
      resource: {
        resourceType: "INTEGRATION",
        resourceId: record!.integrationId,
        agencyId: record!.agencyId,
      },
      metadata: {
        integrationStatus: record!.status,
        connectionMethod: record!.connectionMethod,
        environment: record!.environment,
      },
    });

    return record!;
  }

  async getIntegration(
    integrationId: string,
  ): Promise<GovernmentIntegrationRecord> {
    const record =
      await this.dependencies.repository.findIntegration(
        integrationId,
      );

    if (!record) {
      throw new GovernmentIntegrationServiceError(
        "Government integration was not found.",
        "INTEGRATION_NOT_FOUND",
      );
    }

    return record;
  }

  async searchIntegrations(
    filters: GovernmentIntegrationSearch,
  ): Promise<GovernmentIntegrationRecord[]> {
    return this.dependencies.repository.search(filters);
  }

  async transitionStatus(
    integrationId: string,
    nextStatus: GovernmentIntegrationRecord["status"],
    actor: GovernmentServiceActor,
    reason?: string,
  ): Promise<GovernmentIntegrationRecord> {
    assertActor(actor);

    const existing = await this.getIntegration(integrationId);

    if (
      !ALLOWED_TRANSITIONS[existing.status].includes(nextStatus)
    ) {
      throw new GovernmentIntegrationServiceError(
        `Transition from ${existing.status} to ${nextStatus} is not permitted.`,
        "INVALID_LIFECYCLE_TRANSITION",
      );
    }

    if (nextStatus === "OPERATIONAL") {
      await this.assertOperationalRequirements(existing);

      if (
        existing.environment === "PRODUCTION" &&
        !this.config.allowProductionActivation
      ) {
        throw new GovernmentIntegrationServiceError(
          "Production activation is disabled by service configuration.",
          "AUTHORIZATION_REQUIRED",
        );
      }
    }

    const changes: Partial<GovernmentIntegrationRecord> = {
      status: nextStatus,
      enabled: nextStatus === "OPERATIONAL",
      ...(nextStatus === "SUSPENDED"
        ? { suspensionReason: reason ?? "Administrative suspension" }
        : {}),
    };

    let updated: GovernmentIntegrationRecord;

    try {
      updated = await this.dependencies.repository.update(
        integrationId,
        changes,
      );
    } catch (error) {
      assertRepositoryError(error);
    }

    await this.dependencies.audit.record({
      action:
        nextStatus === "SUSPENDED"
          ? "INTEGRATION_SUSPENDED"
          : nextStatus === "RETIRED"
            ? "INTEGRATION_RETIRED"
            : "INTEGRATION_UPDATED",
      outcome: "SUCCESS",
      severity:
        nextStatus === "SUSPENDED"
          ? "WARNING"
          : "INFO",
      actor: toAuditActor(actor),
      resource: {
        resourceType: "INTEGRATION",
        resourceId: integrationId,
        agencyId: existing.agencyId,
      },
      reasonCode: reason,
      metadata: {
        integrationStatus: nextStatus,
        changeCategory: "LIFECYCLE_TRANSITION",
      },
    });

    return updated!;
  }

  async attachAuthorizationEvidence(
    integrationId: string,
    evidenceId: string,
    actor: GovernmentServiceActor,
  ): Promise<GovernmentIntegrationRecord> {
    assertActor(actor);

    const existing = await this.getIntegration(integrationId);
    const evidence = await this.dependencies.repository
      .listAuthorizationEvidence(integrationId)
      .catch(() => []);

    const alreadyAttached = evidence.some(
      (item) => item.evidenceId === evidenceId,
    );

    if (alreadyAttached) {
      return existing;
    }

    const allEvidence = await this.dependencies.repository
      .findAgency(existing.agencyId);

    if (!allEvidence) {
      throw new GovernmentIntegrationServiceError(
        "Agency for this integration was not found.",
        "AGENCY_NOT_FOUND",
      );
    }

    const registeredEvidence =
      await this.dependencies.repository.findIntegration(
        integrationId,
      );

    if (!registeredEvidence) {
      throw new GovernmentIntegrationServiceError(
        "Integration was not found.",
        "INTEGRATION_NOT_FOUND",
      );
    }

    // The repository enforces that evidence belongs to the
    // integration's agency when the updated record is saved.
    const updated = await this.dependencies.repository.update(
      integrationId,
      {
        authorizationEvidenceIds: [
          ...existing.authorizationEvidenceIds,
          evidenceId,
        ],
      },
    );

    await this.dependencies.audit.record({
      action: "INTEGRATION_UPDATED",
      outcome: "SUCCESS",
      severity: "INFO",
      actor: toAuditActor(actor),
      resource: {
        resourceType: "INTEGRATION",
        resourceId: integrationId,
        agencyId: existing.agencyId,
      },
      metadata: {
        changeCategory: "AUTHORIZATION_EVIDENCE_ATTACHED",
      },
    });

    return updated;
  }

  async updateCapabilities(
    integrationId: string,
    capabilities: GovernmentCapabilityDeclaration[],
    actor: GovernmentServiceActor,
  ): Promise<GovernmentIntegrationRecord> {
    assertActor(actor);

    const existing = await this.getIntegration(integrationId);

    for (const capability of capabilities) {
      if (
        capability.enabled &&
        SENSITIVE_CAPABILITIES.has(capability.capability) &&
        !this.config.allowSensitiveCapabilities
      ) {
        throw new GovernmentIntegrationServiceError(
          `Sensitive capability ${capability.capability} is disabled by service configuration.`,
          "CAPABILITY_NOT_AUTHORIZED",
        );
      }

      if (capability.enabled) {
        for (const evidenceId of capability.authorizationEvidenceIds) {
          if (
            !existing.authorizationEvidenceIds.includes(evidenceId)
          ) {
            throw new GovernmentIntegrationServiceError(
              `Capability ${capability.capability} references evidence not attached to this integration.`,
              "AUTHORIZATION_REQUIRED",
            );
          }
        }
      }
    }

    const updated = await this.dependencies.repository.update(
      integrationId,
      { capabilities },
    );

    await this.dependencies.audit.record({
      action: "INTEGRATION_UPDATED",
      outcome: "SUCCESS",
      severity: "INFO",
      actor: toAuditActor(actor),
      resource: {
        resourceType: "INTEGRATION",
        resourceId: integrationId,
        agencyId: existing.agencyId,
      },
      metadata: {
        changeCategory: "CAPABILITY_CONFIGURATION",
      },
    });

    return updated;
  }

  async verifyIntegration(
    input: unknown,
    actor: GovernmentServiceActor,
  ): Promise<GovernmentIntegrationRecord> {
    assertActor(actor);

    const parsed =
      governmentIntegrationVerificationSchema.safeParse(input);

    if (!parsed.success) {
      throw new GovernmentIntegrationServiceError(
        "Government integration verification failed validation.",
        "VALIDATION_FAILED",
      );
    }

    const verification = parsed.data;
    const existing = await this.getIntegration(
      verification.integrationId,
    );

    await this.dependencies.audit.record({
      action: "VERIFICATION_STARTED",
      outcome: "PENDING",
      severity: "INFO",
      actor: toAuditActor(actor),
      resource: {
        resourceType: "INTEGRATION",
        resourceId: existing.integrationId,
        agencyId: existing.agencyId,
      },
      metadata: {
        verificationMethod: verification.verificationMethod,
      },
    });

    if (
      verification.verified &&
      verification.failedCapabilities.length === 0 &&
      verification.authorizationEvidenceIds.every(
        (id) => existing.authorizationEvidenceIds.includes(id),
      )
    ) {
      const updated = await this.dependencies.repository.update(
        existing.integrationId,
        {
          status: "VERIFIED",
          lastVerifiedAt: verification.verifiedAt,
          enabled: false,
        },
      );

      await this.dependencies.audit.record({
        action: "VERIFICATION_COMPLETED",
        outcome: "SUCCESS",
        severity: "INFO",
        actor: toAuditActor(actor),
        resource: {
          resourceType: "INTEGRATION",
          resourceId: existing.integrationId,
          agencyId: existing.agencyId,
        },
        metadata: {
          verificationMethod: verification.verificationMethod,
        },
      });

      return updated;
    }

    await this.dependencies.audit.record({
      action: "VERIFICATION_COMPLETED",
      outcome: "FAILURE",
      severity: "ERROR",
      actor: toAuditActor(actor),
      resource: {
        resourceType: "INTEGRATION",
        resourceId: existing.integrationId,
        agencyId: existing.agencyId,
      },
      metadata: {
        failureCategory: "VERIFICATION_FAILED",
      },
    });

    throw new GovernmentIntegrationServiceError(
      "Government integration did not satisfy verification requirements.",
      "VERIFICATION_REQUIRED",
    );
  }

  private async assertOperationalRequirements(
    record: GovernmentIntegrationRecord,
  ): Promise<void> {
    if (record.status !== "VERIFIED") {
      throw new GovernmentIntegrationServiceError(
        "Integration must be verified before operational activation.",
        "VERIFICATION_REQUIRED",
      );
    }

    if (!record.lastVerifiedAt) {
      throw new GovernmentIntegrationServiceError(
        "A successful verification timestamp is required.",
        "VERIFICATION_REQUIRED",
      );
    }

    if (record.authorizationEvidenceIds.length === 0) {
      throw new GovernmentIntegrationServiceError(
        "Authorization evidence is required.",
        "AUTHORIZATION_REQUIRED",
      );
    }

    const evidence =
      await this.dependencies.repository.listAuthorizationEvidence(
        record.integrationId,
      );

    const currentTime = Date.now();

    const validEvidenceTypes = new Set(
      evidence
        .filter((item) => {
          if (!item.verifiedAt || !item.verifiedBy) {
            return false;
          }

          if (
            item.expiresAt &&
            new Date(item.expiresAt).getTime() <= currentTime
          ) {
            return false;
          }

          return true;
        })
        .map((item) => item.evidenceType),
    );

    for (const requiredType of REQUIRED_OPERATIONAL_EVIDENCE) {
      if (!validEvidenceTypes.has(requiredType)) {
        throw new GovernmentIntegrationServiceError(
          `Required evidence is missing: ${requiredType}.`,
          "AUTHORIZATION_REQUIRED",
        );
      }
    }

    if (
      record.capabilities.some(
        (capability) =>
          capability.enabled &&
          SENSITIVE_CAPABILITIES.has(capability.capability),
      )
    ) {
      if (!this.config.allowSensitiveCapabilities) {
        throw new GovernmentIntegrationServiceError(
          "Sensitive capabilities are disabled.",
          "CAPABILITY_NOT_AUTHORIZED",
        );
      }
    }
  }
}


import { z } from "zod";

/**
 * Health states are operational observations.
 * A healthy assessment does not establish agency authorization.
 */
export const GovernmentHealthStatus = {
  HEALTHY: "HEALTHY",
  DEGRADED: "DEGRADED",
  UNAVAILABLE: "UNAVAILABLE",
  SUSPENDED: "SUSPENDED",
  NOT_VERIFIED: "NOT_VERIFIED",
  AUTHORIZATION_EXPIRED: "AUTHORIZATION_EXPIRED",
  UNKNOWN: "UNKNOWN",
} as const;

export type GovernmentHealthStatus =
  (typeof GovernmentHealthStatus)[keyof typeof GovernmentHealthStatus];

export const GovernmentHealthSeverity = {
  INFO: "INFO",
  WARNING: "WARNING",
  CRITICAL: "CRITICAL",
} as const;

export type GovernmentHealthSeverity =
  (typeof GovernmentHealthSeverity)[keyof typeof GovernmentHealthSeverity];

export interface GovernmentHealthEvidence {
  evidenceId: string;
  evidenceType: string;
  verifiedAt?: string;
  expiresAt?: string;
  status: "VALID" | "PENDING" | "REVOKED" | "EXPIRED" | "UNKNOWN";
}

export interface GovernmentHealthEndpoint {
  endpointId: string;
  enabled: boolean;
  lastCheckedAt?: string;
  lastSuccessfulAt?: string;
  lastFailureAt?: string;
  consecutiveFailures: number;
  availability: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN";
}

export interface GovernmentHealthInput {
  integrationId: string;
  agencyId: string;
  integrationStatus: string;
  enabled: boolean;
  suspended: boolean;
  lastVerificationAt?: string;
  verificationValidUntil?: string;
  authorizationEvidence: GovernmentHealthEvidence[];
  endpoints: GovernmentHealthEndpoint[];
  assessedAt?: string;
}

export interface GovernmentHealthFinding {
  code: string;
  severity: GovernmentHealthSeverity;
  message: string;
  affectedResource?: string;
  recommendedAction: string;
}

export interface GovernmentHealthReport {
  integrationId: string;
  agencyId: string;
  status: GovernmentHealthStatus;
  assessedAt: string;
  verificationFresh: boolean;
  authorizationValid: boolean;
  endpointAvailability: "AVAILABLE" | "PARTIAL" | "UNAVAILABLE" | "UNKNOWN";
  findings: GovernmentHealthFinding[];
  outboundTrafficPermitted: false;
}

export interface GovernmentHealthPolicy {
  verificationMaxAgeDays: number;
  evidenceExpiryWarningDays: number;
  endpointFailureThreshold: number;
}

export const DEFAULT_GOVERNMENT_HEALTH_POLICY: GovernmentHealthPolicy = {
  verificationMaxAgeDays: 30,
  evidenceExpiryWarningDays: 30,
  endpointFailureThreshold: 3,
};

export const governmentHealthPolicySchema = z.object({
  verificationMaxAgeDays: z.number().int().min(1).max(365),
  evidenceExpiryWarningDays: z.number().int().min(1).max(180),
  endpointFailureThreshold: z.number().int().min(1).max(100),
}).strict();

function parseDate(value?: string): Date | undefined {
  if (!value) return undefined;

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }

  return parsed;
}

function daysUntil(
  date: Date,
  reference: Date,
): number {
  return Math.ceil(
    (date.getTime() - reference.getTime()) /
    (1000 * 60 * 60 * 24),
  );
}

function addFinding(
  findings: GovernmentHealthFinding[],
  code: string,
  severity: GovernmentHealthSeverity,
  message: string,
  recommendedAction: string,
  affectedResource?: string,
): void {
  findings.push({
    code,
    severity,
    message,
    recommendedAction,
    ...(affectedResource ? { affectedResource } : {}),
  });
}

export class GovernmentHealthService {
  private readonly policy: GovernmentHealthPolicy;

  constructor(
    policy: GovernmentHealthPolicy =
      DEFAULT_GOVERNMENT_HEALTH_POLICY,
  ) {
    const parsed = governmentHealthPolicySchema.safeParse(policy);

    if (!parsed.success) {
      throw new Error("Invalid government health policy.");
    }

    this.policy = parsed.data;
  }

  assess(input: GovernmentHealthInput): GovernmentHealthReport {
    const assessedAt = parseDate(input.assessedAt) ?? new Date();
    const findings: GovernmentHealthFinding[] = [];

    let verificationFresh = false;
    let authorizationValid = true;

    const verificationDate = parseDate(input.lastVerificationAt);
    const verificationExpiry = parseDate(input.verificationValidUntil);

    if (!verificationDate) {
      addFinding(
        findings,
        "VERIFICATION_MISSING",
        GovernmentHealthSeverity.WARNING,
        "No valid verification timestamp is available.",
        "Complete an authorized verification process and record its evidence.",
      );
    } else {
      const verificationAgeDays = daysUntil(
        assessedAt,
        verificationDate,
      );

      verificationFresh =
        verificationAgeDays >= 0 &&
        verificationAgeDays <= this.policy.verificationMaxAgeDays;

      if (!verificationFresh) {
        addFinding(
          findings,
          "VERIFICATION_STALE",
          GovernmentHealthSeverity.WARNING,
          "The most recent verification is outside the configured freshness window.",
          "Perform a new authorized technical verification.",
        );
      }
    }

    if (verificationExpiry && verificationExpiry < assessedAt) {
      verificationFresh = false;

      addFinding(
        findings,
        "VERIFICATION_EXPIRED",
        GovernmentHealthSeverity.CRITICAL,
        "The verification validity period has expired.",
        "Reverify the integration before considering any operational activation.",
      );
    }

    if (input.authorizationEvidence.length === 0) {
      authorizationValid = false;

      addFinding(
        findings,
        "AUTHORIZATION_EVIDENCE_MISSING",
        GovernmentHealthSeverity.CRITICAL,
        "No authorization evidence is attached to this integration.",
        "Obtain and independently validate the required agency authorization.",
      );
    }

    for (const evidence of input.authorizationEvidence) {
      const expiry = parseDate(evidence.expiresAt);

      if (
        evidence.status !== "VALID" ||
        (evidence.expiresAt && !expiry)
      ) {
        authorizationValid = false;

        addFinding(
          findings,
          "AUTHORIZATION_EVIDENCE_INVALID",
          GovernmentHealthSeverity.CRITICAL,
          "Authorization evidence is not in a valid state or has an invalid expiration date.",
          "Review the evidence record with an authorized reviewer.",
          evidence.evidenceId,
        );

        continue;
      }

      if (expiry && expiry < assessedAt) {
        authorizationValid = false;

        addFinding(
          findings,
          "AUTHORIZATION_EVIDENCE_EXPIRED",
          GovernmentHealthSeverity.CRITICAL,
          "Authorization evidence has expired.",
          "Obtain renewed authorization before using the integration.",
          evidence.evidenceId,
        );

        continue;
      }

      if (expiry) {
        const remainingDays = daysUntil(expiry, assessedAt);

        if (
          remainingDays <= this.policy.evidenceExpiryWarningDays
        ) {
          addFinding(
            findings,
            "AUTHORIZATION_EXPIRING",
            GovernmentHealthSeverity.WARNING,
            `Authorization evidence expires within ${remainingDays} days.`,
            "Begin the authorization renewal process.",
            evidence.evidenceId,
          );
        }
      }
    }

    const enabledEndpoints = input.endpoints.filter(
      (endpoint) => endpoint.enabled,
    );

    let endpointAvailability:
      GovernmentHealthReport["endpointAvailability"] = "UNKNOWN";

    if (enabledEndpoints.length > 0) {
      const available = enabledEndpoints.filter(
        (endpoint) => endpoint.availability === "AVAILABLE",
      );

      const unavailable = enabledEndpoints.filter(
        (endpoint) => endpoint.availability === "UNAVAILABLE",
      );

      if (available.length === enabledEndpoints.length) {
        endpointAvailability = "AVAILABLE";
      } else if (unavailable.length === enabledEndpoints.length) {
        endpointAvailability = "UNAVAILABLE";
      } else if (available.length > 0 || unavailable.length > 0) {
        endpointAvailability = "PARTIAL";
      }

      for (const endpoint of enabledEndpoints) {
        if (endpoint.availability === "UNAVAILABLE") {
          addFinding(
            findings,
            "ENDPOINT_UNAVAILABLE",
            endpoint.consecutiveFailures >=
              this.policy.endpointFailureThreshold
              ? GovernmentHealthSeverity.CRITICAL
              : GovernmentHealthSeverity.WARNING,
            "An enabled endpoint is reporting unavailable status.",
            "Investigate connectivity, credentials, provider status, and recent delivery failures.",
            endpoint.endpointId,
          );
        }

        if (
          !Number.isInteger(endpoint.consecutiveFailures) ||
          endpoint.consecutiveFailures < 0
        ) {
          addFinding(
            findings,
            "ENDPOINT_FAILURE_COUNT_INVALID",
            GovernmentHealthSeverity.WARNING,
            "Endpoint failure telemetry contains an invalid counter.",
            "Correct the endpoint monitoring data.",
            endpoint.endpointId,
          );
        }

        const checkedAt = parseDate(endpoint.lastCheckedAt);

        if (!checkedAt) {
          addFinding(
            findings,
            "ENDPOINT_CHECK_MISSING",
            GovernmentHealthSeverity.WARNING,
            "No valid endpoint check timestamp is available.",
            "Run an authorized endpoint health check.",
            endpoint.endpointId,
          );
        }
      }
    }

    let status: GovernmentHealthStatus = GovernmentHealthStatus.HEALTHY;

    if (input.suspended || input.integrationStatus === "SUSPENDED") {
      status = GovernmentHealthStatus.SUSPENDED;
    } else if (
      input.integrationStatus !== "VERIFIED" &&
      input.integrationStatus !== "OPERATIONAL"
    ) {
      status = GovernmentHealthStatus.NOT_VERIFIED;
    } else if (!input.enabled) {
      status = GovernmentHealthStatus.NOT_VERIFIED;
    } else if (!authorizationValid) {
      status = GovernmentHealthStatus.AUTHORIZATION_EXPIRED;
    } else if (endpointAvailability === "UNAVAILABLE") {
      status = GovernmentHealthStatus.UNAVAILABLE;
    } else if (
      !verificationFresh ||
      endpointAvailability === "PARTIAL" ||
      endpointAvailability === "UNKNOWN" ||
      findings.some(
        (finding) =>
          finding.severity === GovernmentHealthSeverity.WARNING,
      )
    ) {
      status = GovernmentHealthStatus.DEGRADED;
    }

    return {
      integrationId: input.integrationId,
      agencyId: input.agencyId,
      status,
      assessedAt: assessedAt.toISOString(),
      verificationFresh,
      authorizationValid,
      endpointAvailability,
      findings,
      outboundTrafficPermitted: false,
    };
  }
}

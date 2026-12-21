
import type { IntegrationStatus } from "./integration-status";

import {
  INTEGRATION_STATUS_METADATA,
  isTerminalIntegrationStatus
} from "./integration-status";

import type { IntegrationEvidence } from "./integration.types";

/**
 * BEAST 3.0 — GitHub Integration Engine
 *
 * Enforces permitted integration lifecycle transitions.
 *
 * Promotion to OPERATIONAL requires documented authorization,
 * security/privacy approval, technical verification, and
 * production approval evidence.
 */

export interface IntegrationTransitionContext {
  currentStatus: IntegrationStatus;
  requestedStatus: IntegrationStatus;
  evidence: IntegrationEvidence[];
  outboundTrafficRequested?: boolean;
}

export interface TransitionValidationResult {
  allowed: boolean;
  errors: string[];
  warnings: string[];
}

const ALLOWED_TRANSITIONS: Record<
  IntegrationStatus,
  readonly IntegrationStatus[]
> = {
  PLANNED: [
    "RESEARCHING",
    "SUSPENDED",
    "RETIRED"
  ],

  RESEARCHING: [
    "PLANNED",
    "ACCESS_REQUESTED",
    "SUSPENDED",
    "RETIRED"
  ],

  ACCESS_REQUESTED: [
    "RESEARCHING",
    "AGREEMENT_PENDING",
    "CONFIGURED",
    "SUSPENDED",
    "RETIRED"
  ],

  AGREEMENT_PENDING: [
    "ACCESS_REQUESTED",
    "CONFIGURED",
    "SUSPENDED",
    "RETIRED"
  ],

  CONFIGURED: [
    "TESTING",
    "SUSPENDED",
    "RETIRED"
  ],

  TESTING: [
    "CONFIGURED",
    "VERIFIED",
    "SUSPENDED",
    "RETIRED"
  ],

  VERIFIED: [
    "TESTING",
    "OPERATIONAL",
    "SUSPENDED",
    "RETIRED"
  ],

  OPERATIONAL: [
    "DEGRADED",
    "SUSPENDED",
    "RETIRED"
  ],

  DEGRADED: [
    "TESTING",
    "VERIFIED",
    "OPERATIONAL",
    "SUSPENDED",
    "RETIRED"
  ],

  SUSPENDED: [
    "RESEARCHING",
    "CONFIGURED",
    "TESTING",
    "RETIRED"
  ],

  RETIRED: []
};

const REQUIRED_EVIDENCE_FOR_OPERATIONAL = [
  "AUTHORIZATION",
  "SECURITY_REVIEW",
  "PRIVACY_REVIEW",
  "TEST_REPORT",
  "PRODUCTION_APPROVAL",
  "VERIFICATION_REPORT"
] as const;

function findValidEvidence(
  evidence: IntegrationEvidence[],
  requiredType: string
): IntegrationEvidence | undefined {
  const now = Date.now();

  return evidence.find((item) => {
    if (item.type !== requiredType) {
      return false;
    }

    if (!item.reference.trim() || !item.verifiedAt || !item.verifiedBy) {
      return false;
    }

    if (item.expiresAt && Date.parse(item.expiresAt) <= now) {
      return false;
    }

    return true;
  });
}

function validateOperationalEvidence(
  evidence: IntegrationEvidence[]
): string[] {
  const errors: string[] = [];

  for (const requiredType of REQUIRED_EVIDENCE_FOR_OPERATIONAL) {
    const validEvidence = findValidEvidence(
      evidence,
      requiredType
    );

    if (!validEvidence) {
      errors.push(
        `Operational promotion requires verified ${requiredType} evidence.`
      );
    }
  }

  return errors;
}

export function validateIntegrationTransition(
  context: IntegrationTransitionContext
): TransitionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const {
    currentStatus,
    requestedStatus,
    evidence,
    outboundTrafficRequested = false
  } = context;

  if (currentStatus === requestedStatus) {
    errors.push("Requested status is already the current status.");
  }

  if (isTerminalIntegrationStatus(currentStatus)) {
    errors.push("Retired integrations cannot be reactivated.");
  }

  if (
    !ALLOWED_TRANSITIONS[currentStatus].includes(requestedStatus)
  ) {
    errors.push(
      `Transition from ${currentStatus} to ${requestedStatus} is not permitted.`
    );
  }

  if (requestedStatus === "OPERATIONAL") {
    errors.push(
      ...validateOperationalEvidence(evidence)
    );
  }

  if (
    outboundTrafficRequested &&
    !INTEGRATION_STATUS_METADATA[requestedStatus].permitsOutboundTraffic
  ) {
    errors.push(
      `Outbound traffic is prohibited while integration status is ${requestedStatus}.`
    );
  }

  if (requestedStatus === "SUSPENDED") {
    warnings.push(
      "All queued outbound operations must be paused or safely cancelled."
    );
  }

  if (requestedStatus === "RETIRED") {
    warnings.push(
      "Credentials, webhook subscriptions, schedules, and stored integration data require controlled decommissioning."
    );
  }

  if (requestedStatus === "DEGRADED") {
    warnings.push(
      "Outbound traffic should be restricted until health and safety checks pass."
    );
  }

  return {
    allowed: errors.length === 0,
    errors,
    warnings
  };
}

export function getAllowedIntegrationTransitions(
  currentStatus: IntegrationStatus
): readonly IntegrationStatus[] {
  return ALLOWED_TRANSITIONS[currentStatus];
}

export function isProductionEligible(
  status: IntegrationStatus,
  evidence: IntegrationEvidence[]
): boolean {
  return (
    status === "OPERATIONAL" &&
    validateOperationalEvidence(evidence).length === 0
  );
}

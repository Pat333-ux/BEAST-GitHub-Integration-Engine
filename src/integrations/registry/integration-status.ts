
/**
 * BEAST 3.0 — GitHub Integration Engine
 *
 * Canonical lifecycle statuses for external integrations.
 *
 * A status describes the verified administrative and technical
 * state of an integration. It must never imply agency approval
 * or access that has not been documented.
 */

export const INTEGRATION_STATUSES = [
  "PLANNED",
  "RESEARCHING",
  "ACCESS_REQUESTED",
  "AGREEMENT_PENDING",
  "CONFIGURED",
  "TESTING",
  "VERIFIED",
  "OPERATIONAL",
  "DEGRADED",
  "SUSPENDED",
  "RETIRED"
] as const;

export type IntegrationStatus =
  (typeof INTEGRATION_STATUSES)[number];

export const TERMINAL_INTEGRATION_STATUSES = [
  "RETIRED"
] as const satisfies readonly IntegrationStatus[];

export const ACTIVE_INTEGRATION_STATUSES = [
  "CONFIGURED",
  "TESTING",
  "VERIFIED",
  "OPERATIONAL",
  "DEGRADED"
] as const satisfies readonly IntegrationStatus[];

export interface IntegrationStatusMetadata {
  description: string;
  permitsOutboundTraffic: boolean;
  requiresApprovalEvidence: boolean;
  requiresVerificationEvidence: boolean;
}

export const INTEGRATION_STATUS_METADATA: Record<
  IntegrationStatus,
  IntegrationStatusMetadata
> = {
  PLANNED: {
    description: "Integration identified but not yet researched.",
    permitsOutboundTraffic: false,
    requiresApprovalEvidence: false,
    requiresVerificationEvidence: false
  },

  RESEARCHING: {
    description: "Technical interfaces and authorization requirements are being researched.",
    permitsOutboundTraffic: false,
    requiresApprovalEvidence: false,
    requiresVerificationEvidence: false
  },

  ACCESS_REQUESTED: {
    description: "A formal access request has been submitted and is awaiting a documented response.",
    permitsOutboundTraffic: false,
    requiresApprovalEvidence: false,
    requiresVerificationEvidence: false
  },

  AGREEMENT_PENDING: {
    description: "Required legal, contractual, privacy, or security agreements are pending.",
    permitsOutboundTraffic: false,
    requiresApprovalEvidence: false,
    requiresVerificationEvidence: false
  },

  CONFIGURED: {
    description: "Configuration and credentials have been entered through approved secure channels.",
    permitsOutboundTraffic: false,
    requiresApprovalEvidence: true,
    requiresVerificationEvidence: false
  },

  TESTING: {
    description: "The integration is undergoing controlled testing.",
    permitsOutboundTraffic: false,
    requiresApprovalEvidence: true,
    requiresVerificationEvidence: false
  },

  VERIFIED: {
    description: "Required technical, security, and authorization checks have passed.",
    permitsOutboundTraffic: false,
    requiresApprovalEvidence: true,
    requiresVerificationEvidence: true
  },

  OPERATIONAL: {
    description: "The integration has completed approval and verification and is authorized for its defined production scope.",
    permitsOutboundTraffic: true,
    requiresApprovalEvidence: true,
    requiresVerificationEvidence: true
  },

  DEGRADED: {
    description: "An operational integration is experiencing a failure or reduced service.",
    permitsOutboundTraffic: false,
    requiresApprovalEvidence: true,
    requiresVerificationEvidence: true
  },

  SUSPENDED: {
    description: "Integration activity has been stopped pending review or remediation.",
    permitsOutboundTraffic: false,
    requiresApprovalEvidence: false,
    requiresVerificationEvidence: false
  },

  RETIRED: {
    description: "Integration has been permanently decommissioned.",
    permitsOutboundTraffic: false,
    requiresApprovalEvidence: false,
    requiresVerificationEvidence: false
  }
};

export function isIntegrationStatus(
  value: string
): value is IntegrationStatus {
  return (INTEGRATION_STATUSES as readonly string[]).includes(value);
}

export function canPermitOutboundTraffic(
  status: IntegrationStatus
): boolean {
  return INTEGRATION_STATUS_METADATA[status].permitsOutboundTraffic;
}

export function isTerminalIntegrationStatus(
  status: IntegrationStatus
): boolean {
  return (TERMINAL_INTEGRATION_STATUSES as readonly IntegrationStatus[])
    .includes(status);
}

export function isActiveIntegrationStatus(
  status: IntegrationStatus
): boolean {
  return (ACTIVE_INTEGRATION_STATUSES as readonly IntegrationStatus[])
    .includes(status);
}

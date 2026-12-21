
import {
  AuthAuditEvent,
  AuthAuditRepository
} from "./auth.types";

import { randomUUID } from "node:crypto";

export type AuthenticationAuditAction =
  | "AUTHENTICATION_SUCCEEDED"
  | "AUTHENTICATION_FAILED"
  | "TOKEN_VALIDATION_FAILED"
  | "CREDENTIAL_REGISTERED"
  | "CREDENTIAL_REVOKED"
  | "PROVIDER_REGISTERED"
  | "PROVIDER_ENABLED"
  | "PROVIDER_DISABLED"
  | "PROVIDER_REPLACED"
  | "PRINCIPAL_DISABLED"
  | "SECURITY_CONFIGURATION_CHANGED";

export interface AuthenticationAuditInput {
  action: AuthenticationAuditAction;
  outcome: "SUCCESS" | "FAILURE" | "BLOCKED";
  actorId?: string;
  principalId?: string;
  credentialId?: string;
  providerType?: string;
  requestId?: string;
  environment: string;
  occurredAt?: string;
  reasonCode?: string;
  sourceIpHash?: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface AuthenticationAuditServiceConfig {
  enabled: boolean;
  failClosed: boolean;
  maxMetadataEntries: number;
}

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|authorization|cookie|credentialvalue|privatekey|apikey|rawbody/i;

const SAFE_REASON_PATTERN = /^[A-Z0-9_.-]{1,80}$/;

function sanitizeMetadata(
  metadata: AuthenticationAuditInput["metadata"],
  maxEntries: number
): Record<string, string | number | boolean | null> {
  if (!metadata) {
    return {};
  }

  const result: Record<
    string,
    string | number | boolean | null
  > = {};

  for (const [key, value] of Object.entries(metadata).slice(
    0,
    maxEntries
  )) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      continue;
    }

    if (
      typeof value === "string" &&
      value.length > 200
    ) {
      result[key] = value.slice(0, 200);
      continue;
    }

    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      result[key] = value;
    }
  }

  return result;
}

export class AuthAuditService {
  constructor(
    private readonly repository: AuthAuditRepository,
    private readonly config: AuthenticationAuditServiceConfig
  ) {}

  async record(
    input: AuthenticationAuditInput
  ): Promise<void> {
    if (!this.config.enabled) {
      if (this.config.failClosed) {
        throw new Error(
          "Authentication audit recording is disabled."
        );
      }

      return;
    }

    if (
      !Number.isInteger(this.config.maxMetadataEntries) ||
      this.config.maxMetadataEntries < 0 ||
      this.config.maxMetadataEntries > 100
    ) {
      throw new Error(
        "Invalid authentication audit configuration."
      );
    }

    const occurredAt = input.occurredAt ?? new Date().toISOString();

    if (Number.isNaN(new Date(occurredAt).getTime())) {
      throw new Error("Invalid audit event timestamp.");
    }

    const reasonCode = input.reasonCode
      ? SAFE_REASON_PATTERN.test(input.reasonCode)
        ? input.reasonCode
        : "UNSAFE_REASON_CODE"
      : undefined;

    const event: AuthAuditEvent = {
      id: randomUUID(),
      eventType: input.action,
      outcome: input.outcome,
      actorId: input.actorId,
      principalId: input.principalId,
      credentialId: input.credentialId,
      requestId: input.requestId,
      environment: input.environment,
      occurredAt,
      reasonCode,
      metadata: sanitizeMetadata(
        input.metadata,
        this.config.maxMetadataEntries
      )
    };

    try {
      await this.repository.create(event);
    } catch {
      if (this.config.failClosed) {
        throw new Error(
          "Authentication audit persistence failed."
        );
      }

      // A non-fail-closed audit failure must be surfaced by
      // operational monitoring in the repository implementation.
    }
  }
}

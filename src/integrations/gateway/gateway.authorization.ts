
import {
  GatewayAuthorizationDecision,
  GatewayEnvironment,
  GatewayPrincipal,
  GatewayRouteDefinition
} from "./gateway.types";

export interface GatewayAuthorizationContext {
  principal: GatewayPrincipal;
  route: GatewayRouteDefinition;
  environment: GatewayEnvironment;
  requestedAt?: Date;
}

export interface GatewayAuthorizationPolicy {
  allowInternalPrincipals: boolean;
  allowExternalPrincipals: boolean;
  requireIntegrationBinding: boolean;
  requireExplicitPermissions: boolean;
  allowDevelopmentBypass: boolean;
}

export interface GatewayAuthorizationAudit {
  principalId: string;
  integrationId?: string;
  routeId: string;
  decision: "ALLOW" | "DENY";
  reason: string;
  timestamp: string;
}

export interface GatewayAuthorizationAuditSink {
  record(event: GatewayAuthorizationAudit): Promise<void>;
}

export class GatewayAuthorizationError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "INVALID_PRINCIPAL"
      | "PRINCIPAL_EXPIRED"
      | "ENVIRONMENT_RESTRICTED"
      | "INTEGRATION_BINDING_REQUIRED"
      | "PERMISSION_DENIED"
      | "AUTHORIZATION_AUDIT_FAILED"
  ) {
    super(message);
    this.name = "GatewayAuthorizationError";
  }
}

const DEFAULT_POLICY: GatewayAuthorizationPolicy = {
  allowInternalPrincipals: true,
  allowExternalPrincipals: true,
  requireIntegrationBinding: true,
  requireExplicitPermissions: true,
  allowDevelopmentBypass: false
};

export class GatewayAuthorizationService {
  constructor(
    private readonly audit: GatewayAuthorizationAuditSink,
    private readonly policy: GatewayAuthorizationPolicy =
      DEFAULT_POLICY
  ) {}

  async authorize(
    context: GatewayAuthorizationContext
  ): Promise<GatewayAuthorizationDecision> {
    const requestedAt =
      context.requestedAt ?? new Date();

    const principal = context.principal;
    const route = context.route;

    let decision: GatewayAuthorizationDecision;

    try {
      this.validatePrincipal(principal, requestedAt);
      this.validateEnvironment(context);
      this.validateIntegrationBinding(context);
      this.validatePermissions(context);

      decision = {
        allowed: true,
        reason: "All gateway authorization checks passed."
      };

      await this.writeAudit(context, "ALLOW", decision.reason);

      return decision;
    } catch (error) {
      const reason =
        error instanceof Error
          ? error.message
          : "Authorization denied.";

      decision = {
        allowed: false,
        reason
      };

      try {
        await this.writeAudit(context, "DENY", reason);
      } catch {
        throw new GatewayAuthorizationError(
          "Authorization audit could not be recorded; request denied.",
          "AUTHORIZATION_AUDIT_FAILED"
        );
      }

      return decision;
    }
  }

  private validatePrincipal(
    principal: GatewayPrincipal,
    requestedAt: Date
  ): void {
    if (
      !principal ||
      !principal.id ||
      !principal.type
    ) {
      throw new GatewayAuthorizationError(
        "Authenticated principal is missing required identity fields.",
        "INVALID_PRINCIPAL"
      );
    }

    if (
      principal.expiresAt &&
      new Date(principal.expiresAt).getTime() <=
        requestedAt.getTime()
    ) {
      throw new GatewayAuthorizationError(
        "Principal credentials have expired.",
        "PRINCIPAL_EXPIRED"
      );
    }

    if (
      principal.authenticatedAt &&
      new Date(principal.authenticatedAt).getTime() >
        requestedAt.getTime()
    ) {
      throw new GatewayAuthorizationError(
        "Principal authentication timestamp is invalid.",
        "INVALID_PRINCIPAL"
      );
    }
  }

  private validateEnvironment(
    context: GatewayAuthorizationContext
  ): void {
    const { principal, route, environment } = context;

    if (
      principal.type === "EXTERNAL_SYSTEM" &&
      !this.policy.allowExternalPrincipals
    ) {
      throw new GatewayAuthorizationError(
        "External system principals are disabled.",
        "ENVIRONMENT_RESTRICTED"
      );
    }

    if (
      principal.type === "INTERNAL_USER" &&
      !this.policy.allowInternalPrincipals
    ) {
      throw new GatewayAuthorizationError(
        "Internal user principals are disabled.",
        "ENVIRONMENT_RESTRICTED"
      );
    }

    if (
      route.source === "EXTERNAL" &&
      environment !== "PRODUCTION"
    ) {
      throw new GatewayAuthorizationError(
        "External routes are not permitted in this environment.",
        "ENVIRONMENT_RESTRICTED"
      );
    }

    if (
      environment === "PRODUCTION" &&
      this.policy.allowDevelopmentBypass
    ) {
      throw new GatewayAuthorizationError(
        "Development authorization bypass is prohibited in production.",
        "ENVIRONMENT_RESTRICTED"
      );
    }
  }

  private validateIntegrationBinding(
    context: GatewayAuthorizationContext
  ): void {
    const { principal, route } = context;

    if (
      principal.type !== "EXTERNAL_SYSTEM" ||
      !this.policy.requireIntegrationBinding
    ) {
      return;
    }

    if (
      !principal.integrationId ||
      !route.integrationId ||
      principal.integrationId !== route.integrationId
    ) {
      throw new GatewayAuthorizationError(
        "External principal is not bound to this integration route.",
        "INTEGRATION_BINDING_REQUIRED"
      );
    }
  }

  private validatePermissions(
    context: GatewayAuthorizationContext
  ): void {
    const { principal, route } = context;

    const required = route.requiredPermissions ?? [];
    const granted = principal.permissions ?? [];

    if (
      required.length > 0 &&
      !this.policy.requireExplicitPermissions
    ) {
      return;
    }

    const missing = required.filter(
      permission => !granted.includes(permission)
    );

    if (missing.length > 0) {
      throw new GatewayAuthorizationError(
        `Principal lacks required permissions: ${missing.join(", ")}.`,
        "PERMISSION_DENIED"
      );
    }

    if (
      principal.type === "EXTERNAL_SYSTEM" &&
      required.length === 0
    ) {
      throw new GatewayAuthorizationError(
        "External routes must declare explicit permissions.",
        "PERMISSION_DENIED"
      );
    }
  }

  private async writeAudit(
    context: GatewayAuthorizationContext,
    decision: "ALLOW" | "DENY",
    reason: string
  ): Promise<void> {
    await this.audit.record({
      principalId: context.principal.id,
      integrationId: context.principal.integrationId,
      routeId: context.route.id,
      decision,
      reason,
      timestamp: new Date().toISOString()
    });
  }
}

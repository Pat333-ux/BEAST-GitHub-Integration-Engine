
/**
 * BEAST 3.0 — External Integration API Gateway
 *
 * Defines the shared contracts for gateway requests,
 * routing, authorization, rate limiting, and responses.
 *
 * This file defines types only. It does not grant external
 * system access or authorize government data exchange.
 */

export type GatewayEnvironment =
  | "development"
  | "test"
  | "staging"
  | "production";

export type GatewayRequestMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE";

export type GatewayRequestSource =
  | "INTERNAL_BEAST_SERVICE"
  | "AUTHORIZED_EXTERNAL_SYSTEM"
  | "STAFF_PORTAL"
  | "SYSTEM_WORKER";

export type GatewayAuthenticationMethod =
  | "JWT"
  | "API_KEY"
  | "MUTUAL_TLS"
  | "SERVICE_IDENTITY"
  | "SESSION";

export type GatewayDataClassification =
  | "PUBLIC"
  | "INTERNAL"
  | "CONFIDENTIAL"
  | "RESTRICTED";

export type GatewayRequestContext = {
  requestId: string;
  correlationId: string;
  timestamp: string;
  environment: GatewayEnvironment;
  source: GatewayRequestSource;
  method: GatewayRequestMethod;
  path: string;
  clientIp?: string;
  userAgent?: string;
};

export type GatewayAuthenticatedPrincipal = {
  principalId: string;
  principalType:
    | "USER"
    | "SERVICE"
    | "EXTERNAL_SYSTEM"
    | "STAFF";

  authenticationMethod: GatewayAuthenticationMethod;

  integrationId?: string;

  roles: string[];
  permissions: string[];

  authenticatedAt: string;
  expiresAt?: string;

  authorizationReference?: string;
};

export type GatewayRouteDefinition = {
  id: string;
  name: string;
  method: GatewayRequestMethod;
  pathPattern: string;

  integrationId?: string;

  requiredPermissions: string[];

  allowedSources: GatewayRequestSource[];

  maximumRequestBytes: number;

  timeoutMs: number;

  enabled: boolean;

  classification: GatewayDataClassification;

  rateLimitPolicyId?: string;
};

export type GatewayRouteMatch = {
  route: GatewayRouteDefinition;
  pathParameters: Record<string, string>;
};

export type GatewayRequest = {
  context: GatewayRequestContext;

  headers: Record<string, string | string[] | undefined>;

  query: Record<
    string,
    string | string[] | undefined
  >;

  pathParameters: Record<string, string>;

  body?: unknown;

  rawBody?: Uint8Array;

  principal?: GatewayAuthenticatedPrincipal;
};

export type GatewayResponse = {
  requestId: string;
  correlationId: string;

  statusCode: number;

  headers: Record<string, string>;

  body?: unknown;

  durationMs: number;

  completedAt: string;
};

export type GatewayErrorCode =
  | "INVALID_REQUEST"
  | "ROUTE_NOT_FOUND"
  | "METHOD_NOT_ALLOWED"
  | "AUTHENTICATION_REQUIRED"
  | "AUTHENTICATION_FAILED"
  | "AUTHORIZATION_DENIED"
  | "INTEGRATION_NOT_OPERATIONAL"
  | "RATE_LIMIT_EXCEEDED"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_CONTENT_TYPE"
  | "REQUEST_TIMEOUT"
  | "UPSTREAM_UNAVAILABLE"
  | "UPSTREAM_FAILURE"
  | "INTERNAL_GATEWAY_ERROR";

export type GatewayErrorResponse = {
  error: {
    code: GatewayErrorCode;
    message: string;
    requestId: string;
    correlationId: string;
    retryable: boolean;
  };
};

export type GatewayRateLimitPolicy = {
  id: string;
  name: string;

  maximumRequests: number;

  windowSeconds: number;

  burstLimit: number;

  keyStrategy:
    | "PRINCIPAL"
    | "INTEGRATION"
    | "IP_ADDRESS"
    | "ROUTE";

  enabled: boolean;
};

export type GatewayRateLimitDecision = {
  allowed: boolean;

  limit: number;

  remaining: number;

  resetAt: string;

  retryAfterSeconds?: number;
};

export type GatewayAuthorizationDecision = {
  allowed: boolean;

  principalId: string;

  requiredPermissions: string[];

  missingPermissions: string[];

  reasonCode?: string;

  authorizationReference?: string;
};

export type GatewayIntegrationHealth = {
  integrationId: string;

  status:
    | "OPERATIONAL"
    | "DEGRADED"
    | "SUSPENDED"
    | "UNAVAILABLE"
    | "NOT_CONFIGURED";

  checkedAt: string;

  outboundEnabled: boolean;

  inboundEnabled: boolean;

  lastSuccessfulCheck?: string;

  failureCode?: string;
};

export type GatewayUpstreamRequest = {
  integrationId: string;

  method: GatewayRequestMethod;

  path: string;

  headers: Record<string, string>;

  body?: Uint8Array;

  timeoutMs: number;

  correlationId: string;
};

export type GatewayUpstreamResponse = {
  statusCode: number;

  headers: Record<string, string>;

  body: Uint8Array;

  durationMs: number;
};

export type GatewayAuditEvent = {
  eventId: string;

  requestId: string;

  correlationId: string;

  actorId?: string;

  integrationId?: string;

  routeId?: string;

  action: string;

  outcome:
    | "SUCCESS"
    | "DENIED"
    | "FAILED";

  reasonCode?: string;

  classification: GatewayDataClassification;

  occurredAt: string;
};

export type GatewayRequestHandler = (
  request: GatewayRequest
) => Promise<GatewayResponse>;

export type GatewayRouteHandler = {
  route: GatewayRouteDefinition;
  handler: GatewayRequestHandler;
};

export type GatewayMiddlewareResult =
  | {
      allowed: true;
      request: GatewayRequest;
    }
  | {
      allowed: false;
      response: GatewayErrorResponse;
      statusCode: number;
    };

export interface GatewayAuthenticationProvider {
  authenticate(
    request: GatewayRequest
  ): Promise<GatewayAuthenticatedPrincipal | null>;
}

export interface GatewayAuthorizationProvider {
  authorize(input: {
    principal: GatewayAuthenticatedPrincipal;
    route: GatewayRouteDefinition;
    request: GatewayRequest;
  }): Promise<GatewayAuthorizationDecision>;
}

export interface GatewayRateLimiter {
  check(input: {
    policy: GatewayRateLimitPolicy;
    principal?: GatewayAuthenticatedPrincipal;
    request: GatewayRequest;
  }): Promise<GatewayRateLimitDecision>;
}

export interface GatewayRouteRegistry {
  findMatchingRoute(input: {
    method: GatewayRequestMethod;
    path: string;
  }): Promise<GatewayRouteMatch | null>;
}

export interface GatewayIntegrationHealthProvider {
  getHealth(
    integrationId: string
  ): Promise<GatewayIntegrationHealth | null>;
}

export interface GatewayAuditWriter {
  write(
    event: GatewayAuditEvent
  ): Promise<void>;
}

export interface GatewayUpstreamTransport {
  send(
    request: GatewayUpstreamRequest
  ): Promise<GatewayUpstreamResponse>;
}


import {
  GatewayPrincipal,
  GatewayRateLimitDecision,
  GatewayRateLimitPolicy
} from "./gateway.types";

export interface GatewayRateLimitRequest {
  principal: GatewayPrincipal;
  routeId: string;
  clientAddress?: string;
  requestedAt?: Date;
}

export interface GatewayRateLimitStore {
  increment(
    key: string,
    windowMs: number,
    now: number
  ): Promise<{
    count: number;
    resetAt: number;
  }>;

  isBlocked?(
    key: string,
    now: number
  ): Promise<boolean>;
}

export interface GatewayRateLimitResult
  extends GatewayRateLimitDecision {
  key: string;
  limit: number;
  remaining: number;
  resetAt: string;
}

export class GatewayRateLimitError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "INVALID_POLICY"
      | "INVALID_REQUEST"
      | "RATE_LIMIT_STORE_FAILURE"
  ) {
    super(message);
    this.name = "GatewayRateLimitError";
  }
}

const DEFAULT_POLICY: GatewayRateLimitPolicy = {
  enabled: true,
  windowMs: 60_000,
  maxRequests: 120,
  burstLimit: 30
};

function validatePolicy(
  policy: GatewayRateLimitPolicy
): void {
  if (
    !Number.isInteger(policy.windowMs) ||
    policy.windowMs < 1_000 ||
    policy.windowMs > 86_400_000
  ) {
    throw new GatewayRateLimitError(
      "Rate limit window must be between 1 second and 24 hours.",
      "INVALID_POLICY"
    );
  }

  if (
    !Number.isInteger(policy.maxRequests) ||
    policy.maxRequests < 1 ||
    policy.maxRequests > 1_000_000
  ) {
    throw new GatewayRateLimitError(
      "Maximum request count is invalid.",
      "INVALID_POLICY"
    );
  }

  if (
    !Number.isInteger(policy.burstLimit) ||
    policy.burstLimit < 1 ||
    policy.burstLimit > policy.maxRequests
  ) {
    throw new GatewayRateLimitError(
      "Burst limit must be between 1 and the maximum request count.",
      "INVALID_POLICY"
    );
  }
}

function createRateLimitKey(
  request: GatewayRateLimitRequest
): string {
  const principalId = request.principal.id;

  if (!principalId || !request.routeId) {
    throw new GatewayRateLimitError(
      "Rate limiting requires a principal ID and route ID.",
      "INVALID_REQUEST"
    );
  }

  return [
    "gateway",
    request.principal.type,
    principalId,
    request.routeId
  ].join(":");
}

export class GatewayRateLimiter {
  constructor(
    private readonly store: GatewayRateLimitStore,
    private readonly defaultPolicy: GatewayRateLimitPolicy =
      DEFAULT_POLICY
  ) {
    validatePolicy(defaultPolicy);
  }

  async check(
    request: GatewayRateLimitRequest,
    overridePolicy?: GatewayRateLimitPolicy
  ): Promise<GatewayRateLimitResult> {
    const policy = overridePolicy ?? this.defaultPolicy;

    validatePolicy(policy);

    const key = createRateLimitKey(request);
    const now = (
      request.requestedAt ?? new Date()
    ).getTime();

    if (!Number.isFinite(now)) {
      throw new GatewayRateLimitError(
        "Request timestamp is invalid.",
        "INVALID_REQUEST"
      );
    }

    if (!policy.enabled) {
      return {
        allowed: true,
        key,
        limit: policy.maxRequests,
        remaining: policy.maxRequests,
        resetAt: new Date(now + policy.windowMs).toISOString(),
        retryAfterSeconds: 0
      };
    }

    try {
      if (
        this.store.isBlocked &&
        await this.store.isBlocked(key, now)
      ) {
        return {
          allowed: false,
          key,
          limit: policy.maxRequests,
          remaining: 0,
          resetAt: new Date(now + policy.windowMs).toISOString(),
          retryAfterSeconds: Math.ceil(
            policy.windowMs / 1000
          )
        };
      }

      const result = await this.store.increment(
        key,
        policy.windowMs,
        now
      );

      const allowed =
        result.count <= policy.maxRequests;

      const remaining = Math.max(
        0,
        policy.maxRequests - result.count
      );

      const retryAfterSeconds = allowed
        ? 0
        : Math.max(
            1,
            Math.ceil(
              (result.resetAt - now) / 1000
            )
          );

      return {
        allowed,
        key,
        limit: policy.maxRequests,
        remaining,
        resetAt: new Date(result.resetAt).toISOString(),
        retryAfterSeconds
      };
    } catch (error) {
      if (error instanceof GatewayRateLimitError) {
        throw error;
      }

      // Fail closed: if the shared rate-limit store is unavailable,
      // the gateway must not silently bypass traffic controls.
      throw new GatewayRateLimitError(
        "Rate-limit storage is unavailable; request denied.",
        "RATE_LIMIT_STORE_FAILURE"
      );
    }
  }
}

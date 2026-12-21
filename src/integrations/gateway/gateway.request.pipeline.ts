
import {
  GatewayHttpMethod,
  GatewayPrincipal,
  GatewayRequest,
  GatewayResponse
} from "./gateway.types";

import {
  GatewayRouteMatch,
  GatewayRouteMatcher
} from "./gateway.route.matcher";

import {
  GatewayAuthorizationService
} from "./gateway.authorization";

import {
  GatewayRateLimiter
} from "./gateway.rate-limiter";

export interface GatewayPipelineRequest extends GatewayRequest {
  principal: GatewayPrincipal;
  receivedAt?: Date;
  requestId: string;
}

export interface GatewayPipelineContext {
  request: GatewayPipelineRequest;
  routeMatch: GatewayRouteMatch;
  startedAt: string;
}

export interface GatewayPipelineHandler {
  execute(
    context: GatewayPipelineContext
  ): Promise<GatewayResponse>;
}

export interface GatewayPipelineDependencies {
  matcher: GatewayRouteMatcher;
  authorization: GatewayAuthorizationService;
  rateLimiter: GatewayRateLimiter;
  handler: GatewayPipelineHandler;
}

export class GatewayPipelineError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code:
      | "INVALID_REQUEST"
      | "ROUTE_NOT_FOUND"
      | "AUTHORIZATION_DENIED"
      | "RATE_LIMITED"
      | "INTERNAL_GATEWAY_ERROR"
  ) {
    super(message);
    this.name = "GatewayPipelineError";
  }
}

function validateRequest(
  request: GatewayPipelineRequest
): void {
  if (
    !request.requestId ||
    !request.path ||
    !request.method ||
    !request.principal
  ) {
    throw new GatewayPipelineError(
      "Gateway request is missing required fields.",
      400,
      "INVALID_REQUEST"
    );
  }

  if (
    request.path.length > 2_048 ||
    !request.path.startsWith("/")
  ) {
    throw new GatewayPipelineError(
      "Gateway request path is invalid.",
      400,
      "INVALID_REQUEST"
    );
  }

  if (
    !Number.isFinite(
      new Date(request.receivedAt ?? new Date()).getTime()
    )
  ) {
    throw new GatewayPipelineError(
      "Gateway request timestamp is invalid.",
      400,
      "INVALID_REQUEST"
    );
  }
}

function createErrorResponse(
  statusCode: number,
  code: string,
  message: string,
  requestId: string
): GatewayResponse {
  return {
    statusCode,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-request-id": requestId
    },
    body: {
      error: {
        code,
        message,
        requestId
      }
    }
  };
}

export class GatewayRequestPipeline {
  constructor(
    private readonly dependencies: GatewayPipelineDependencies
  ) {}

  async execute(
    request: GatewayPipelineRequest
  ): Promise<GatewayResponse> {
    try {
      validateRequest(request);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Invalid request.";

      return createErrorResponse(
        400,
        "INVALID_REQUEST",
        message,
        request.requestId || "unknown"
      );
    }

    const routeMatch = this.dependencies.matcher.match(
      request.method as GatewayHttpMethod,
      request.path
    );

    if (!routeMatch) {
      return createErrorResponse(
        404,
        "ROUTE_NOT_FOUND",
        "No enabled API route matches this request.",
        request.requestId
      );
    }

    const route = routeMatch.registration.route;

    const authorization = await this.dependencies.authorization.authorize({
      principal: request.principal,
      route,
      environment: route.environment
    });

    if (!authorization.allowed) {
      return createErrorResponse(
        403,
        "AUTHORIZATION_DENIED",
        "The authenticated principal is not authorized for this route.",
        request.requestId
      );
    }

    let rateLimit;

    try {
      rateLimit = await this.dependencies.rateLimiter.check({
        principal: request.principal,
        routeId: route.id,
        requestedAt: request.receivedAt
      });
    } catch {
      return createErrorResponse(
        503,
        "RATE_LIMIT_SERVICE_UNAVAILABLE",
        "Request traffic controls are temporarily unavailable.",
        request.requestId
      );
    }

    if (!rateLimit.allowed) {
      return {
        ...createErrorResponse(
          429,
          "RATE_LIMITED",
          "Request limit exceeded. Retry after the indicated interval.",
          request.requestId
        ),
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
          "x-request-id": request.requestId,
          "retry-after": String(rateLimit.retryAfterSeconds),
          "x-ratelimit-limit": String(rateLimit.limit),
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": rateLimit.resetAt
        }
      };
    }

    const context: GatewayPipelineContext = {
      request,
      routeMatch,
      startedAt: new Date().toISOString()
    };

    try {
      const response =
        await this.dependencies.handler.execute(context);

      return {
        ...response,
        headers: {
          ...response.headers,
          "x-request-id": request.requestId,
          "x-ratelimit-limit": String(rateLimit.limit),
          "x-ratelimit-remaining": String(rateLimit.remaining),
          "x-ratelimit-reset": rateLimit.resetAt
        }
      };
    } catch {
      return createErrorResponse(
        500,
        "INTERNAL_GATEWAY_ERROR",
        "The gateway could not complete the request.",
        request.requestId
      );
    }
  }
}

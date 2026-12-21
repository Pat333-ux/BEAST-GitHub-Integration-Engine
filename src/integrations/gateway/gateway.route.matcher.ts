
import {
  GatewayHttpMethod,
  GatewayRequest
} from "./gateway.types";

import {
  GatewayRouteRegistration,
  GatewayRouteRegistry
} from "./gateway.route.registry";

export interface GatewayRouteMatch {
  registration: GatewayRouteRegistration;
  pathParameters: Record<string, string>;
}

export class GatewayRouteMatcherError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "INVALID_REQUEST_PATH"
      | "INVALID_ROUTE_PATTERN"
      | "AMBIGUOUS_ROUTE"
  ) {
    super(message);
    this.name = "GatewayRouteMatcherError";
  }
}

function decodeSegment(segment: string): string {
  try {
    const decoded = decodeURIComponent(segment);

    if (
      decoded.includes("/") ||
      decoded.includes("\\") ||
      decoded.includes("\0") ||
      decoded === "." ||
      decoded === ".."
    ) {
      throw new Error("Unsafe path segment.");
    }

    return decoded;
  } catch {
    throw new GatewayRouteMatcherError(
      "Request path contains an invalid or unsafe encoded segment.",
      "INVALID_REQUEST_PATH"
    );
  }
}

function splitPath(path: string): string[] {
  if (
    !path.startsWith("/") ||
    path.includes("\\") ||
    path.includes("\0") ||
    path.includes("#")
  ) {
    throw new GatewayRouteMatcherError(
      "Request path is invalid.",
      "INVALID_REQUEST_PATH"
    );
  }

  const normalized =
    path.length > 1
      ? path.replace(/\/+$/, "")
      : "/";

  if (normalized === "/") {
    return [];
  }

  return normalized
    .slice(1)
    .split("/")
    .map(decodeSegment);
}

function matchPattern(
  pattern: string,
  requestPath: string
): Record<string, string> | null {
  const routeSegments = splitPath(pattern);
  const requestSegments = splitPath(requestPath);

  if (routeSegments.length !== requestSegments.length) {
    return null;
  }

  const parameters: Record<string, string> = {};

  for (let index = 0; index < routeSegments.length; index++) {
    const routeSegment = routeSegments[index];
    const requestSegment = requestSegments[index];

    if (routeSegment.startsWith(":")) {
      const parameterName = routeSegment.slice(1);

      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(parameterName)) {
        throw new GatewayRouteMatcherError(
          `Invalid route parameter name: ${parameterName}`,
          "INVALID_ROUTE_PATTERN"
        );
      }

      if (Object.prototype.hasOwnProperty.call(
        parameters,
        parameterName
      )) {
        throw new GatewayRouteMatcherError(
          `Duplicate route parameter: ${parameterName}`,
          "INVALID_ROUTE_PATTERN"
        );
      }

      parameters[parameterName] = requestSegment;
      continue;
    }

    if (routeSegment !== requestSegment) {
      return null;
    }
  }

  return parameters;
}

function getSpecificity(path: string): number {
  return splitPath(path).reduce((score, segment) => {
    return score + (segment.startsWith(":") ? 1 : 10);
  }, 0);
}

export class GatewayRouteMatcher {
  constructor(
    private readonly registry: GatewayRouteRegistry
  ) {}

  match(
    method: GatewayHttpMethod,
    requestPath: string
  ): GatewayRouteMatch | null {
    const candidates = this.registry
      .search({ method, enabled: true })
      .map(registration => {
        const parameters = matchPattern(
          registration.route.path,
          requestPath
        );

        if (parameters === null) {
          return null;
        }

        return {
          registration,
          parameters,
          specificity: getSpecificity(
            registration.route.path
          )
        };
      })
      .filter(
        (
          candidate
        ): candidate is NonNullable<typeof candidate> =>
          candidate !== null
      )
      .sort(
        (left, right) =>
          right.specificity - left.specificity
      );

    if (candidates.length === 0) {
      return null;
    }

    if (
      candidates.length > 1 &&
      candidates[0].specificity === candidates[1].specificity
    ) {
      throw new GatewayRouteMatcherError(
        "Multiple enabled routes match this request with equal specificity.",
        "AMBIGUOUS_ROUTE"
      );
    }

    return {
      registration: candidates[0].registration,
      pathParameters: candidates[0].parameters
    };
  }

  matchRequest(
    request: GatewayRequest
  ): GatewayRouteMatch | null {
    return this.match(
      request.method,
      request.path
    );
  }
}

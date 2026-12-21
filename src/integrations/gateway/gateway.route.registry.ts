
import {
  GatewayEnvironment,
  GatewayHttpMethod,
  GatewayRouteDefinition,
  GatewayRouteSource
} from "./gateway.types";

export interface GatewayRouteRegistration {
  route: GatewayRouteDefinition;
  registeredAt: string;
}

export interface GatewayRouteSearch {
  method?: GatewayHttpMethod;
  path?: string;
  source?: GatewayRouteSource;
  enabled?: boolean;
}

export class GatewayRouteRegistryError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "INVALID_ROUTE"
      | "DUPLICATE_ROUTE"
      | "ROUTE_NOT_FOUND"
      | "ENVIRONMENT_RESTRICTED"
  ) {
    super(message);
    this.name = "GatewayRouteRegistryError";
  }
}

function normalizePath(path: string): string {
  if (
    !path.startsWith("/") ||
    path.includes("?") ||
    path.includes("#") ||
    path.includes("\\") ||
    path.includes("\0")
  ) {
    throw new GatewayRouteRegistryError(
      "Route path must be an absolute, normalized URL path.",
      "INVALID_ROUTE"
    );
  }

  const segments = path.split("/");

  if (
    segments.some(
      segment =>
        segment === "." ||
        segment === ".." ||
        /%2e|%2f|%5c/i.test(segment)
    )
  ) {
    throw new GatewayRouteRegistryError(
      "Route path contains an unsafe path segment.",
      "INVALID_ROUTE"
    );
  }

  return path.length > 1
    ? path.replace(/\/+$/, "")
    : "/";
}

function routeKey(
  method: GatewayHttpMethod,
  path: string
): string {
  return `${method.toUpperCase()}:${normalizePath(path)}`;
}

export class GatewayRouteRegistry {
  private readonly routes = new Map<
    string,
    GatewayRouteRegistration
  >();

  constructor(
    private readonly environment: GatewayEnvironment
  ) {}

  register(
    route: GatewayRouteDefinition
  ): GatewayRouteRegistration {
    const normalizedPath = normalizePath(route.path);
    const method = route.method.toUpperCase() as GatewayHttpMethod;
    const key = routeKey(method, normalizedPath);

    if (this.routes.has(key)) {
      throw new GatewayRouteRegistryError(
        `A route is already registered for ${method} ${normalizedPath}.`,
        "DUPLICATE_ROUTE"
      );
    }

    if (
      route.source === "EXTERNAL" &&
      this.environment !== "PRODUCTION"
    ) {
      throw new GatewayRouteRegistryError(
        "External routes cannot be registered outside production.",
        "ENVIRONMENT_RESTRICTED"
      );
    }

    if (
      !route.enabled &&
      route.source === "EXTERNAL"
    ) {
      // Disabled external routes may be registered for planning,
      // but must never be dispatched.
    }

    const normalizedRoute: GatewayRouteDefinition = {
      ...route,
      method,
      path: normalizedPath,
      requiredPermissions: [
        ...new Set(route.requiredPermissions)
      ]
    };

    const registration: GatewayRouteRegistration = {
      route: normalizedRoute,
      registeredAt: new Date().toISOString()
    };

    this.routes.set(key, registration);

    return registration;
  }

  registerMany(
    definitions: GatewayRouteDefinition[]
  ): GatewayRouteRegistration[] {
    const registered: GatewayRouteRegistration[] = [];

    for (const definition of definitions) {
      registered.push(this.register(definition));
    }

    return registered;
  }

  find(
    method: GatewayHttpMethod,
    path: string
  ): GatewayRouteRegistration | undefined {
    const key = routeKey(method, path);
    return this.routes.get(key);
  }

  require(
    method: GatewayHttpMethod,
    path: string
  ): GatewayRouteRegistration {
    const registration = this.find(method, path);

    if (!registration) {
      throw new GatewayRouteRegistryError(
        `No route registered for ${method} ${path}.`,
        "ROUTE_NOT_FOUND"
      );
    }

    return registration;
  }

  search(
    filters: GatewayRouteSearch = {}
  ): GatewayRouteRegistration[] {
    return Array.from(this.routes.values()).filter(
      registration => {
        const route = registration.route;

        if (
          filters.method &&
          route.method !== filters.method
        ) {
          return false;
        }

        if (
          filters.path &&
          route.path !== normalizePath(filters.path)
        ) {
          return false;
        }

        if (
          filters.source &&
          route.source !== filters.source
        ) {
          return false;
        }

        if (
          filters.enabled !== undefined &&
          route.enabled !== filters.enabled
        ) {
          return false;
        }

        return true;
      }
    );
  }

  enable(
    method: GatewayHttpMethod,
    path: string
  ): GatewayRouteRegistration {
    const key = routeKey(method, path);
    const existing = this.routes.get(key);

    if (!existing) {
      throw new GatewayRouteRegistryError(
        `Cannot enable missing route ${method} ${path}.`,
        "ROUTE_NOT_FOUND"
      );
    }

    if (
      existing.route.source === "EXTERNAL" &&
      this.environment !== "PRODUCTION"
    ) {
      throw new GatewayRouteRegistryError(
        "External routes cannot be enabled outside production.",
        "ENVIRONMENT_RESTRICTED"
      );
    }

    const updated: GatewayRouteRegistration = {
      ...existing,
      route: {
        ...existing.route,
        enabled: true
      }
    };

    this.routes.set(key, updated);
    return updated;
  }

  disable(
    method: GatewayHttpMethod,
    path: string
  ): GatewayRouteRegistration {
    const key = routeKey(method, path);
    const existing = this.routes.get(key);

    if (!existing) {
      throw new GatewayRouteRegistryError(
        `Cannot disable missing route ${method} ${path}.`,
        "ROUTE_NOT_FOUND"
      );
    }

    const updated: GatewayRouteRegistration = {
      ...existing,
      route: {
        ...existing.route,
        enabled: false
      }
    };

    this.routes.set(key, updated);
    return updated;
  }

  listEnabled(): GatewayRouteRegistration[] {
    return this.search({ enabled: true });
  }

  listAll(): GatewayRouteRegistration[] {
    return Array.from(this.routes.values());
  }

  remove(
    method: GatewayHttpMethod,
    path: string
  ): boolean {
    return this.routes.delete(routeKey(method, path));
  }

  count(): number {
    return this.routes.size;
  }

  clear(): void {
    this.routes.clear();
  }
}

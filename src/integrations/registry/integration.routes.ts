
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
  type RequestHandler,
} from "express";

import {
  IntegrationRegistryService,
  IntegrationServiceValidationError,
  IntegrationNotFoundError,
  type IntegrationRegistrationInput,
  type IntegrationStatusChangeInput,
  type IntegrationEvidenceInput,
} from "./integration.service";

import type {
  IntegrationRepositorySearch,
} from "./integration.repository";

import type {
  IntegrationRecord,
} from "./integration.types";

import {
  IntegrationStatus,
} from "./integration-status";

export type IntegrationPermission =
  | "integrations:read"
  | "integrations:register"
  | "integrations:manage"
  | "integrations:approve";

export interface IntegrationRouteDependencies {
  service: IntegrationRegistryService;

  /**
   * Must validate the caller's identity.
   * This middleware is mandatory.
   */
  authenticate: RequestHandler;

  /**
   * Must enforce the requested permission using the
   * authenticated principal and applicable role policies.
   */
  requirePermission: (
    permission: IntegrationPermission,
  ) => RequestHandler;
}

interface RouteError extends Error {
  statusCode?: number;
}

function asyncHandler(
  handler: (
    request: Request,
    response: Response,
    next: NextFunction,
  ) => Promise<void>,
): RequestHandler {
  return (request, response, next) => {
    void handler(request, response, next).catch(next);
  };
}

function isObject(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function requireBodyObject(
  body: unknown,
): Record<string, unknown> {
  if (!isObject(body)) {
    throw new IntegrationServiceValidationError(
      "Request body must be a JSON object.",
    );
  }

  return body;
}

function requireString(
  value: unknown,
  field: string,
): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new IntegrationServiceValidationError(
      `${field} must be a non-empty string.`,
    );
  }

  return value.trim();
}

function requireStringArray(
  value: unknown,
  field: string,
): string[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every(
      (item) => typeof item === "string" && item.trim().length > 0,
    )
  ) {
    throw new IntegrationServiceValidationError(
      `${field} must be a non-empty array of strings.`,
    );
  }

  return value.map((item: string) => item.trim());
}

function parseBoolean(
  value: unknown,
  field: string,
): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === "true" || value === true) {
    return true;
  }

  if (value === "false" || value === false) {
    return false;
  }

  throw new IntegrationServiceValidationError(
    `${field} must be true or false.`,
  );
}

function parseInteger(
  value: unknown,
  field: string,
  defaultValue: number,
  maximum: number,
): number {
  if (value === undefined) {
    return defaultValue;
  }

  const parsed = Number(value);

  if (
    !Number.isInteger(parsed) ||
    parsed < 0 ||
    parsed > maximum
  ) {
    throw new IntegrationServiceValidationError(
      `${field} must be an integer between 0 and ${maximum}.`,
    );
  }

  return parsed;
}

function parseSearch(
  query: Request["query"],
): IntegrationRepositorySearch {
  const allowedStatuses = Object.values(IntegrationStatus);

  const status =
    typeof query.status === "string"
      ? query.status
      : undefined;

  if (
    status &&
    !allowedStatuses.includes(status as IntegrationStatus)
  ) {
    throw new IntegrationServiceValidationError(
      "Invalid integration status filter.",
    );
  }

  const category =
    typeof query.category === "string"
      ? query.category
      : undefined;

  const limit = parseInteger(
    query.limit,
    "limit",
    100,
    500,
  );

  const offset = parseInteger(
    query.offset,
    "offset",
    0,
    100000,
  );

  return {
    ...(category ? { category: category as IntegrationRecord["category"] } : {}),
    ...(status ? { status: status as IntegrationStatus } : {}),
    ...(parseBoolean(query.enabled, "enabled") !== undefined
      ? { enabled: parseBoolean(query.enabled, "enabled") }
      : {}),
    ...(typeof query.owner === "string"
      ? { owner: query.owner }
      : {}),
    ...(parseBoolean(query.discoveryOnly, "discoveryOnly") !== undefined
      ? {
          discoveryOnly: parseBoolean(
            query.discoveryOnly,
            "discoveryOnly",
          ),
        }
      : {}),
    ...(typeof query.text === "string"
      ? { text: query.text }
      : {}),
    limit,
    offset,
  };
}

function mapError(error: unknown): {
  statusCode: number;
  message: string;
} {
  if (error instanceof IntegrationNotFoundError) {
    return { statusCode: 404, message: error.message };
  }

  if (error instanceof IntegrationServiceValidationError) {
    return { statusCode: 400, message: error.message };
  }

  if (
    error instanceof Error &&
    "field" in error &&
    error.name === "DuplicateIntegrationError"
  ) {
    return { statusCode: 409, message: error.message };
  }

  const routeError = error as RouteError;

  if (
    typeof routeError?.statusCode === "number" &&
    routeError.statusCode >= 400 &&
    routeError.statusCode < 500
  ) {
    return {
      statusCode: routeError.statusCode,
      message: routeError.message,
    };
  }

  return {
    statusCode: 500,
    message: "An unexpected registry error occurred.",
  };
}

export function createIntegrationRouter(
  dependencies: IntegrationRouteDependencies,
): Router {
  const router = Router();
  const { service } = dependencies;

  // Authentication is applied to every route.
  router.use(dependencies.authenticate);

  // GET /integrations
  router.get(
    "/",
    dependencies.requirePermission("integrations:read"),
    asyncHandler(async (request, response) => {
      const search = parseSearch(request.query);
      const records = await service.search(search);
      const total = await service.count(search);

      response.status(200).json({
        data: records,
        pagination: {
          limit: search.limit,
          offset: search.offset,
          total,
        },
      });
    }),
  );

  // GET /integrations/summary
  router.get(
    "/summary",
    dependencies.requirePermission("integrations:read"),
    asyncHandler(async (_request, response) => {
      const summary = await service.getRegistrySummary();

      response.status(200).json({
        data: summary,
      });
    }),
  );

  // GET /integrations/discovery-targets
  router.get(
    "/discovery-targets",
    dependencies.requirePermission("integrations:read"),
    asyncHandler(async (_request, response) => {
      const records = await service.getDiscoveryTargets();

      response.status(200).json({
        data: records,
        count: records.length,
      });
    }),
  );

  // GET /integrations/operational
  router.get(
    "/operational",
    dependencies.requirePermission("integrations:read"),
    asyncHandler(async (_request, response) => {
      const records = await service.getOperationalIntegrations();

      response.status(200).json({
        data: records,
        count: records.length,
      });
    }),
  );

  // GET /integrations/:id
  router.get(
    "/:id",
    dependencies.requirePermission("integrations:read"),
    asyncHandler(async (request, response) => {
      const record = await service.getById(request.params.id);

      response.status(200).json({
        data: record,
      });
    }),
  );

  // POST /integrations
  router.post(
    "/",
    dependencies.requirePermission("integrations:register"),
    asyncHandler(async (request, response) => {
      const body = requireBodyObject(request.body);

      const input: IntegrationRegistrationInput = {
        id: requireString(body.id, "id"),
        code: requireString(body.code, "code"),
        name: requireString(body.name, "name"),
        description: requireString(
          body.description,
          "description",
        ),
        category: requireString(
          body.category,
          "category",
        ) as IntegrationRecord["category"],
        owner: requireString(body.owner, "owner"),
      };

      const record = await service.register(input);

      response.status(201).json({
        data: record,
        message: "Integration registered in planned state.",
      });
    }),
  );

  // PATCH /integrations/:id/status
  router.patch(
    "/:id/status",
    dependencies.requirePermission("integrations:manage"),
    asyncHandler(async (request, response) => {
      const body = requireBodyObject(request.body);

      const input: IntegrationStatusChangeInput = {
        targetStatus: requireString(
          body.targetStatus,
          "targetStatus",
        ) as IntegrationStatus,
        reason: requireString(body.reason, "reason"),
        changedBy: requireString(body.changedBy, "changedBy"),
      };

      const record = await service.changeStatus(
        request.params.id,
        input,
      );

      response.status(200).json({
        data: record,
        message: "Integration status updated.",
      });
    }),
  );

  // POST /integrations/:id/evidence
  router.post(
    "/:id/evidence",
    dependencies.requirePermission("integrations:approve"),
    asyncHandler(async (request, response) => {
      const body = requireBodyObject(request.body);

      const input: IntegrationEvidenceInput = {
        type: requireString(body.type, "type") as
          IntegrationRecord["evidence"][number]["type"],
        reference: requireString(
          body.reference,
          "reference",
        ),
        verifiedBy: requireString(
          body.verifiedBy,
          "verifiedBy",
        ),
        verifiedAt: requireString(
          body.verifiedAt,
          "verifiedAt",
        ),
        ...(typeof body.expiresAt === "string"
          ? { expiresAt: body.expiresAt }
          : {}),
        ...(typeof body.notes === "string"
          ? { notes: body.notes }
          : {}),
      };

      const record = await service.addEvidence(
        request.params.id,
        input,
      );

      response.status(201).json({
        data: record,
        message: "Evidence reference recorded for review.",
      });
    }),
  );

  // PUT /integrations/:id/authorization-scopes
  router.put(
    "/:id/authorization-scopes",
    dependencies.requirePermission("integrations:approve"),
    asyncHandler(async (request, response) => {
      const body = requireBodyObject(request.body);

      const scopes = requireStringArray(
        body.scopes,
        "scopes",
      );

      const record = await service.setAuthorizationScopes(
        request.params.id,
        scopes,
        requireString(body.approvedBy, "approvedBy"),
        requireString(
          body.approvalReference,
          "approvalReference",
        ),
      );

      response.status(200).json({
        data: record,
        message: "Authorization scope reference recorded.",
      });
    }),
  );

  // PUT /integrations/:id/endpoints
  router.put(
    "/:id/endpoints",
    dependencies.requirePermission("integrations:approve"),
    asyncHandler(async (request, response) => {
      const body = requireBodyObject(request.body);

      if (!Array.isArray(body.endpoints) || body.endpoints.length === 0) {
        throw new IntegrationServiceValidationError(
          "endpoints must be a non-empty array.",
        );
      }

      const record = await service.setEndpoints(
        request.params.id,
        body.endpoints as IntegrationRecord["endpoints"],
        requireString(body.approvedBy, "approvedBy"),
        requireString(
          body.approvalReference,
          "approvalReference",
        ),
      );

      response.status(200).json({
        data: record,
        message: "Endpoint approval reference recorded.",
      });
    }),
  );

  // POST /integrations/:id/verification-requests
  router.post(
    "/:id/verification-requests",
    dependencies.requirePermission("integrations:approve"),
    asyncHandler(async (request, response) => {
      const body = requireBodyObject(request.body);

      const record = await service.recordVerificationRequest(
        request.params.id,
        body as IntegrationRecord extends never
          ? never
          : Parameters<
              IntegrationRegistryService["recordVerificationRequest"]
            >[1],
      );

      response.status(202).json({
        data: record,
        message: "Verification request submitted for independent review.",
      });
    }),
  );

  return router;
}

/**
 * Mount this error handler after the integration router.
 *
 * Do not return stack traces, credentials, tokens, request bodies,
 * or internal infrastructure details to API clients.
 */
export const integrationRouteErrorHandler: RequestHandler = (
  error: unknown,
  _request,
  response,
  _next,
) => {
  const mapped = mapError(error);

  response.status(mapped.statusCode).json({
    error: {
      message: mapped.message,
    },
  });
};

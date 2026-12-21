
import { Router, type Request, type Response, type NextFunction, type RequestHandler } from "express";
import { z } from "zod";

import {
  IntegrationRegistryService,
  IntegrationNotFoundError,
  IntegrationServiceValidationError,
} from "./integration.service";

import {
  DuplicateIntegrationError,
  InvalidIntegrationRepositoryInputError,
} from "./integration.repository";

import { IntegrationStatus } from "./integration-status";

import type {
  IntegrationRegistrationInput,
  IntegrationStatusChangeInput,
  IntegrationEvidenceInput,
} from "./integration.service";

import type {
  IntegrationRepositorySearch,
} from "./integration.repository";

import type {
  IntegrationRecord,
  IntegrationVerificationRequest,
} from "./integration.types";

/**
 * Integration Registry HTTP Routes
 *
 * All routes require an injected administrative authentication and
 * authorization middleware.
 *
 * This module does not implement authentication itself. The application
 * must supply middleware that verifies identity, role, and permission.
 *
 * These endpoints manage registry metadata. They do not themselves
 * establish external agency access or execute external integrations.
 */

export interface IntegrationRoutesOptions {
  service: IntegrationRegistryService;

  /**
   * Must authenticate the caller and authorize access to the
   * integration-registry administration functions.
   */
  requireAdmin: RequestHandler;
}

const textSchema = z.string().trim().min(1).max(500);

const registrationSchema = z.object({
  id: textSchema.max(120),
  code: textSchema.max(120),
  name: textSchema.max(250),
  description: z.string().trim().min(1).max(2000),
  category: textSchema.max(80),
  owner: textSchema.max(200),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const statusChangeSchema = z.object({
  targetStatus: z.nativeEnum(IntegrationStatus),
  reason: z.string().trim().min(5).max(2000),
  changedBy: textSchema.max(200),
});

const evidenceSchema = z.object({
  type: textSchema.max(100),
  reference: textSchema.max(1000),
  verifiedBy: textSchema.max(200),
  verifiedAt: z.string().datetime({ offset: true }),
  expiresAt: z.string().datetime({ offset: true }).optional(),
  notes: z.string().trim().max(2000).optional(),
});

const scopesSchema = z.object({
  scopes: z.array(textSchema.max(250)).min(1).max(100),
  approvedBy: textSchema.max(200),
  approvalReference: textSchema.max(1000),
});

const endpointsSchema = z.object({
  endpoints: z
    .array(
      z.object({
        url: z.string().url(),
      }).passthrough(),
    )
    .min(1)
    .max(50),
  approvedBy: textSchema.max(200),
  approvalReference: textSchema.max(1000),
});

const verificationRequestSchema = z.object({
  request: z.record(z.string(), z.unknown()),
});

const searchQuerySchema = z.object({
  category: z.string().trim().min(1).optional(),
  status: z.nativeEnum(IntegrationStatus).optional(),
  enabled: z.enum(["true", "false"]).optional(),
  owner: z.string().trim().min(1).optional(),
  discoveryOnly: z.enum(["true", "false"]).optional(),
  text: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

type AsyncRouteHandler = (
  request: Request,
  response: Response,
  next: NextFunction,
) => Promise<void>;

function asyncRoute(handler: AsyncRouteHandler): RequestHandler {
  return (request, response, next) => {
    void handler(request, response, next).catch(next);
  };
}

function parseBody<T>(
  schema: z.ZodType<T>,
  body: unknown,
): T {
  const result = schema.safeParse(body);

  if (!result.success) {
    throw new IntegrationServiceValidationError(
      result.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; "),
    );
  }

  return result.data;
}

function parseSearch(
  query: Request["query"],
): IntegrationRepositorySearch {
  const parsed = searchQuerySchema.safeParse(query);

  if (!parsed.success) {
    throw new IntegrationServiceValidationError(
      parsed.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; "),
    );
  }

  const value = parsed.data;

  return {
    ...(value.category
      ? { category: value.category as IntegrationRecord["category"] }
      : {}),
    ...(value.status ? { status: value.status } : {}),
    ...(value.enabled !== undefined
      ? { enabled: value.enabled === "true" }
      : {}),
    ...(value.owner ? { owner: value.owner } : {}),
    ...(value.discoveryOnly !== undefined
      ? { discoveryOnly: value.discoveryOnly === "true" }
      : {}),
    ...(value.text ? { text: value.text } : {}),
    ...(value.limit !== undefined ? { limit: value.limit } : {}),
    ...(value.offset !== undefined ? { offset: value.offset } : {}),
  };
}

function sendRouteError(
  error: unknown,
  response: Response,
  next: NextFunction,
): void {
  if (error instanceof IntegrationNotFoundError) {
    response.status(404).json({
      error: "INTEGRATION_NOT_FOUND",
      message: error.message,
    });
    return;
  }

  if (
    error instanceof IntegrationServiceValidationError ||
    error instanceof InvalidIntegrationRepositoryInputError
  ) {
    response.status(400).json({
      error: "INVALID_INTEGRATION_REQUEST",
      message: error.message,
    });
    return;
  }

  if (error instanceof DuplicateIntegrationError) {
    response.status(409).json({
      error: "DUPLICATE_INTEGRATION",
      message: error.message,
    });
    return;
  }

  next(error);
}

function withRouteErrorHandling(
  handler: AsyncRouteHandler,
): RequestHandler {
  return asyncRoute(async (request, response, next) => {
    try {
      await handler(request, response, next);
    } catch (error) {
      sendRouteError(error, response, next);
    }
  });
}

export function createIntegrationRegistryRouter(
  options: IntegrationRoutesOptions,
): Router {
  const router = Router();
  const { service } = options;

  // No registry endpoint is accessible without administrative permission.
  router.use(options.requireAdmin);

  /**
   * GET /summary
   * Returns aggregate registry counts.
   */
  router.get(
    "/summary",
    withRouteErrorHandling(async (_request, response) => {
      const summary = await service.getRegistrySummary();

      response.status(200).json({
        data: summary,
      });
    }),
  );

  /**
   * GET /discovery
   * Lists planned, disabled discovery targets.
   */
  router.get(
    "/discovery",
    withRouteErrorHandling(async (_request, response) => {
      const records = await service.getDiscoveryTargets();

      response.status(200).json({
        data: records,
        count: records.length,
      });
    }),
  );

  /**
   * GET /operational
   * Lists records marked operational.
   *
   * Runtime network access still requires independent authorization
   * and security checks in the outbound gateway.
   */
  router.get(
    "/operational",
    withRouteErrorHandling(async (_request, response) => {
      const records = await service.getOperationalIntegrations();

      response.status(200).json({
        data: records,
        count: records.length,
      });
    }),
  );

  /**
   * GET /
   * Searches the registry.
   */
  router.get(
    "/",
    withRouteErrorHandling(async (request, response) => {
      const search = parseSearch(request.query);
      const [records, total] = await Promise.all([
        service.search(search),
        service.count(search),
      ]);

      response.status(200).json({
        data: records,
        pagination: {
          limit: search.limit ?? null,
          offset: search.offset ?? 0,
          total,
        },
      });
    }),
  );

  /**
   * POST /
   * Registers a new discovery target.
   *
   * Registration always begins in PLANNED and disabled state.
   */
  router.post(
    "/",
    withRouteErrorHandling(async (request, response) => {
      const input = parseBody(
        registrationSchema,
        request.body,
      ) as IntegrationRegistrationInput;

      const record = await service.register(input);

      response.status(201).json({
        data: record,
      });
    }),
  );

  /**
   * GET /code/:code
   * Retrieves an integration by its stable code.
   */
  router.get(
    "/code/:code",
    withRouteErrorHandling(async (request, response) => {
      const record = await service.getByCode(request.params.code);

      response.status(200).json({
        data: record,
      });
    }),
  );

  /**
   * GET /:id
   * Retrieves one integration record.
   */
  router.get(
    "/:id",
    withRouteErrorHandling(async (request, response) => {
      const record = await service.getById(request.params.id);

      response.status(200).json({
        data: record,
      });
    }),
  );

  /**
   * POST /:id/status
   * Requests a lifecycle status transition.
   */
  router.post(
    "/:id/status",
    withRouteErrorHandling(async (request, response) => {
      const input = parseBody(
        statusChangeSchema,
        request.body,
      ) as IntegrationStatusChangeInput;

      const record = await service.changeStatus(
        request.params.id,
        input,
      );

      response.status(200).json({
        data: record,
      });
    }),
  );

  /**
   * POST /:id/evidence
   * Adds a verification evidence reference.
   */
  router.post(
    "/:id/evidence",
    withRouteErrorHandling(async (request, response) => {
      const input = parseBody(
        evidenceSchema,
        request.body,
      ) as IntegrationEvidenceInput;

      const record = await service.addEvidence(
        request.params.id,
        input,
      );

      response.status(200).json({
        data: record,
      });
    }),
  );

  /**
   * PUT /:id/scopes
   * Records documented authorization scopes.
   */
  router.put(
    "/:id/scopes",
    withRouteErrorHandling(async (request, response) => {
      const input = parseBody(
        scopesSchema,
        request.body,
      );

      const record = await service.setAuthorizationScopes(
        request.params.id,
        input.scopes,
        input.approvedBy,
        input.approvalReference,
      );

      response.status(200).json({
        data: record,
      });
    }),
  );

  /**
   * PUT /:id/endpoints
   * Records proposed or approved endpoint definitions.
   *
   * This route does not prove endpoint ownership or safety.
   * Network destination validation must occur before any connection.
   */
  router.put(
    "/:id/endpoints",
    withRouteErrorHandling(async (request, response) => {
      const input = parseBody(
        endpointsSchema,
        request.body,
      );

      const record = await service.setEndpoints(
        request.params.id,
        input.endpoints as IntegrationRecord["endpoints"],
        input.approvedBy,
        input.approvalReference,
      );

      response.status(200).json({
        data: record,
      });
    }),
  );

  /**
   * POST /:id/verification-requests
   * Records a request for independent verification.
   *
   * A request is not verification approval.
   */
  router.post(
    "/:id/verification-requests",
    withRouteErrorHandling(async (request, response) => {
      const input = parseBody(
        verificationRequestSchema,
        request.body,
      );

      const record = await service.recordVerificationRequest(
        request.params.id,
        input.request as IntegrationVerificationRequest,
      );

      response.status(202).json({
        data: record,
        verificationState: "PENDING_INDEPENDENT_REVIEW",
      });
    }),
  );

  return router;
}


import {
  NextFunction,
  Request,
  RequestHandler,
  Response,
  Router,
} from "express";

import {
  GovernmentIntegrationService,
  GovernmentServiceActor,
} from "./government.service";

import {
  governmentIntegrationSearchSchema,
  governmentAgencyIdentitySchema,
  governmentProgramReferenceSchema,
  governmentAuthorizationEvidenceSchema,
  governmentIntegrationRegistrationSchema,
  governmentIntegrationVerificationSchema,
} from "./government.schema";

import {
  GovernmentAuditActor,
} from "./government.audit";

export interface GovernmentAuthenticatedPrincipal {
  actorId: string;
  actorType: "HUMAN" | "SERVICE" | "SYSTEM";
  role?: string;
  permissions: string[];
}

export interface GovernmentRequest extends Request {
  governmentPrincipal?: GovernmentAuthenticatedPrincipal;
  requestId?: string;
}

export interface GovernmentRouteDependencies {
  service: GovernmentIntegrationService;

  /**
   * Authentication middleware must establish the principal
   * from a trusted authentication mechanism.
   */
  authenticate: RequestHandler;

  /**
   * Optional additional request-level authorization middleware.
   */
  authorizeRequest?: RequestHandler;
}

export class GovernmentRouteError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = "GovernmentRouteError";
  }
}

function getPrincipal(
  request: GovernmentRequest,
): GovernmentAuthenticatedPrincipal {
  const principal = request.governmentPrincipal;

  if (!principal?.actorId || !Array.isArray(principal.permissions)) {
    throw new GovernmentRouteError(
      "Authenticated government integration principal is required.",
      401,
      "AUTHENTICATION_REQUIRED",
    );
  }

  return principal;
}

function getActor(
  request: GovernmentRequest,
): GovernmentServiceActor {
  const principal = getPrincipal(request);

  return {
    actorId: principal.actorId,
    actorType: principal.actorType,
    ...(principal.role ? { role: principal.role } : {}),
  };
}

function requirePermission(
  permission: string,
): RequestHandler {
  return (
    request: Request,
    _response: Response,
    next: NextFunction,
  ) => {
    try {
      const principal = getPrincipal(
        request as GovernmentRequest,
      );

      if (!principal.permissions.includes(permission)) {
        throw new GovernmentRouteError(
          "You are not authorized to perform this operation.",
          403,
          "PERMISSION_DENIED",
        );
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

function asyncHandler(
  handler: (
    request: GovernmentRequest,
    response: Response,
  ) => Promise<void>,
): RequestHandler {
  return (request, response, next) => {
    Promise.resolve(
      handler(request as GovernmentRequest, response),
    ).catch(next);
  };
}

function sendValidationError(
  response: Response,
  issues: unknown,
): void {
  response.status(400).json({
    error: {
      code: "VALIDATION_FAILED",
      message: "Request validation failed.",
      details: issues,
    },
  });
}

function sendSuccess(
  response: Response,
  data: unknown,
  status = 200,
): void {
  response.status(status).json({
    success: true,
    data,
  });
}

export function createGovernmentIntegrationRouter(
  dependencies: GovernmentRouteDependencies,
): Router {
  const router = Router();
  const { service } = dependencies;

  router.use(dependencies.authenticate);

  if (dependencies.authorizeRequest) {
    router.use(dependencies.authorizeRequest);
  }

  router.get(
    "/agencies/:agencyId",
    requirePermission("government:agency:read"),
    asyncHandler(async (request, response) => {
      const agency = await service.getAgency(
        request.params.agencyId,
      );

      sendSuccess(response, agency);
    }),
  );

  router.post(
    "/agencies",
    requirePermission("government:agency:register"),
    asyncHandler(async (request, response) => {
      const parsed = governmentAgencyIdentitySchema.safeParse(
        request.body,
      );

      if (!parsed.success) {
        sendValidationError(response, parsed.error.issues);
        return;
      }

      const result = await service.registerAgency(
        parsed.data,
        getActor(request),
      );

      sendSuccess(response, result, 201);
    }),
  );

  router.get(
    "/programs/:programId",
    requirePermission("government:program:read"),
    asyncHandler(async (request, response) => {
      const program = await service.getProgram(
        request.params.programId,
      );

      sendSuccess(response, program);
    }),
  );

  router.post(
    "/programs",
    requirePermission("government:program:register"),
    asyncHandler(async (request, response) => {
      const parsed = governmentProgramReferenceSchema.safeParse(
        request.body,
      );

      if (!parsed.success) {
        sendValidationError(response, parsed.error.issues);
        return;
      }

      const result = await service.registerProgram(
        parsed.data,
        getActor(request),
      );

      sendSuccess(response, result, 201);
    }),
  );

  router.post(
    "/authorization-evidence",
    requirePermission("government:evidence:register"),
    asyncHandler(async (request, response) => {
      const parsed =
        governmentAuthorizationEvidenceSchema.safeParse(
          request.body,
        );

      if (!parsed.success) {
        sendValidationError(response, parsed.error.issues);
        return;
      }

      const result =
        await service.registerAuthorizationEvidence(
          parsed.data,
          getActor(request),
        );

      sendSuccess(response, result, 201);
    }),
  );

  router.post(
    "/integrations",
    requirePermission("government:integration:create"),
    asyncHandler(async (request, response) => {
      const parsed =
        governmentIntegrationRegistrationSchema.safeParse(
          request.body,
        );

      if (!parsed.success) {
        sendValidationError(response, parsed.error.issues);
        return;
      }

      const result = await service.createIntegration(
        parsed.data,
        getActor(request),
      );

      sendSuccess(response, result, 201);
    }),
  );

  router.get(
    "/integrations",
    requirePermission("government:integration:read"),
    asyncHandler(async (request, response) => {
      const parsed = governmentIntegrationSearchSchema.safeParse(
        request.query,
      );

      if (!parsed.success) {
        sendValidationError(response, parsed.error.issues);
        return;
      }

      const results = await service.searchIntegrations(
        parsed.data,
      );

      sendSuccess(response, {
        items: results,
        count: results.length,
      });
    }),
  );

  router.get(
    "/integrations/:integrationId",
    requirePermission("government:integration:read"),
    asyncHandler(async (request, response) => {
      const integration = await service.getIntegration(
        request.params.integrationId,
      );

      sendSuccess(response, integration);
    }),
  );

  router.post(
    "/integrations/:integrationId/evidence/:evidenceId",
    requirePermission("government:evidence:attach"),
    asyncHandler(async (request, response) => {
      const result = await service.attachAuthorizationEvidence(
        request.params.integrationId,
        request.params.evidenceId,
        getActor(request),
      );

      sendSuccess(response, result);
    }),
  );

  router.put(
    "/integrations/:integrationId/capabilities",
    requirePermission("government:capability:configure"),
    asyncHandler(async (request, response) => {
      if (!Array.isArray(request.body?.capabilities)) {
        sendValidationError(response, [
          {
            path: ["capabilities"],
            message: "Capabilities must be an array.",
          },
        ]);
        return;
      }

      const result = await service.updateCapabilities(
        request.params.integrationId,
        request.body.capabilities,
        getActor(request),
      );

      sendSuccess(response, result);
    }),
  );

  router.post(
    "/integrations/:integrationId/verify",
    requirePermission("government:integration:verify"),
    asyncHandler(async (request, response) => {
      const parsed =
        governmentIntegrationVerificationSchema.safeParse({
          ...request.body,
          integrationId: request.params.integrationId,
        });

      if (!parsed.success) {
        sendValidationError(response, parsed.error.issues);
        return;
      }

      const result = await service.verifyIntegration(
        parsed.data,
        getActor(request),
      );

      sendSuccess(response, result);
    }),
  );

  router.post(
    "/integrations/:integrationId/transitions",
    requirePermission("government:integration:manage"),
    asyncHandler(async (request, response) => {
      const { nextStatus, reason } = request.body ?? {};

      if (typeof nextStatus !== "string") {
        sendValidationError(response, [
          {
            path: ["nextStatus"],
            message: "A target integration status is required.",
          },
        ]);
        return;
      }

      const result = await service.transitionStatus(
        request.params.integrationId,
        nextStatus as Parameters<
          GovernmentIntegrationService["transitionStatus"]
        >[1],
        getActor(request),
        typeof reason === "string" ? reason : undefined,
      );

      sendSuccess(response, result);
    }),
  );

  return router;
}

/**
 * Mount this error handler after the government router.
 */
export function governmentRouteErrorHandler(
  error: unknown,
  _request: Request,
  response: Response,
  _next: NextFunction,
): void {
  if (error instanceof GovernmentRouteError) {
    response.status(error.statusCode).json({
      error: {
        code: error.code,
        message: error.message,
      },
    });
    return;
  }

  response.status(500).json({
    error: {
      code: "GOVERNMENT_INTEGRATION_ERROR",
      message: "The government integration request could not be completed.",
    },
  });
}

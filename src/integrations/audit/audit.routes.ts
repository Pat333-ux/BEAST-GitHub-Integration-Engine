
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
  type RequestHandler,
} from "express";
import { z } from "zod";

import type { AuditService } from "./audit.service";
import type { AuditIntegrityService } from "./audit.integrity";
import type { AuditRetentionService } from "./audit.retention";

export interface AuditRouteDependencies {
  auditService: AuditService;
  integrityService: AuditIntegrityService;
  retentionService: AuditRetentionService;

  /**
   * Must resolve an audit event from the authoritative repository.
   */
  loadAuditEvent: (
    auditId: string,
  ) => Promise<import("./audit.types").AuditEvent | null>;

  /**
   * Must resolve the authenticated actor from trusted middleware.
   */
  resolveActor: (request: Request) => {
    actorId: string;
  };

  /**
   * Must enforce permission against the authenticated principal.
   */
  requirePermission: (
    permission: string,
  ) => RequestHandler;
}

const uuidSchema = z.string().uuid();

const searchQuerySchema = z.object({
  category: z.string().trim().min(1).max(100).optional(),
  action: z.string().trim().min(1).max(150).optional(),
  outcome: z.string().trim().min(1).max(50).optional(),
  severity: z.string().trim().min(1).max(50).optional(),
  actorId: z.string().trim().min(1).max(150).optional(),
  resourceId: z.string().trim().min(1).max(150).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(250).default(50),
  cursor: z.string().max(2048).optional(),
}).strict();

const retentionEvaluationSchema = z.object({
  auditId: uuidSchema,
  category: z.string().trim().min(1).max(100),
  recordedAt: z.string().datetime(),
}).strict();

const legalHoldSchema = z.object({
  resourceType: z.enum([
    "AUDIT_EVENT",
    "AUDIT_CATEGORY",
    "ALL_AUDIT",
  ]),
  resourceId: uuidSchema.optional(),
  category: z.string().trim().min(1).max(100).optional(),
  reason: z.string().trim().min(10).max(2000),
  authorityReference: z.string().trim().min(1).max(500),
  expiresAt: z.string().datetime().optional(),
}).strict().superRefine((value, context) => {
  if (
    value.resourceType === "AUDIT_EVENT" &&
    !value.resourceId
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["resourceId"],
      message: "An audit event hold requires a resource ID.",
    });
  }

  if (
    value.resourceType === "AUDIT_CATEGORY" &&
    !value.category
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["category"],
      message: "A category hold requires a category.",
    });
  }

  if (
    value.resourceType !== "AUDIT_EVENT" &&
    value.resourceId
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["resourceId"],
      message: "Resource ID is only valid for an event hold.",
    });
  }
});

const releaseHoldSchema = z.object({
  reason: z.string().trim().min(10).max(2000),
}).strict();

const retentionApprovalSchema = z.object({
  action: z.enum(["ARCHIVE", "DELETE"]),
  reason: z.string().trim().min(10).max(2000),
}).strict();

const retentionCompletionSchema = z.object({
  action: z.enum(["ARCHIVE", "DELETE"]),
  completionReference: z.string().trim().min(1).max(500),
}).strict();

const verificationSchema = z.object({
  afterSequence: z.coerce.number().int().min(0).default(0),
}).strict();

function sendError(
  response: Response,
  error: unknown,
): void {
  if (error instanceof z.ZodError) {
    response.status(400).json({
      error: "VALIDATION_ERROR",
      message: "Request validation failed.",
      issues: error.issues,
    });
    return;
  }

  response.status(500).json({
    error: "AUDIT_OPERATION_FAILED",
    message: "The requested audit operation could not be completed.",
  });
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

export function createAuditRouter(
  dependencies: AuditRouteDependencies,
): Router {
  const router = Router();

  const {
    auditService,
    integrityService,
    retentionService,
    loadAuditEvent,
    resolveActor,
    requirePermission,
  } = dependencies;

  router.get(
    "/events",
    requirePermission("audit:read"),
    asyncHandler(async (request, response) => {
      const parsed = searchQuerySchema.safeParse(request.query);

      if (!parsed.success) {
        response.status(400).json({
          error: "VALIDATION_ERROR",
          issues: parsed.error.issues,
        });
        return;
      }

      const {
        from,
        to,
        limit,
        ...remaining
      } = parsed.data;

      if (
        from &&
        to &&
        new Date(from).getTime() > new Date(to).getTime()
      ) {
        response.status(400).json({
          error: "INVALID_DATE_RANGE",
          message: "The start date must not be after the end date.",
        });
        return;
      }

      const filter = {
        ...remaining,
        ...(from ? { from: new Date(from).toISOString() } : {}),
        ...(to ? { to: new Date(to).toISOString() } : {}),
        limit,
      };

      const result = await auditService.search(
        filter as import("./audit.types").AuditSearchFilter,
      );

      response.status(200).json({
        success: true,
        data: result,
      });
    }),
  );

  router.get(
    "/events/:auditId",
    requirePermission("audit:read"),
    asyncHandler(async (request, response) => {
      const idResult = uuidSchema.safeParse(
        request.params.auditId,
      );

      if (!idResult.success) {
        response.status(400).json({
          error: "INVALID_AUDIT_ID",
        });
        return;
      }

      const event = await auditService.findById(idResult.data);

      if (!event) {
        response.status(404).json({
          error: "AUDIT_EVENT_NOT_FOUND",
        });
        return;
      }

      response.status(200).json({
        success: true,
        data: event,
      });
    }),
  );

  router.post(
    "/integrity/verify",
    requirePermission("audit:integrity:verify"),
    asyncHandler(async (request, response) => {
      const parsed = verificationSchema.safeParse(
        request.body ?? {},
      );

      if (!parsed.success) {
        response.status(400).json({
          error: "VALIDATION_ERROR",
          issues: parsed.error.issues,
        });
        return;
      }

      const result = await integrityService.verify(
        loadAuditEvent,
        parsed.data.afterSequence,
      );

      response.status(result.valid ? 200 : 409).json({
        success: result.valid,
        data: result,
      });
    }),
  );

  router.post(
    "/retention/evaluate",
    requirePermission("audit:retention:evaluate"),
    asyncHandler(async (request, response) => {
      const parsed = retentionEvaluationSchema.safeParse(
        request.body,
      );

      if (!parsed.success) {
        response.status(400).json({
          error: "VALIDATION_ERROR",
          issues: parsed.error.issues,
        });
        return;
      }

      const result = await retentionService.evaluate(
        parsed.data.auditId,
        parsed.data.category,
        parsed.data.recordedAt,
      );

      response.status(200).json({
        success: true,
        data: result,
      });
    }),
  );

  router.post(
    "/retention/legal-holds",
    requirePermission("audit:retention:hold"),
    asyncHandler(async (request, response) => {
      const parsed = legalHoldSchema.safeParse(
        request.body,
      );

      if (!parsed.success) {
        response.status(400).json({
          error: "VALIDATION_ERROR",
          issues: parsed.error.issues,
        });
        return;
      }

      const actor = resolveActor(request);

      if (!actor.actorId?.trim()) {
        response.status(401).json({
          error: "AUTHENTICATED_ACTOR_REQUIRED",
        });
        return;
      }

      const hold = await retentionService.placeLegalHold({
        ...parsed.data,
        placedBy: actor.actorId,
      });

      response.status(201).json({
        success: true,
        data: hold,
      });
    }),
  );

  router.post(
    "/retention/legal-holds/:holdId/release",
    requirePermission("audit:retention:release-hold"),
    asyncHandler(async (request, response) => {
      const holdIdResult = uuidSchema.safeParse(
        request.params.holdId,
      );

      const bodyResult = releaseHoldSchema.safeParse(
        request.body,
      );

      if (!holdIdResult.success || !bodyResult.success) {
        response.status(400).json({
          error: "VALIDATION_ERROR",
          message: "A valid hold ID and release reason are required.",
          issues: bodyResult.success
            ? undefined
            : bodyResult.error.issues,
        });
        return;
      }

      const actor = resolveActor(request);

      await retentionService.releaseLegalHold(
        holdIdResult.data,
        actor.actorId,
        bodyResult.data.reason,
      );

      response.status(200).json({
        success: true,
        message: "Legal hold release recorded.",
      });
    }),
  );

  router.post(
    "/retention/:auditId/approve",
    requirePermission("audit:retention:approve"),
    asyncHandler(async (request, response) => {
      const idResult = uuidSchema.safeParse(
        request.params.auditId,
      );

      const bodyResult = retentionApprovalSchema.safeParse(
        request.body,
      );

      if (!idResult.success || !bodyResult.success) {
        response.status(400).json({
          error: "VALIDATION_ERROR",
          message: "A valid audit ID and approval request are required.",
          issues: bodyResult.success
            ? undefined
            : bodyResult.error.issues,
        });
        return;
      }

      const actor = resolveActor(request);

      const record = await retentionService.approveAction(
        idResult.data,
        bodyResult.data.action,
        actor.actorId,
        bodyResult.data.reason,
      );

      response.status(200).json({
        success: true,
        data: record,
      });
    }),
  );

  router.post(
    "/retention/:auditId/complete",
    requirePermission("audit:retention:complete"),
    asyncHandler(async (request, response) => {
      const idResult = uuidSchema.safeParse(
        request.params.auditId,
      );

      const bodyResult = retentionCompletionSchema.safeParse(
        request.body,
      );

      if (!idResult.success || !bodyResult.success) {
        response.status(400).json({
          error: "VALIDATION_ERROR",
          message: "A valid audit ID and completion request are required.",
          issues: bodyResult.success
            ? undefined
            : bodyResult.error.issues,
        });
        return;
      }

      const record = await retentionService.completeAction(
        idResult.data,
        bodyResult.data.action,
        bodyResult.data.completionReference,
      );

      response.status(200).json({
        success: true,
        data: record,
      });
    }),
  );

  router.use((
    error: unknown,
    _request: Request,
    response: Response,
    _next: NextFunction,
  ) => {
    sendError(response, error);
  });

  return router;
}

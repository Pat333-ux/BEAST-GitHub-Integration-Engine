
import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";

import { ConsentService } from "./consent.service";
import type {
  ConsentEvaluationRequest,
  ConsentRecord,
} from "./consent.types";

export interface ConsentAuthenticatedPrincipal {
  actorId: string;
  actorType: "RESIDENT" | "STAFF" | "SYSTEM" | "INTEGRATION";
  permissions: string[];
}

export interface ConsentRequest extends Request {
  principal?: ConsentAuthenticatedPrincipal;
  correlationId?: string;
}

export type ConsentAuthenticationMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
) => void | Promise<void>;

const identifierSchema = z.string().trim().min(1).max(128);

const createConsentSchema = z.object({
  consent: z.object({
    consentId: identifierSchema,
    residentReference: identifierSchema,
    status: z.literal("ACTIVE"),
    scope: z.object({
      purposes: z.array(z.string().trim().min(1).max(100)).min(1),
      dataCategories: z.array(z.string().trim().min(1).max(100)).min(1),
      recipientIds: z.array(identifierSchema).min(1),
      permittedActions: z.array(
        z.enum(["READ", "TRANSMIT", "RECEIVE", "USE_FOR_REFERRAL"]),
      ).min(1),
    }),
    recipients: z.array(z.unknown()).min(1),
    evidence: z.array(z.unknown()).min(1),
    effectiveAt: z.coerce.date(),
    expiresAt: z.coerce.date().nullable().optional(),
    createdAt: z.coerce.date(),
    updatedAt: z.coerce.date(),
    version: z.number().int().positive(),
    supersedesConsentId: identifierSchema.nullable().optional(),
  }).strict(),
}).strict();

const evaluationSchema = z.object({
  residentReference: identifierSchema,
  recipientId: identifierSchema,
  purpose: z.string().trim().min(1).max(100),
  dataCategories: z.array(z.string().trim().min(1).max(100)).min(1),
  actions: z.array(
    z.enum(["READ", "TRANSMIT", "RECEIVE", "USE_FOR_REFERRAL"]),
  ).min(1),
  evaluatedAt: z.coerce.date().optional(),
}).strict();

const updateSchema = z.object({
  expectedVersion: z.number().int().positive(),
  changes: z.object({
    scope: z.unknown().optional(),
    recipients: z.array(z.unknown()).optional(),
    evidence: z.array(z.unknown()).optional(),
    expiresAt: z.coerce.date().nullable().optional(),
    supersedesConsentId: identifierSchema.nullable().optional(),
  }).strict(),
}).strict();

const withdrawalSchema = z.object({
  expectedVersion: z.number().int().positive(),
  reasonCode: z.string().trim().min(1).max(80),
}).strict();

function requirePrincipal(req: ConsentRequest): ConsentAuthenticatedPrincipal {
  if (!req.principal) {
    throw new Error("AUTHENTICATED_PRINCIPAL_REQUIRED");
  }

  return req.principal;
}

function requirePermission(
  principal: ConsentAuthenticatedPrincipal,
  permission: string,
): void {
  if (!principal.permissions.includes(permission)) {
    throw new Error("CONSENT_PERMISSION_DENIED");
  }
}

function parseBody<T>(
  schema: z.ZodType<T>,
  body: unknown,
): T {
  const result = schema.safeParse(body);

  if (!result.success) {
    throw new Error("INVALID_CONSENT_REQUEST");
  }

  return result.data;
}

function sendError(res: Response, error: unknown): void {
  const message = error instanceof Error ? error.message : "";

  const status =
    message === "CONSENT_NOT_FOUND" ? 404 :
    message === "CONSENT_PERMISSION_DENIED" ? 403 :
    message === "CONSENT_VERSION_CONFLICT" ? 409 :
    message === "AUTHENTICATED_PRINCIPAL_REQUIRED" ? 401 :
    message.startsWith("INVALID_") ? 400 :
    500;

  res.status(status).json({
    error: status === 500 ? "INTERNAL_SERVER_ERROR" : message,
  });
}

export function createConsentRouter(
  service: ConsentService,
  authenticate: ConsentAuthenticationMiddleware,
): Router {
  const router = Router();

  router.use(authenticate);

  router.post("/", async (req: ConsentRequest, res: Response) => {
    try {
      const principal = requirePrincipal(req);
      requirePermission(principal, "consent:create");

      const body = parseBody(createConsentSchema, req.body);

      const consent = await service.create({
        consent: body.consent as ConsentRecord,
        actorId: principal.actorId,
        actorType: principal.actorType,
        correlationId: req.correlationId,
      });

      res.status(201).json({
        consentId: consent.consentId,
        version: consent.version,
        status: consent.status,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/:consentId", async (req: ConsentRequest, res: Response) => {
    try {
      const principal = requirePrincipal(req);
      requirePermission(principal, "consent:read");

      const consentId = identifierSchema.parse(req.params.consentId);
      const consent = await service.getById(consentId);

      if (!consent) {
        res.status(404).json({ error: "CONSENT_NOT_FOUND" });
        return;
      }

      res.json(consent);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/evaluate", async (req: ConsentRequest, res: Response) => {
    try {
      const principal = requirePrincipal(req);
      requirePermission(principal, "consent:evaluate");

      const body = parseBody(evaluationSchema, req.body);

      const result = await service.evaluate(
        body as ConsentEvaluationRequest,
        {
          actorId: principal.actorId,
          actorType: principal.actorType,
          correlationId: req.correlationId,
        },
      );

      res.status(result.permitted ? 200 : 403).json(result);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/:consentId", async (req: ConsentRequest, res: Response) => {
    try {
      const principal = requirePrincipal(req);
      requirePermission(principal, "consent:update");

      const body = parseBody(updateSchema, req.body);
      const consentId = identifierSchema.parse(req.params.consentId);

      const updated = await service.update({
        consentId,
        expectedVersion: body.expectedVersion,
        changes: body.changes,
        actorId: principal.actorId,
        actorType: principal.actorType,
        correlationId: req.correlationId,
      });

      res.json({
        consentId: updated.consentId,
        version: updated.version,
        status: updated.status,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post(
    "/:consentId/withdraw",
    async (req: ConsentRequest, res: Response) => {
      try {
        const principal = requirePrincipal(req);
        requirePermission(principal, "consent:withdraw");

        if (
          principal.actorType !== "RESIDENT" &&
          principal.actorType !== "STAFF"
        ) {
          throw new Error("CONSENT_PERMISSION_DENIED");
        }

        const body = parseBody(withdrawalSchema, req.body);
        const consentId = identifierSchema.parse(req.params.consentId);

        const withdrawn = await service.withdraw({
          consentId,
          expectedVersion: body.expectedVersion,
          reasonCode: body.reasonCode,
          actorId: principal.actorId,
          actorType: principal.actorType,
          correlationId: req.correlationId,
        });

        res.json({
          consentId: withdrawn.consentId,
          version: withdrawn.version,
          status: withdrawn.status,
        });
      } catch (error) {
        sendError(res, error);
      }
    },
  );

  return router;
}

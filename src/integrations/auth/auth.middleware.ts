
import {
  NextFunction,
  Request,
  Response
} from "express";

import { randomUUID } from "node:crypto";

import {
  AuthEnvironment
} from "./auth.types";

import {
  AuthAuthenticationService,
  AuthenticationRequestContext
} from "./auth.authentication.service";

import { AuthAuditService } from "./auth.audit.service";

declare global {
  namespace Express {
    interface Request {
      authContext?: AuthenticationRequestContext;
    }
  }
}

export interface AuthenticationMiddlewareOptions {
  service: AuthAuthenticationService;
  audit: AuthAuditService;
  environment: AuthEnvironment;
  tokenHeaderName?: string;
  allowApiCredentialHeader?: boolean;
  apiCredentialHeaderName?: string;
  publicPaths?: string[];
}

function normalizeHeaderName(value: string): string {
  return value.trim().toLowerCase();
}

function getSingleHeader(
  request: Request,
  name: string
): string | undefined {
  const value = request.headers[normalizeHeaderName(name)];

  if (Array.isArray(value)) {
    return undefined;
  }

  return typeof value === "string" ? value.trim() : undefined;
}

function extractBearerToken(
  request: Request
): string | undefined {
  const authorization = getSingleHeader(
    request,
    "authorization"
  );

  if (!authorization) {
    return undefined;
  }

  const match = /^Bearer\s+([A-Za-z0-9._~-]+)$/i.exec(
    authorization
  );

  return match?.[1];
}

function isPublicPath(
  request: Request,
  publicPaths: string[]
): boolean {
  return publicPaths.some((path) => {
    if (request.path === path) {
      return true;
    }

    return false;
  });
}

function reject(
  response: Response,
  requestId: string,
  reason: string
): void {
  response.status(401).json({
    success: false,
    error: {
      code: "UNAUTHENTICATED",
      message: "Authentication is required.",
      requestId,
      reason
    }
  });
}

export function createAuthenticationMiddleware(
  options: AuthenticationMiddlewareOptions
) {
  const tokenHeaderName =
    options.tokenHeaderName ?? "authorization";

  const apiCredentialHeaderName =
    options.apiCredentialHeaderName ?? "x-beast-credential";

  return async function authenticationMiddleware(
    request: Request,
    response: Response,
    next: NextFunction
  ): Promise<void> {
    const requestId =
      getSingleHeader(request, "x-request-id") ??
      randomUUID();

    response.setHeader("x-request-id", requestId);

    if (isPublicPath(request, options.publicPaths ?? [])) {
      next();
      return;
    }

    const bearerToken = extractBearerToken(request);

    if (bearerToken) {
      const result = await options.service.authenticateToken(
        bearerToken,
        requestId
      );

      if (!result.authenticated || !result.context) {
        await options.audit.record({
          action: "TOKEN_VALIDATION_FAILED",
          outcome: "FAILURE",
          requestId,
          environment: options.environment,
          reasonCode: "TOKEN_REJECTED"
        });

        reject(
          response,
          requestId,
          "TOKEN_REJECTED"
        );

        return;
      }

      request.authContext = result.context;
      next();
      return;
    }

    if (options.allowApiCredentialHeader) {
      const credentialId = getSingleHeader(
        request,
        apiCredentialHeaderName
      );

      if (credentialId) {
        const result = await options.service.authenticate({
          requestId,
          credentialId,
          environment: options.environment
        } as never);

        if (!result.authenticated || !result.context) {
          await options.audit.record({
            action: "AUTHENTICATION_FAILED",
            outcome: "FAILURE",
            requestId,
            environment: options.environment,
            reasonCode: "CREDENTIAL_REJECTED"
          });

          reject(
            response,
            requestId,
            "CREDENTIAL_REJECTED"
          );

          return;
        }

        request.authContext = result.context;
        next();
        return;
      }
    }

    await options.audit.record({
      action: "AUTHENTICATION_FAILED",
      outcome: "FAILURE",
      requestId,
      environment: options.environment,
      reasonCode: "MISSING_CREDENTIAL"
    });

    reject(
      response,
      requestId,
      "MISSING_CREDENTIAL"
    );
  };
}

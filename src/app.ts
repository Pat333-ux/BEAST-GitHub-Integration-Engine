
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response
} from "express";
import cors from "cors";
import helmet from "helmet";
import pino from "pino";
import pinoHttp from "pino-http";

import { env } from "./config/env";
import { healthRouter } from "./health/health.routes";

/**
 * BEAST 3.0 — GitHub Integration Engine
 *
 * Express application composition.
 *
 * This module configures middleware and routes but does not
 * start the HTTP listener. Server startup belongs in server.ts.
 */

const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "req.headers.x-api-key",
      "req.headers.x-hub-signature-256",
      "req.body.password",
      "req.body.token",
      "req.body.secret",
      "req.body.client_secret",
      "req.body.access_token",
      "req.body.refresh_token"
    ],
    censor: "[REDACTED]"
  }
});

export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");

  app.set("trust proxy", false);

  // Security headers.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false
    })
  );

  // No cross-origin browser access is granted by default.
  // Configure explicit trusted origins when a UI is introduced.
  app.use(
    cors({
      origin: false,
      credentials: false
    })
  );

  // Request logging with sensitive header redaction.
  app.use(
    pinoHttp({
      logger,
      autoLogging: {
        ignore: (request) => request.url === "/health"
      },
      customLogLevel: (_request, response, error) => {
        if (error || response.statusCode >= 500) {
          return "error";
        }

        if (response.statusCode >= 400) {
          return "warn";
        }

        return "info";
      }
    })
  );

  // JSON parsing with a bounded request body.
  app.use(
    express.json({
      limit: env.WEBHOOK_MAX_BODY_BYTES,
      strict: true,
      type: "application/json"
    })
  );

  app.use(
    express.urlencoded({
      extended: false,
      limit: "32kb"
    })
  );

  // Basic request correlation identifier.
  app.use((request: Request, response: Response, next: NextFunction) => {
    const suppliedRequestId = request.header("x-request-id");

    const requestId =
      suppliedRequestId &&
      /^[a-zA-Z0-9._-]{1,100}$/.test(suppliedRequestId)
        ? suppliedRequestId
        : crypto.randomUUID();

    response.setHeader("x-request-id", requestId);

    response.locals.requestId = requestId;

    next();
  });

  // Health endpoint.
  app.use("/health", healthRouter);

  // Root service information.
  app.get("/", (_request: Request, response: Response) => {
    response.status(200).json({
      service: env.APP_NAME,
      version: env.APP_VERSION,
      status: "initialized",
      environment: env.NODE_ENV,
      integrationsEnabled: env.OUTBOUND_INTEGRATIONS_ENABLED,
      timestamp: new Date().toISOString()
    });
  });

  // API route placeholder.
  app.use("/api", (_request: Request, response: Response) => {
    response.status(404).json({
      error: {
        code: "API_ROUTE_NOT_FOUND",
        message: "The requested API endpoint does not exist."
      },
      requestId: response.locals.requestId
    });
  });

  // Central error handler.
  app.use(
    (
      error: Error & { status?: number },
      request: Request,
      response: Response,
      _next: NextFunction
    ) => {
      const statusCode =
        typeof error.status === "number" &&
        error.status >= 400 &&
        error.status <= 599
          ? error.status
          : 500;

      request.log?.error(
        {
          errorName: error.name,
          statusCode,
          requestId: response.locals.requestId
        },
        "Request processing failed"
      );

      response.status(statusCode).json({
        error: {
          code:
            statusCode === 500
              ? "INTERNAL_SERVER_ERROR"
              : "REQUEST_PROCESSING_ERROR",
          message:
            statusCode === 500
              ? "An unexpected server error occurred."
              : error.message
        },
        requestId: response.locals.requestId
      });
    }
  );

  return app;
}

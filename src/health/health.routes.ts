
import { Router, type Request, type Response } from "express";

import { env } from "../config/env";

/**
 * BEAST 3.0 — GitHub Integration Engine
 *
 * Health-check routes.
 *
 * Provides:
 * - Liveness check: confirms the process can respond.
 * - Readiness check: confirms the application is ready to receive traffic.
 *
 * These checks do not claim that external integrations are operational.
 */

export const healthRouter = Router();

healthRouter.get("/", (_request: Request, response: Response) => {
  response.status(200).json({
    status: "ok",
    service: env.APP_NAME,
    version: env.APP_VERSION,
    timestamp: new Date().toISOString()
  });
});

healthRouter.get(
  "/live",
  (_request: Request, response: Response) => {
    response.status(200).json({
      status: "alive",
      service: env.APP_NAME,
      timestamp: new Date().toISOString()
    });
  }
);

healthRouter.get(
  "/ready",
  (_request: Request, response: Response) => {
    if (env.MAINTENANCE_MODE) {
      response.status(503).json({
        status: "not_ready",
        reason: "maintenance_mode",
        service: env.APP_NAME,
        timestamp: new Date().toISOString()
      });

      return;
    }

    response.status(200).json({
      status: "ready",
      service: env.APP_NAME,
      timestamp: new Date().toISOString(),
      checks: {
        application: "available",
        externalIntegrations: env.OUTBOUND_INTEGRATIONS_ENABLED
          ? "enabled_not_verified"
          : "disabled",
        eventProcessing: env.EVENT_PROCESSING_ENABLED
          ? "enabled_not_verified"
          : "disabled"
      }
    });
  }
);

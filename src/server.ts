
import type { Server } from "node:http";

import { createApp } from "./app";
import { env } from "./config/env";

/**
 * BEAST 3.0 — GitHub Integration Engine
 *
 * HTTP server entry point.
 *
 * Responsibilities:
 * - Start the Express application.
 * - Report startup and listener errors.
 * - Handle operating-system shutdown signals.
 * - Close the HTTP server gracefully.
 */

const app = createApp();

let server: Server | undefined;
let isShuttingDown = false;

const SHUTDOWN_TIMEOUT_MS = 15000;

function startServer(): void {
  server = app.listen(env.APP_PORT, env.APP_HOST, () => {
    console.info(
      JSON.stringify({
        event: "SERVER_STARTED",
        service: env.APP_NAME,
        version: env.APP_VERSION,
        host: env.APP_HOST,
        port: env.APP_PORT,
        environment: env.NODE_ENV,
        timestamp: new Date().toISOString()
      })
    );
  });

  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error(
      JSON.stringify({
        event: "SERVER_ERROR",
        code: error.code,
        message: error.message,
        timestamp: new Date().toISOString()
      })
    );

    process.exitCode = 1;

    if (server?.listening) {
      server.close();
    }
  });
}

function shutdown(signal: string): void {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;

  console.info(
    JSON.stringify({
      event: "SERVER_SHUTDOWN_STARTED",
      signal,
      timestamp: new Date().toISOString()
    })
  );

  if (!server || !server.listening) {
    process.exitCode = 0;
    return;
  }

  const forceShutdownTimer = setTimeout(() => {
    console.error(
      JSON.stringify({
        event: "SERVER_SHUTDOWN_TIMEOUT",
        timeoutMs: SHUTDOWN_TIMEOUT_MS,
        timestamp: new Date().toISOString()
      })
    );

    server?.closeAllConnections();
    process.exitCode = 1;
  }, SHUTDOWN_TIMEOUT_MS);

  forceShutdownTimer.unref();

  server.close((error) => {
    clearTimeout(forceShutdownTimer);

    if (error) {
      console.error(
        JSON.stringify({
          event: "SERVER_SHUTDOWN_ERROR",
          message: error.message,
          timestamp: new Date().toISOString()
        })
      );

      process.exitCode = 1;
      return;
    }

    console.info(
      JSON.stringify({
        event: "SERVER_SHUTDOWN_COMPLETED",
        timestamp: new Date().toISOString()
      })
    );

    process.exitCode = 0;
  });
}

process.on("SIGTERM", () => {
  shutdown("SIGTERM");
});

process.on("SIGINT", () => {
  shutdown("SIGINT");
});

startServer();

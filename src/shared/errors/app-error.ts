
/**
 * BEAST 3.0 — GitHub Integration Engine
 *
 * Standard application error model.
 *
 * Provides consistent, structured errors across:
 * - API routes
 * - Webhook handlers
 * - External service adapters
 * - Event processing
 * - Authentication and authorization
 *
 * Never place passwords, API keys, access tokens, or resident
 * personally identifiable information in error messages.
 */

export interface AppErrorOptions {
  code: string;
  message: string;
  statusCode: number;
  expose?: boolean;
  retryable?: boolean;
  cause?: unknown;
  details?: Record<string, unknown>;
}

export class AppError extends Error {
  public readonly code: string;

  public readonly statusCode: number;

  public readonly expose: boolean;

  public readonly retryable: boolean;

  public readonly details?: Record<string, unknown>;

  public readonly timestamp: string;

  constructor(options: AppErrorOptions) {
    super(options.message, {
      cause: options.cause
    });

    this.name = "AppError";
    this.code = options.code;
    this.statusCode = options.statusCode;
    this.expose = options.expose ?? options.statusCode < 500;
    this.retryable = options.retryable ?? false;
    this.details = options.details;
    this.timestamp = new Date().toISOString();

    Object.setPrototypeOf(this, new.target.prototype);

    Error.captureStackTrace?.(this, AppError);
  }

  /**
   * Produces a safe API representation.
   * Internal errors are never exposed to external callers.
   */
  toResponse(): {
    error: {
      code: string;
      message: string;
      details?: Record<string, unknown>;
    };
  } {
    const safeMessage = this.expose
      ? this.message
      : "An unexpected server error occurred.";

    return {
      error: {
        code: this.expose ? this.code : "INTERNAL_SERVER_ERROR",
        message: safeMessage,
        ...(this.expose && this.details
          ? { details: this.details }
          : {})
      }
    };
  }
}

/**
 * Common application error factories.
 */

export const AppErrors = {
  badRequest(
    message = "The request is invalid."
  ): AppError {
    return new AppError({
      code: "BAD_REQUEST",
      message,
      statusCode: 400
    });
  },

  unauthorized(
    message = "Authentication is required."
  ): AppError {
    return new AppError({
      code: "UNAUTHORIZED",
      message,
      statusCode: 401
    });
  },

  forbidden(
    message = "You are not authorized to perform this action."
  ): AppError {
    return new AppError({
      code: "FORBIDDEN",
      message,
      statusCode: 403
    });
  },

  notFound(
    message = "The requested resource was not found."
  ): AppError {
    return new AppError({
      code: "NOT_FOUND",
      message,
      statusCode: 404
    });
  },

  conflict(
    message = "The request conflicts with the current resource state."
  ): AppError {
    return new AppError({
      code: "CONFLICT",
      message,
      statusCode: 409
    });
  },

  rateLimited(
    message = "Too many requests."
  ): AppError {
    return new AppError({
      code: "RATE_LIMITED",
      message,
      statusCode: 429,
      retryable: true
    });
  },

  integrationUnavailable(
    message = "The external integration is temporarily unavailable."
  ): AppError {
    return new AppError({
      code: "INTEGRATION_UNAVAILABLE",
      message,
      statusCode: 503,
      expose: true,
      retryable: true
    });
  },

  internal(
    cause?: unknown
  ): AppError {
    return new AppError({
      code: "INTERNAL_SERVER_ERROR",
      message: "An internal application error occurred.",
      statusCode: 500,
      expose: false,
      cause
    });
  }
};

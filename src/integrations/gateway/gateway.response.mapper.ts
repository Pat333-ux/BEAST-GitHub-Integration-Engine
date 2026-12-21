
import {
  GatewayResponse
} from "./gateway.types";

export interface GatewayResponseMetadata {
  requestId: string;
  timestamp: string;
  durationMs?: number;
  version?: string;
}

export interface GatewaySuccessPayload<T> {
  success: true;
  data: T;
  metadata: GatewayResponseMetadata;
}

export interface GatewayErrorDetail {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface GatewayErrorPayload {
  success: false;
  error: GatewayErrorDetail;
  metadata: GatewayResponseMetadata;
}

export interface GatewayResponseOptions {
  requestId: string;
  statusCode?: number;
  durationMs?: number;
  version?: string;
  headers?: Record<string, string>;
}

export class GatewayResponseMapperError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "INVALID_RESPONSE"
      | "INVALID_REQUEST_ID"
      | "INVALID_STATUS_CODE"
  ) {
    super(message);
    this.name = "GatewayResponseMapperError";
  }
}

const SECURITY_HEADERS: Record<string, string> = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "permissions-policy": "camera=(), microphone=(), geolocation=()"
};

function validateRequestId(requestId: string): void {
  if (
    !requestId ||
    requestId.length > 128 ||
    !/^[A-Za-z0-9._:-]+$/.test(requestId)
  ) {
    throw new GatewayResponseMapperError(
      "A valid request identifier is required.",
      "INVALID_REQUEST_ID"
    );
  }
}

function validateStatusCode(statusCode: number): void {
  if (
    !Number.isInteger(statusCode) ||
    statusCode < 200 ||
    statusCode > 599
  ) {
    throw new GatewayResponseMapperError(
      "HTTP response status code must be between 200 and 599.",
      "INVALID_STATUS_CODE"
    );
  }
}

function normalizeHeaders(
  supplied: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = {
    ...SECURITY_HEADERS
  };

  for (const [name, value] of Object.entries(supplied)) {
    const normalizedName = name.toLowerCase();

    if (
      !/^[a-z0-9-]+$/.test(normalizedName) ||
      /[\r\n]/.test(value)
    ) {
      throw new GatewayResponseMapperError(
        "Response contains an invalid HTTP header.",
        "INVALID_RESPONSE"
      );
    }

    // Security headers cannot be weakened by application handlers.
    if (
      Object.prototype.hasOwnProperty.call(
        SECURITY_HEADERS,
        normalizedName
      )
    ) {
      continue;
    }

    headers[normalizedName] = value;
  }

  return headers;
}

function createMetadata(
  options: GatewayResponseOptions
): GatewayResponseMetadata {
  validateRequestId(options.requestId);

  if (
    options.durationMs !== undefined &&
    (!Number.isFinite(options.durationMs) ||
      options.durationMs < 0)
  ) {
    throw new GatewayResponseMapperError(
      "Response duration must be a non-negative number.",
      "INVALID_RESPONSE"
    );
  }

  return {
    requestId: options.requestId,
    timestamp: new Date().toISOString(),
    durationMs: options.durationMs,
    version: options.version
  };
}

export class GatewayResponseMapper {
  success<T>(
    data: T,
    options: GatewayResponseOptions
  ): GatewayResponse {
    const statusCode = options.statusCode ?? 200;
    validateStatusCode(statusCode);

    if (statusCode >= 400) {
      throw new GatewayResponseMapperError(
        "Success responses cannot use error status codes.",
        "INVALID_STATUS_CODE"
      );
    }

    const payload: GatewaySuccessPayload<T> = {
      success: true,
      data,
      metadata: createMetadata(options)
    };

    return {
      statusCode,
      headers: normalizeHeaders({
        "content-type": "application/json",
        "x-request-id": options.requestId,
        ...options.headers
      }),
      body: payload
    };
  }

  error(
    error: GatewayErrorDetail,
    options: GatewayResponseOptions
  ): GatewayResponse {
    const statusCode = options.statusCode ?? 500;
    validateStatusCode(statusCode);

    if (statusCode < 400) {
      throw new GatewayResponseMapperError(
        "Error responses must use an error status code.",
        "INVALID_STATUS_CODE"
      );
    }

    if (
      !error.code ||
      !error.message ||
      error.message.length > 500
    ) {
      throw new GatewayResponseMapperError(
        "Error response requires a code and a message of at most 500 characters.",
        "INVALID_RESPONSE"
      );
    }

    const payload: GatewayErrorPayload = {
      success: false,
      error: {
        code: error.code,
        message: error.message
      },
      metadata: createMetadata(options)
    };

    return {
      statusCode,
      headers: normalizeHeaders({
        "content-type": "application/json",
        "x-request-id": options.requestId,
        ...options.headers
      }),
      body: payload
    };
  }

  notFound(
    requestId: string
  ): GatewayResponse {
    return this.error(
      {
        code: "ROUTE_NOT_FOUND",
        message: "The requested API resource was not found."
      },
      {
        requestId,
        statusCode: 404
      }
    );
  }

  unauthorized(
    requestId: string
  ): GatewayResponse {
    return this.error(
      {
        code: "UNAUTHORIZED",
        message: "Authentication is required to access this resource."
      },
      {
        requestId,
        statusCode: 401
      }
    );
  }

  forbidden(
    requestId: string
  ): GatewayResponse {
    return this.error(
      {
        code: "FORBIDDEN",
        message: "The authenticated principal cannot access this resource."
      },
      {
        requestId,
        statusCode: 403
      }
    );
  }

  rateLimited(
    requestId: string,
    retryAfterSeconds: number
  ): GatewayResponse {
    if (
      !Number.isInteger(retryAfterSeconds) ||
      retryAfterSeconds < 1
    ) {
      throw new GatewayResponseMapperError(
        "Retry-after must be a positive integer.",
        "INVALID_RESPONSE"
      );
    }

    return this.error(
      {
        code: "RATE_LIMITED",
        message: "The request limit has been exceeded."
      },
      {
        requestId,
        statusCode: 429,
        headers: {
          "retry-after": String(retryAfterSeconds)
        }
      }
    );
  }

  serviceUnavailable(
    requestId: string
  ): GatewayResponse {
    return this.error(
      {
        code: "SERVICE_UNAVAILABLE",
        message: "The service is temporarily unavailable."
      },
      {
        requestId,
        statusCode: 503
      }
    );
  }
}

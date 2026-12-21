
import { z } from "zod";

/**
 * BEAST 3.0 — GitHub Integration Engine
 *
 * Central environment configuration and validation.
 *
 * Security principles:
 * - Validate configuration before application startup.
 * - Never log secret values.
 * - Reject invalid environment settings.
 * - Keep external integrations disabled by default.
 */

const emptyToUndefined = (value: unknown): unknown => {
  if (typeof value === "string" && value.trim() === "") {
    return undefined;
  }

  return value;
};

const booleanFromEnvironment = z.preprocess(
  (value: unknown) => {
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();

      if (normalized === "true") return true;
      if (normalized === "false") return false;
    }

    return value;
  },
  z.boolean()
);

const optionalSecret = z.preprocess(
  emptyToUndefined,
  z.string().min(1).optional()
);

const positiveInteger = (defaultValue: number, maximum: number) =>
  z.coerce
    .number()
    .int()
    .positive()
    .max(maximum)
    .default(defaultValue);

const environmentSchema = z.object({
  // Application
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  APP_NAME: z.string().min(1).default("beast-github-integration-engine"),

  APP_VERSION: z.string().min(1).default("1.0.0"),

  APP_PORT: positiveInteger(4010, 65535),

  APP_HOST: z.string().min(1).default("127.0.0.1"),

  APP_BASE_URL: z.string().url().default("http://127.0.0.1:4010"),

  // Logging
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),

  LOG_REDACT_SENSITIVE_DATA: booleanFromEnvironment.default(true),

  // Database
  DATABASE_URL: z.preprocess(
    emptyToUndefined,
    z.string().min(1).optional()
  ),

  DATABASE_CONNECTION_TIMEOUT_MS: positiveInteger(5000, 120000),

  DATABASE_POOL_MAX: positiveInteger(10, 100),

  // Webhook security
  WEBHOOK_SIGNATURE_REQUIRED: booleanFromEnvironment.default(true),

  WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS: positiveInteger(300, 3600),

  WEBHOOK_MAX_BODY_BYTES: positiveInteger(1048576, 10485760),

  WEBHOOK_IDEMPOTENCY_WINDOW_SECONDS: positiveInteger(86400, 604800),

  GITHUB_WEBHOOK_SECRET: optionalSecret,

  // API security
  API_AUTHENTICATION_REQUIRED: booleanFromEnvironment.default(true),

  API_REQUEST_TIMEOUT_MS: positiveInteger(15000, 120000),

  API_RATE_LIMIT_WINDOW_MS: positiveInteger(60000, 3600000),

  API_RATE_LIMIT_MAX_REQUESTS: positiveInteger(100, 10000),

  // External integration defaults
  INTEGRATION_CONNECT_TIMEOUT_MS: positiveInteger(5000, 120000),

  INTEGRATION_REQUEST_TIMEOUT_MS: positiveInteger(15000, 120000),

  INTEGRATION_MAX_RETRIES: z.coerce.number().int().min(0).max(10).default(3),

  INTEGRATION_RETRY_BASE_DELAY_MS: positiveInteger(1000, 60000),

  INTEGRATION_RETRY_MAX_DELAY_MS: positiveInteger(30000, 300000),

  // Event processing
  EVENT_PROCESSING_ENABLED: booleanFromEnvironment.default(false),

  EVENT_WORKER_CONCURRENCY: positiveInteger(5, 100),

  EVENT_MAX_ATTEMPTS: positiveInteger(5, 20),

  // Privacy and audit
  AUDIT_LOGGING_ENABLED: booleanFromEnvironment.default(true),

  PII_LOGGING_ALLOWED: booleanFromEnvironment.default(false),

  DATA_RETENTION_DAYS: positiveInteger(365, 36500),

  CONSENT_ENFORCEMENT_ENABLED: booleanFromEnvironment.default(true),

  // GitHub integration
  GITHUB_APP_ID: optionalSecret,

  GITHUB_PRIVATE_KEY: optionalSecret,

  GITHUB_INSTALLATION_ID: optionalSecret,

  // Government integration placeholders
  FSSA_API_BASE_URL: z.preprocess(
    emptyToUndefined,
    z.string().url().optional()
  ),

  FSSA_API_CLIENT_ID: optionalSecret,

  FSSA_API_CLIENT_SECRET: optionalSecret,

  CMS_API_BASE_URL: z.preprocess(
    emptyToUndefined,
    z.string().url().optional()
  ),

  CMS_API_CLIENT_ID: optionalSecret,

  CMS_API_CLIENT_SECRET: optionalSecret,

  HUD_API_BASE_URL: z.preprocess(
    emptyToUndefined,
    z.string().url().optional()
  ),

  HUD_API_CLIENT_ID: optionalSecret,

  HUD_API_CLIENT_SECRET: optionalSecret,

  // Notifications
  EMAIL_PROVIDER: z.preprocess(emptyToUndefined, z.string().optional()),

  EMAIL_API_KEY: optionalSecret,

  SMS_PROVIDER: z.preprocess(emptyToUndefined, z.string().optional()),

  SMS_API_KEY: optionalSecret,

  // Operational controls
  OUTBOUND_INTEGRATIONS_ENABLED: booleanFromEnvironment.default(false),

  PRODUCTION_INTEGRATIONS_ENABLED: booleanFromEnvironment.default(false),

  MAINTENANCE_MODE: booleanFromEnvironment.default(false)
});

const parsedEnvironment = environmentSchema.safeParse(process.env);

if (!parsedEnvironment.success) {
  const configurationErrors = parsedEnvironment.error.issues.map((issue) => ({
    variable: issue.path.join("."),
    problem: issue.message
  }));

  throw new Error(
    [
      "BEAST Integration Engine configuration validation failed.",
      "Correct the following environment settings:",
      JSON.stringify(configurationErrors, null, 2)
    ].join("\n")
  );
}

/**
 * Additional cross-variable safety checks.
 */
const validatedEnvironment = parsedEnvironment.data;

if (
  validatedEnvironment.OUTBOUND_INTEGRATIONS_ENABLED &&
  !validatedEnvironment.AUDIT_LOGGING_ENABLED
) {
  throw new Error(
    "Unsafe configuration: outbound integrations require audit logging."
  );
}

if (
  validatedEnvironment.OUTBOUND_INTEGRATIONS_ENABLED &&
  !validatedEnvironment.CONSENT_ENFORCEMENT_ENABLED
) {
  throw new Error(
    "Unsafe configuration: outbound integrations require consent enforcement."
  );
}

if (
  validatedEnvironment.PRODUCTION_INTEGRATIONS_ENABLED &&
  validatedEnvironment.NODE_ENV !== "production"
) {
  throw new Error(
    "Production integrations can only be enabled in the production environment."
  );
}

if (
  validatedEnvironment.NODE_ENV === "production" &&
  validatedEnvironment.APP_HOST === "0.0.0.0" &&
  !validatedEnvironment.API_AUTHENTICATION_REQUIRED
) {
  throw new Error(
    "Unsafe configuration: public production binding requires API authentication."
  );
}

/**
 * Export validated configuration.
 *
 * Application modules should import this object instead of
 * reading process.env directly.
 */
export const env = Object.freeze(validatedEnvironment);

export type Environment = typeof env;

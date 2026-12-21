
import { z } from "zod";

const identifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .regex(/^[a-zA-Z0-9._:-]+$/);

const timestampSchema = z
  .string()
  .datetime({ offset: true });

const permissionSchema = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .regex(/^[a-zA-Z0-9._:-]+$/);

const headerNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[!#$%&'*+.^_`|~0-9a-zA-Z-]+$/);

export const gatewayEnvironmentSchema = z.enum([
  "development",
  "test",
  "staging",
  "production",
]);

export const gatewayRequestMethodSchema = z.enum([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);

export const gatewayRequestSourceSchema = z.enum([
  "INTERNAL_BEAST_SERVICE",
  "AUTHORIZED_EXTERNAL_SYSTEM",
  "STAFF_PORTAL",
  "SYSTEM_WORKER",
]);

export const gatewayAuthenticationMethodSchema = z.enum([
  "JWT",
  "API_KEY",
  "MUTUAL_TLS",
  "SERVICE_IDENTITY",
  "SESSION",
]);

export const gatewayDataClassificationSchema = z.enum([
  "PUBLIC",
  "INTERNAL",
  "CONFIDENTIAL",
  "RESTRICTED",
]);

export const gatewayRequestContextSchema = z.object({
  requestId: identifierSchema,
  correlationId: identifierSchema,
  timestamp: timestampSchema,
  environment: gatewayEnvironmentSchema,
  source: gatewayRequestSourceSchema,
  method: gatewayRequestMethodSchema,
  path: z
    .string()
    .min(1)
    .max(2048)
    .startsWith("/"),
  clientIp: z.string().max(100).optional(),
  userAgent: z.string().max(500).optional(),
}).strict();

export const gatewayAuthenticatedPrincipalSchema = z.object({
  principalId: identifierSchema,

  principalType: z.enum([
    "USER",
    "SERVICE",
    "EXTERNAL_SYSTEM",
    "STAFF",
  ]),

  authenticationMethod:
    gatewayAuthenticationMethodSchema,

  integrationId: identifierSchema.optional(),

  roles: z.array(identifierSchema).max(100),

  permissions: z.array(permissionSchema).max(500),

  authenticatedAt: timestampSchema,

  expiresAt: timestampSchema.optional(),

  authorizationReference:
    z.string().trim().min(1).max(500).optional(),
}).strict().superRefine((principal, context) => {
  if (
    principal.expiresAt &&
    Date.parse(principal.expiresAt) <=
      Date.parse(principal.authenticatedAt)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["expiresAt"],
      message: "Principal expiry must follow authentication time.",
    });
  }

  if (
    principal.principalType === "EXTERNAL_SYSTEM" &&
    !principal.integrationId
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["integrationId"],
      message: "External system principals require an integration ID.",
    });
  }
});

export const gatewayRouteDefinitionSchema = z.object({
  id: identifierSchema,

  name: z.string().trim().min(1).max(200),

  method: gatewayRequestMethodSchema,

  pathPattern: z
    .string()
    .min(1)
    .max(2048)
    .startsWith("/"),

  integrationId: identifierSchema.optional(),

  requiredPermissions: z
    .array(permissionSchema)
    .max(100),

  allowedSources: z
    .array(gatewayRequestSourceSchema)
    .min(1)
    .max(4),

  maximumRequestBytes: z
    .number()
    .int()
    .min(1)
    .max(10_485_760),

  timeoutMs: z
    .number()
    .int()
    .min(100)
    .max(120_000),

  enabled: z.boolean(),

  classification: gatewayDataClassificationSchema,

  rateLimitPolicyId: identifierSchema.optional(),
}).strict();

export const gatewayRateLimitPolicySchema = z.object({
  id: identifierSchema,

  name: z.string().trim().min(1).max(200),

  maximumRequests: z
    .number()
    .int()
    .min(1)
    .max(100_000),

  windowSeconds: z
    .number()
    .int()
    .min(1)
    .max(86_400),

  burstLimit: z
    .number()
    .int()
    .min(1)
    .max(10_000),

  keyStrategy: z.enum([
    "PRINCIPAL",
    "INTEGRATION",
    "IP_ADDRESS",
    "ROUTE",
  ]),

  enabled: z.boolean(),
}).strict().superRefine((policy, context) => {
  if (policy.burstLimit > policy.maximumRequests) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["burstLimit"],
      message: "Burst limit cannot exceed maximum requests.",
    });
  }
});

export const gatewayRequestHeadersSchema = z
  .record(headerNameSchema, z.union([
    z.string().max(8192),
    z.array(z.string().max(8192)).max(20),
  ]))
  .refine(
    (headers) =>
      Object.keys(headers).length <= 100,
    "Too many request headers."
  );

export const gatewayRequestSchema = z.object({
  context: gatewayRequestContextSchema,

  headers: gatewayRequestHeadersSchema,

  query: z.record(
    z.string().max(200),
    z.union([
      z.string().max(4096),
      z.array(z.string().max(4096)).max(100),
    ])
  ),

  pathParameters: z.record(
    identifierSchema,
    z.string().max(2048)
  ),

  body: z.unknown().optional(),

  rawBody: z.instanceof(Uint8Array).optional(),

  principal:
    gatewayAuthenticatedPrincipalSchema.optional(),
}).strict();

export const gatewayAuthorizationDecisionSchema = z.object({
  allowed: z.boolean(),

  principalId: identifierSchema,

  requiredPermissions: z.array(permissionSchema),

  missingPermissions: z.array(permissionSchema),

  reasonCode: identifierSchema.optional(),

  authorizationReference:
    z.string().trim().min(1).max(500).optional(),
}).strict().superRefine((decision, context) => {
  if (
    decision.allowed &&
    decision.missingPermissions.length > 0
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["missingPermissions"],
      message: "An allowed decision cannot have missing permissions.",
    });
  }
});

export const gatewayRateLimitDecisionSchema = z.object({
  allowed: z.boolean(),

  limit: z.number().int().min(1),

  remaining: z.number().int().min(0),

  resetAt: timestampSchema,

  retryAfterSeconds: z.number().int().positive().optional(),
}).strict().superRefine((decision, context) => {
  if (decision.remaining > decision.limit) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["remaining"],
      message: "Remaining requests cannot exceed the limit.",
    });
  }

  if (
    decision.allowed &&
    decision.retryAfterSeconds !== undefined
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["retryAfterSeconds"],
      message: "Allowed decisions cannot require retry delays.",
    });
  }
});

export const gatewayResponseSchema = z.object({
  requestId: identifierSchema,

  correlationId: identifierSchema,

  statusCode: z.number().int().min(100).max(599),

  headers: z.record(
    headerNameSchema,
    z.string().max(8192)
  ),

  body: z.unknown().optional(),

  durationMs: z.number().finite().min(0),

  completedAt: timestampSchema,
}).strict();

export const gatewayConfigurationSchema = z.object({
  environment: gatewayEnvironmentSchema,

  requestTimeoutMs: z
    .number()
    .int()
    .min(100)
    .max(120_000),

  maximumRequestBytes: z
    .number()
    .int()
    .min(1024)
    .max(10_485_760),

  maximumResponseBytes: z
    .number()
    .int()
    .min(1024)
    .max(10_485_760),

  trustProxy: z.boolean().default(false),

  enableExternalTraffic: z.boolean().default(false),

  enableDevelopmentRoutes: z.boolean().default(false),

  requireCorrelationId: z.boolean().default(true),
}).strict().superRefine((config, context) => {
  if (
    config.environment === "production" &&
    config.enableDevelopmentRoutes
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["enableDevelopmentRoutes"],
      message: "Development routes cannot be enabled in production.",
    });
  }

  if (
    config.environment !== "production" &&
    config.enableExternalTraffic
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["enableExternalTraffic"],
      message: "External production traffic must be enabled only after production approval.",
    });
  }
});

export type GatewayRequestContextInput =
  z.infer<typeof gatewayRequestContextSchema>;

export type GatewayPrincipalInput =
  z.infer<typeof gatewayAuthenticatedPrincipalSchema>;

export type GatewayRouteDefinitionInput =
  z.infer<typeof gatewayRouteDefinitionSchema>;

export type GatewayRateLimitPolicyInput =
  z.infer<typeof gatewayRateLimitPolicySchema>;

export type GatewayConfigurationInput =
  z.infer<typeof gatewayConfigurationSchema>;

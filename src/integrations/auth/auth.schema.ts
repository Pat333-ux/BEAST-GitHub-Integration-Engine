
import { z } from "zod";

const identifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);

const timestampSchema = z
  .string()
  .datetime({ offset: true });

const environmentSchema = z.enum([
  "DEVELOPMENT",
  "TEST",
  "STAGING",
  "PRODUCTION"
]);

const principalTypeSchema = z.enum([
  "INTERNAL_USER",
  "EXTERNAL_SYSTEM",
  "SERVICE_ACCOUNT"
]);

const credentialTypeSchema = z.enum([
  "API_KEY",
  "BEARER_TOKEN",
  "JWT",
  "CLIENT_CERTIFICATE",
  "SERVICE_TOKEN"
]);

const credentialStatusSchema = z.enum([
  "ACTIVE",
  "EXPIRED",
  "REVOKED",
  "SUSPENDED"
]);

const scopeSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/);

const roleSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/);

export const authPrincipalSchema = z.object({
  id: identifierSchema,
  type: principalTypeSchema,
  displayName: z.string().trim().min(1).max(200),
  integrationId: identifierSchema.optional(),
  subjectId: identifierSchema.optional(),
  roles: z.array(roleSchema).max(100),
  permissions: z.array(scopeSchema).max(500),
  authenticatedAt: timestampSchema,
  expiresAt: timestampSchema.optional(),
  environment: environmentSchema,
  credentialId: identifierSchema
}).strict().superRefine((principal, context) => {
  if (
    principal.type === "EXTERNAL_SYSTEM" &&
    !principal.integrationId
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["integrationId"],
      message: "External system principals require an integration ID."
    });
  }

  if (
    principal.expiresAt &&
    Date.parse(principal.expiresAt) <=
      Date.parse(principal.authenticatedAt)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["expiresAt"],
      message: "Principal expiration must follow authentication time."
    });
  }
});

export const authCredentialSchema = z.object({
  id: identifierSchema,
  type: credentialTypeSchema,
  principalId: identifierSchema,
  integrationId: identifierSchema.optional(),
  status: credentialStatusSchema,
  secretReference: z.string().trim().min(1).max(512),
  createdAt: timestampSchema,
  expiresAt: timestampSchema.optional(),
  lastRotatedAt: timestampSchema.optional(),
  revokedAt: timestampSchema.optional(),
  scopes: z.array(scopeSchema).max(500),
  environment: environmentSchema
}).strict().superRefine((credential, context) => {
  if (
    credential.status === "REVOKED" &&
    !credential.revokedAt
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["revokedAt"],
      message: "Revoked credentials require a revocation timestamp."
    });
  }

  if (
    credential.type === "API_KEY" ||
    credential.type === "SERVICE_TOKEN"
  ) {
    if (!credential.secretReference.startsWith("secret://")) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["secretReference"],
        message: "Credential secrets must use a protected secret reference."
      });
    }
  }

  if (
    credential.expiresAt &&
    Date.parse(credential.expiresAt) <=
      Date.parse(credential.createdAt)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["expiresAt"],
      message: "Credential expiration must follow creation time."
    });
  }
});

export const authTokenClaimsSchema = z.object({
  issuer: z.string().url().max(512),
  subject: identifierSchema,
  audience: z.union([
    z.string().min(1).max(512),
    z.array(z.string().min(1).max(512)).min(1).max(20)
  ]),
  issuedAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().positive(),
  notBefore: z.number().int().nonnegative().optional(),
  tokenId: identifierSchema.optional(),
  scopes: z.array(scopeSchema).max(500),
  roles: z.array(roleSchema).max(100).optional(),
  integrationId: identifierSchema.optional(),
  environment: environmentSchema
}).strict().superRefine((claims, context) => {
  if (claims.expiresAt <= claims.issuedAt) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["expiresAt"],
      message: "Token expiration must follow issue time."
    });
  }

  if (
    claims.notBefore !== undefined &&
    claims.notBefore > claims.expiresAt
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["notBefore"],
      message: "Token activation cannot follow expiration."
    });
  }

  if (
    claims.integrationId &&
    !claims.subject
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["subject"],
      message: "Integration tokens require a subject."
    });
  }
});

export const authAuthenticationRequestSchema = z.object({
  credential: z.string().min(1).max(16_384),
  environment: environmentSchema,
  requestId: identifierSchema
}).strict();

export const authCredentialRotationRequestSchema = z.object({
  credentialId: identifierSchema,
  requestedBy: identifierSchema,
  reason: z.string().trim().min(5).max(1_000),
  requestedAt: timestampSchema
}).strict();

export const authRevocationRequestSchema = z.object({
  credentialId: identifierSchema,
  revokedBy: identifierSchema,
  reason: z.string().trim().min(5).max(1_000),
  revokedAt: timestampSchema
}).strict();

export const authAuditEventSchema = z.object({
  eventId: identifierSchema,
  eventType: z.enum([
    "AUTHENTICATION_SUCCESS",
    "AUTHENTICATION_FAILURE",
    "CREDENTIAL_CREATED",
    "CREDENTIAL_ROTATED",
    "CREDENTIAL_REVOKED",
    "TOKEN_REJECTED"
  ]),
  principalId: identifierSchema.optional(),
  credentialId: identifierSchema.optional(),
  integrationId: identifierSchema.optional(),
  requestId: identifierSchema.optional(),
  reason: z.string().max(500).optional(),
  occurredAt: timestampSchema,
  environment: environmentSchema
}).strict();

export type AuthPrincipalInput =
  z.infer<typeof authPrincipalSchema>;

export type AuthCredentialInput =
  z.infer<typeof authCredentialSchema>;

export type AuthTokenClaimsInput =
  z.infer<typeof authTokenClaimsSchema>;

export type AuthAuthenticationRequestInput =
  z.infer<typeof authAuthenticationRequestSchema>;

export type AuthCredentialRotationRequestInput =
  z.infer<typeof authCredentialRotationRequestSchema>;

export type AuthRevocationRequestInput =
  z.infer<typeof authRevocationRequestSchema>;

export type AuthAuditEventInput =
  z.infer<typeof authAuditEventSchema>;


export type AuthPrincipalType =
  | "INTERNAL_USER"
  | "EXTERNAL_SYSTEM"
  | "SERVICE_ACCOUNT";

export type AuthCredentialType =
  | "API_KEY"
  | "BEARER_TOKEN"
  | "JWT"
  | "CLIENT_CERTIFICATE"
  | "SERVICE_TOKEN";

export type AuthTokenStatus =
  | "ACTIVE"
  | "EXPIRED"
  | "REVOKED"
  | "SUSPENDED";

export type AuthEnvironment =
  | "DEVELOPMENT"
  | "TEST"
  | "STAGING"
  | "PRODUCTION";

export interface AuthPrincipal {
  id: string;
  type: AuthPrincipalType;
  displayName: string;
  integrationId?: string;
  subjectId?: string;
  roles: string[];
  permissions: string[];
  authenticatedAt: string;
  expiresAt?: string;
  environment: AuthEnvironment;
  credentialId: string;
}

export interface AuthCredential {
  id: string;
  type: AuthCredentialType;
  principalId: string;
  integrationId?: string;
  status: AuthTokenStatus;
  secretReference: string;
  createdAt: string;
  expiresAt?: string;
  lastRotatedAt?: string;
  revokedAt?: string;
  scopes: string[];
  environment: AuthEnvironment;
}

export interface AuthTokenClaims {
  issuer: string;
  subject: string;
  audience: string | string[];
  issuedAt: number;
  expiresAt: number;
  notBefore?: number;
  tokenId?: string;
  scopes: string[];
  roles?: string[];
  integrationId?: string;
  environment: AuthEnvironment;
}

export interface AuthTokenValidationResult {
  valid: boolean;
  principal?: AuthPrincipal;
  claims?: AuthTokenClaims;
  failureReason?: AuthFailureReason;
}

export type AuthFailureReason =
  | "MISSING_CREDENTIAL"
  | "INVALID_CREDENTIAL"
  | "EXPIRED_CREDENTIAL"
  | "REVOKED_CREDENTIAL"
  | "SUSPENDED_CREDENTIAL"
  | "INVALID_SIGNATURE"
  | "INVALID_ISSUER"
  | "INVALID_AUDIENCE"
  | "INVALID_SUBJECT"
  | "TOKEN_NOT_YET_VALID"
  | "TOKEN_REPLAYED"
  | "ENVIRONMENT_MISMATCH"
  | "INTEGRATION_MISMATCH"
  | "INSUFFICIENT_SCOPE"
  | "PRINCIPAL_NOT_FOUND"
  | "CREDENTIAL_NOT_FOUND"
  | "AUTHENTICATION_SERVICE_UNAVAILABLE";

export interface AuthenticatedRequestContext {
  principal: AuthPrincipal;
  requestId: string;
  authenticatedAt: string;
  credentialType: AuthCredentialType;
  sourceAddress?: string;
}

export interface AuthAuthenticationResult {
  authenticated: boolean;
  context?: AuthenticatedRequestContext;
  failureReason?: AuthFailureReason;
}

export interface AuthCredentialRotationRequest {
  credentialId: string;
  requestedBy: string;
  reason: string;
  requestedAt: string;
}

export interface AuthCredentialRotationResult {
  credentialId: string;
  previousCredentialRevoked: boolean;
  newCredentialCreated: boolean;
  completedAt: string;
}

export interface AuthRevocationRequest {
  credentialId: string;
  revokedBy: string;
  reason: string;
  revokedAt: string;
}

export interface AuthAuditEvent {
  eventId: string;
  eventType:
    | "AUTHENTICATION_SUCCESS"
    | "AUTHENTICATION_FAILURE"
    | "CREDENTIAL_CREATED"
    | "CREDENTIAL_ROTATED"
    | "CREDENTIAL_REVOKED"
    | "TOKEN_REJECTED";
  principalId?: string;
  credentialId?: string;
  integrationId?: string;
  requestId?: string;
  reason?: string;
  occurredAt: string;
  environment: AuthEnvironment;
}

export interface AuthProvider {
  authenticate(
    credential: string,
    environment: AuthEnvironment
  ): Promise<AuthAuthenticationResult>;
}

export interface AuthCredentialRepository {
  findById(id: string): Promise<AuthCredential | null>;

  findByPrincipalId(
    principalId: string
  ): Promise<AuthCredential[]>;

  revoke(
    credentialId: string,
    revokedAt: string
  ): Promise<void>;
}

export interface AuthPrincipalRepository {
  findById(id: string): Promise<AuthPrincipal | null>;

  findByIntegrationId(
    integrationId: string
  ): Promise<AuthPrincipal | null>;
}

export interface AuthAuditRepository {
  append(event: AuthAuditEvent): Promise<void>;
}

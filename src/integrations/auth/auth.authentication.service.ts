
import {
  AuthAuthenticationResult,
  AuthAuthenticationRequest,
  AuthCredentialRepository,
  AuthPrincipalRepository,
  AuthEnvironment,
  AuthProvider,
  AuthTokenValidationResult
} from "./auth.types";

import { AuthCredentialService } from "./auth.credential.service";
import { AuthTokenService } from "./auth.token.service";

export interface AuthenticationServiceConfig {
  environment: AuthEnvironment;
  allowedClockSkewSeconds: number;
}

export interface AuthenticationServiceDependencies {
  credentials: AuthCredentialRepository;
  principals: AuthPrincipalRepository;
  credentialService: AuthCredentialService;
  tokenService: AuthTokenService;
  providers: AuthProvider[];
  config: AuthenticationServiceConfig;
}

export interface AuthenticationRequestContext {
  requestId: string;
  receivedAt: string;
  environment: AuthEnvironment;
  principalId: string;
  principalType: string;
  integrationId?: string;
  credentialId?: string;
  scopes: string[];
  authenticatedAt: string;
}

export interface AuthenticationServiceResult {
  authenticated: boolean;
  context?: AuthenticationRequestContext;
  reason?: string;
}

export class AuthAuthenticationService {
  constructor(
    private readonly dependencies: AuthenticationServiceDependencies
  ) {}

  async authenticate(
    request: AuthAuthenticationRequest
  ): Promise<AuthenticationServiceResult> {
    const receivedAt = new Date().toISOString();

    if (
      !request ||
      !request.credentialId ||
      !request.environment
    ) {
      return {
        authenticated: false,
        reason: "INVALID_AUTHENTICATION_REQUEST"
      };
    }

    if (
      request.environment !==
      this.dependencies.config.environment
    ) {
      return {
        authenticated: false,
        reason: "ENVIRONMENT_MISMATCH"
      };
    }

    if (
      !Number.isInteger(
        this.dependencies.config.allowedClockSkewSeconds
      ) ||
      this.dependencies.config.allowedClockSkewSeconds < 0 ||
      this.dependencies.config.allowedClockSkewSeconds > 300
    ) {
      return {
        authenticated: false,
        reason: "INVALID_AUTHENTICATION_CONFIGURATION"
      };
    }

    const credentialResult =
      await this.dependencies.credentialService.validate({
        credentialId: request.credentialId,
        environment: request.environment
      });

    if (!credentialResult.valid || !credentialResult.credential) {
      return {
        authenticated: false,
        reason: credentialResult.reason ?? "CREDENTIAL_REJECTED"
      };
    }

    const credential = credentialResult.credential;

    const principal =
      await this.dependencies.principals.findById(
        credential.principalId
      );

    if (!principal || !principal.enabled) {
      return {
        authenticated: false,
        reason: "PRINCIPAL_NOT_ACTIVE"
      };
    }

    if (principal.environment !== request.environment) {
      return {
        authenticated: false,
        reason: "PRINCIPAL_ENVIRONMENT_MISMATCH"
      };
    }

    const provider = this.dependencies.providers.find(
      (candidate) => candidate.credentialType === credential.type
    );

    if (!provider) {
      return {
        authenticated: false,
        reason: "AUTHENTICATION_PROVIDER_NOT_CONFIGURED"
      };
    }

    let providerResult: AuthAuthenticationResult;

    try {
      providerResult = await provider.authenticate(request);
    } catch {
      return {
        authenticated: false,
        reason: "AUTHENTICATION_PROVIDER_FAILURE"
      };
    }

    if (!providerResult.authenticated) {
      return {
        authenticated: false,
        reason: providerResult.reason ?? "AUTHENTICATION_FAILED"
      };
    }

    const providerContext = providerResult.context;

    if (
      !providerContext ||
      providerContext.principalId !== principal.id ||
      providerContext.environment !== request.environment
    ) {
      return {
        authenticated: false,
        reason: "AUTHENTICATION_CONTEXT_MISMATCH"
      };
    }

    const scopes = [...new Set([
      ...credential.scopes,
      ...providerContext.scopes
    ])];

    const context: AuthenticationRequestContext = {
      requestId: request.requestId,
      receivedAt,
      environment: request.environment,
      principalId: principal.id,
      principalType: principal.type,
      integrationId: principal.integrationId,
      credentialId: credential.id,
      scopes,
      authenticatedAt: new Date().toISOString()
    };

    return {
      authenticated: true,
      context
    };
  }

  async authenticateToken(
    token: string,
    requestId: string
  ): Promise<AuthenticationServiceResult> {
    if (!token || !requestId) {
      return {
        authenticated: false,
        reason: "MISSING_TOKEN_OR_REQUEST_ID"
      };
    }

    const result: AuthTokenValidationResult =
      await this.dependencies.tokenService.validate({
        token
      });

    if (!result.valid || !result.claims || !result.principal) {
      return {
        authenticated: false,
        reason: result.reason ?? "TOKEN_REJECTED"
      };
    }

    const claims = result.claims;
    const principal = result.principal;

    const context: AuthenticationRequestContext = {
      requestId,
      receivedAt: new Date().toISOString(),
      environment: this.dependencies.config.environment,
      principalId: principal.id,
      principalType: principal.type,
      integrationId: principal.integrationId,
      scopes: [...new Set(claims.scopes)],
      authenticatedAt: new Date().toISOString()
    };

    return {
      authenticated: true,
      context
    };
  }
}


import {
  AuthCredential,
  AuthCredentialRepository,
  AuthCredentialType,
  AuthEnvironment,
  AuthPrincipalRepository,
  AuthTokenStatus
} from "./auth.types";

export interface CredentialLookup {
  credentialId: string;
  environment: AuthEnvironment;
  now?: Date;
}

export interface CredentialValidationResult {
  valid: boolean;
  credential?: AuthCredential;
  reason?:
    | "NOT_FOUND"
    | "DISABLED"
    | "REVOKED"
    | "EXPIRED"
    | "NOT_YET_VALID"
    | "ENVIRONMENT_MISMATCH"
    | "PRINCIPAL_NOT_FOUND"
    | "INTEGRATION_MISMATCH";
}

export interface CredentialRegistrationInput {
  id: string;
  principalId: string;
  type: AuthCredentialType;
  secretReference: string;
  environment: AuthEnvironment;
  status: AuthTokenStatus;
  issuedAt: string;
  expiresAt?: string;
  integrationId?: string;
  scopes: string[];
}

export interface CredentialServiceDependencies {
  credentials: AuthCredentialRepository;
  principals: AuthPrincipalRepository;
}

export class AuthCredentialService {
  constructor(
    private readonly dependencies: CredentialServiceDependencies
  ) {}

  async validate(
    input: CredentialLookup
  ): Promise<CredentialValidationResult> {
    const now = input.now ?? new Date();

    const credential =
      await this.dependencies.credentials.findById(
        input.credentialId
      );

    if (!credential) {
      return { valid: false, reason: "NOT_FOUND" };
    }

    if (credential.status === "SUSPENDED") {
      return { valid: false, reason: "DISABLED" };
    }

    if (credential.status === "REVOKED") {
      return { valid: false, reason: "REVOKED" };
    }

    if (credential.status === "EXPIRED") {
      return { valid: false, reason: "EXPIRED" };
    }

    if (credential.environment !== input.environment) {
      return {
        valid: false,
        reason: "ENVIRONMENT_MISMATCH"
      };
    }

    const issuedAt = new Date(credential.issuedAt);
    if (
      Number.isNaN(issuedAt.getTime()) ||
      issuedAt.getTime() > now.getTime()
    ) {
      return { valid: false, reason: "NOT_YET_VALID" };
    }

    if (credential.expiresAt) {
      const expiresAt = new Date(credential.expiresAt);

      if (
        Number.isNaN(expiresAt.getTime()) ||
        expiresAt.getTime() <= now.getTime()
      ) {
        return { valid: false, reason: "EXPIRED" };
      }
    }

    const principal =
      await this.dependencies.principals.findById(
        credential.principalId
      );

    if (!principal) {
      return {
        valid: false,
        reason: "PRINCIPAL_NOT_FOUND"
      };
    }

    if (!principal.enabled) {
      return { valid: false, reason: "DISABLED" };
    }

    if (principal.environment !== input.environment) {
      return {
        valid: false,
        reason: "ENVIRONMENT_MISMATCH"
      };
    }

    if (
      principal.type === "EXTERNAL_SYSTEM" &&
      !principal.integrationId
    ) {
      return {
        valid: false,
        reason: "INTEGRATION_MISMATCH"
      };
    }

    if (
      principal.integrationId &&
      credential.integrationId &&
      principal.integrationId !== credential.integrationId
    ) {
      return {
        valid: false,
        reason: "INTEGRATION_MISMATCH"
      };
    }

    return {
      valid: true,
      credential
    };
  }

  async register(
    input: CredentialRegistrationInput
  ): Promise<AuthCredential> {
    const principal =
      await this.dependencies.principals.findById(
        input.principalId
      );

    if (!principal) {
      throw new Error("Credential principal does not exist.");
    }

    if (!principal.enabled) {
      throw new Error("Cannot issue credentials to a disabled principal.");
    }

    if (principal.environment !== input.environment) {
      throw new Error(
        "Credential and principal environments must match."
      );
    }

    if (
      principal.type === "EXTERNAL_SYSTEM" &&
      (!principal.integrationId ||
        principal.integrationId !== input.integrationId)
    ) {
      throw new Error(
        "External-system credentials must match the registered integration."
      );
    }

    if (
      !input.secretReference.startsWith("secret://") &&
      (input.type === "API_KEY" ||
        input.type === "SERVICE_TOKEN")
    ) {
      throw new Error(
        "API keys and service tokens must use a vault secret reference."
      );
    }

    const issuedAt = new Date(input.issuedAt);

    if (
      Number.isNaN(issuedAt.getTime()) ||
      issuedAt.getTime() > Date.now()
    ) {
      throw new Error("Credential issue date is invalid.");
    }

    if (input.expiresAt) {
      const expiresAt = new Date(input.expiresAt);

      if (
        Number.isNaN(expiresAt.getTime()) ||
        expiresAt.getTime() <= issuedAt.getTime()
      ) {
        throw new Error("Credential expiry must follow its issue date.");
      }
    }

    if (input.status !== "ACTIVE") {
      throw new Error(
        "New credentials must be registered in ACTIVE status."
      );
    }

    const credential: AuthCredential = {
      id: input.id,
      principalId: input.principalId,
      type: input.type,
      secretReference: input.secretReference,
      environment: input.environment,
      status: "ACTIVE",
      issuedAt: input.issuedAt,
      expiresAt: input.expiresAt,
      integrationId: input.integrationId,
      scopes: [...new Set(input.scopes)]
    };

    await this.dependencies.credentials.create(credential);

    return credential;
  }

  async revoke(
    credentialId: string,
    revokedAt: string
  ): Promise<boolean> {
    const credential =
      await this.dependencies.credentials.findById(
        credentialId
      );

    if (!credential) {
      return false;
    }

    if (credential.status === "REVOKED") {
      return true;
    }

    const timestamp = new Date(revokedAt);

    if (Number.isNaN(timestamp.getTime())) {
      throw new Error("Revocation timestamp is invalid.");
    }

    await this.dependencies.credentials.updateStatus(
      credentialId,
      "REVOKED"
    );

    return true;
  }
}

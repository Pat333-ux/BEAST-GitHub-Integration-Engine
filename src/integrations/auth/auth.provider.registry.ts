
import {
  AuthAuthenticationRequest,
  AuthAuthenticationResult,
  AuthCredentialType,
  AuthProvider
} from "./auth.types";

export interface AuthProviderRegistration {
  provider: AuthProvider;
  enabled: boolean;
  registeredAt: string;
  registeredBy: string;
  approved: boolean;
}

export interface AuthProviderRegistryOptions {
  allowRegistration: boolean;
  requireApproval: boolean;
}

export class AuthProviderRegistry {
  private readonly providers = new Map<
    AuthCredentialType,
    AuthProviderRegistration
  >();

  constructor(
    private readonly options: AuthProviderRegistryOptions
  ) {}

  register(
    registration: AuthProviderRegistration
  ): void {
    if (!this.options.allowRegistration) {
      throw new Error(
        "Authentication provider registration is disabled."
      );
    }

    const provider = registration.provider;

    if (!provider.credentialType) {
      throw new Error(
        "Authentication provider must declare a credential type."
      );
    }

    if (
      this.options.requireApproval &&
      !registration.approved
    ) {
      throw new Error(
        "Authentication provider requires approval."
      );
    }

    if (this.providers.has(provider.credentialType)) {
      throw new Error(
        `Provider already registered for ${provider.credentialType}.`
      );
    }

    if (
      !registration.registeredAt ||
      Number.isNaN(
        new Date(registration.registeredAt).getTime()
      )
    ) {
      throw new Error(
        "Provider registration timestamp is invalid."
      );
    }

    if (!registration.registeredBy.trim()) {
      throw new Error(
        "Provider registration actor is required."
      );
    }

    this.providers.set(provider.credentialType, {
      ...registration,
      provider
    });
  }

  replace(
    credentialType: AuthCredentialType,
    registration: AuthProviderRegistration
  ): void {
    const existing = this.providers.get(credentialType);

    if (!existing) {
      throw new Error(
        `No provider registered for ${credentialType}.`
      );
    }

    if (
      registration.provider.credentialType !== credentialType
    ) {
      throw new Error(
        "Replacement provider credential type does not match."
      );
    }

    if (
      this.options.requireApproval &&
      !registration.approved
    ) {
      throw new Error(
        "Replacement provider requires approval."
      );
    }

    this.providers.set(credentialType, {
      ...registration,
      provider: registration.provider
    });
  }

  get(
    credentialType: AuthCredentialType
  ): AuthProvider | undefined {
    const registration = this.providers.get(credentialType);

    if (
      !registration ||
      !registration.enabled ||
      !registration.approved
    ) {
      return undefined;
    }

    return registration.provider;
  }

  list(): AuthProviderRegistration[] {
    return [...this.providers.values()].map(
      (registration) => ({
        ...registration
      })
    );
  }

  enable(
    credentialType: AuthCredentialType
  ): void {
    const registration = this.providers.get(credentialType);

    if (!registration) {
      throw new Error(
        `No provider registered for ${credentialType}.`
      );
    }

    if (
      this.options.requireApproval &&
      !registration.approved
    ) {
      throw new Error(
        "Provider must be approved before activation."
      );
    }

    this.providers.set(credentialType, {
      ...registration,
      enabled: true
    });
  }

  disable(
    credentialType: AuthCredentialType
  ): void {
    const registration = this.providers.get(credentialType);

    if (!registration) {
      return;
    }

    this.providers.set(credentialType, {
      ...registration,
      enabled: false
    });
  }

  remove(
    credentialType: AuthCredentialType
  ): boolean {
    return this.providers.delete(credentialType);
  }

  has(
    credentialType: AuthCredentialType
  ): boolean {
    return this.providers.has(credentialType);
  }

  isApproved(
    credentialType: AuthCredentialType
  ): boolean {
    return (
      this.providers.get(credentialType)?.approved === true
    );
  }
}

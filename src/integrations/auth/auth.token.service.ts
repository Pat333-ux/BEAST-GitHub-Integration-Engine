
import {
  createPublicKey,
  KeyObject,
  verify as verifySignature
} from "node:crypto";

import {
  AuthEnvironment,
  AuthPrincipalRepository,
  AuthTokenClaims,
  AuthTokenValidationResult
} from "./auth.types";

export interface TokenKey {
  keyId: string;
  algorithm: "RS256" | "ES256";
  publicKeyPem: string;
  active: boolean;
  validFrom: string;
  validUntil?: string;
}

export interface TokenKeyRepository {
  findById(keyId: string): Promise<TokenKey | null>;
}

export interface TokenValidationConfig {
  issuer: string;
  audience: string;
  environment: AuthEnvironment;
  clockToleranceSeconds: number;
}

export interface TokenValidationInput {
  token: string;
  now?: Date;
}

export interface TokenServiceDependencies {
  keys: TokenKeyRepository;
  principals: AuthPrincipalRepository;
  config: TokenValidationConfig;
}

interface JwtHeader {
  alg: string;
  kid: string;
  typ?: string;
}

function decodeBase64Url(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("Invalid base64url value.");
  }

  return Buffer.from(value, "base64url");
}

function parseJson<T>(value: Buffer): T {
  return JSON.parse(value.toString("utf8")) as T;
}

function safeEqualString(
  left: string,
  right: string
): boolean {
  const { timingSafeEqual } = require("node:crypto") as
    typeof import("node:crypto");

  const a = Buffer.from(left);
  const b = Buffer.from(right);

  return (
    a.length === b.length &&
    timingSafeEqual(a, b)
  );
}

export class AuthTokenService {
  constructor(
    private readonly dependencies: TokenServiceDependencies
  ) {}

  async validate(
    input: TokenValidationInput
  ): Promise<AuthTokenValidationResult> {
    const now = input.now ?? new Date();
    const nowSeconds = Math.floor(now.getTime() / 1000);
    const tolerance =
      this.dependencies.config.clockToleranceSeconds;

    try {
      if (
        !Number.isInteger(tolerance) ||
        tolerance < 0 ||
        tolerance > 300
      ) {
        return {
          valid: false,
          reason: "INVALID_CONFIGURATION"
        } as AuthTokenValidationResult;
      }

      const parts = input.token.split(".");

      if (parts.length !== 3) {
        return {
          valid: false,
          reason: "MALFORMED_TOKEN"
        } as AuthTokenValidationResult;
      }

      const [encodedHeader, encodedPayload, encodedSignature] =
        parts;

      const header = parseJson<JwtHeader>(
        decodeBase64Url(encodedHeader)
      );

      const claims = parseJson<AuthTokenClaims>(
        decodeBase64Url(encodedPayload)
      );

      if (
        header.typ &&
        header.typ.toUpperCase() !== "JWT"
      ) {
        return {
          valid: false,
          reason: "INVALID_TOKEN_TYPE"
        } as AuthTokenValidationResult;
      }

      if (
        header.alg !== "RS256" &&
        header.alg !== "ES256"
      ) {
        return {
          valid: false,
          reason: "UNSUPPORTED_ALGORITHM"
        } as AuthTokenValidationResult;
      }

      if (!header.kid || !encodedSignature) {
        return {
          valid: false,
          reason: "MISSING_KEY_OR_SIGNATURE"
        } as AuthTokenValidationResult;
      }

      const key = await this.dependencies.keys.findById(
        header.kid
      );

      if (!key || !key.active || key.algorithm !== header.alg) {
        return {
          valid: false,
          reason: "UNKNOWN_OR_INACTIVE_KEY"
        } as AuthTokenValidationResult;
      }

      const validFrom = new Date(key.validFrom).getTime();
      const validUntil = key.validUntil
        ? new Date(key.validUntil).getTime()
        : Number.POSITIVE_INFINITY;

      if (
        !Number.isFinite(validFrom) ||
        validFrom > now.getTime() ||
        validUntil <= now.getTime()
      ) {
        return {
          valid: false,
          reason: "KEY_OUTSIDE_VALIDITY_WINDOW"
        } as AuthTokenValidationResult;
      }

      const publicKey: KeyObject = createPublicKey(
        key.publicKeyPem
      );

      const signingInput = Buffer.from(
        `${encodedHeader}.${encodedPayload}`,
        "ascii"
      );

      const signature = decodeBase64Url(encodedSignature);

      const signatureValid = verifySignature(
        header.alg === "RS256" ? "RSA-SHA256" : "sha256",
        signingInput,
        header.alg === "ES256"
          ? { key: publicKey, dsaEncoding: "ieee-p1363" }
          : publicKey,
        signature
      );

      if (!signatureValid) {
        return {
          valid: false,
          reason: "INVALID_SIGNATURE"
        } as AuthTokenValidationResult;
      }

      if (
        !safeEqualString(
          claims.issuer,
          this.dependencies.config.issuer
        )
      ) {
        return {
          valid: false,
          reason: "INVALID_ISSUER"
        } as AuthTokenValidationResult;
      }

      const audiences = Array.isArray(claims.audience)
        ? claims.audience
        : [claims.audience];

      if (
        !audiences.some((audience) =>
          safeEqualString(
            audience,
            this.dependencies.config.audience
          )
        )
      ) {
        return {
          valid: false,
          reason: "INVALID_AUDIENCE"
        } as AuthTokenValidationResult;
      }

      if (
        claims.environment !==
        this.dependencies.config.environment
      ) {
        return {
          valid: false,
          reason: "ENVIRONMENT_MISMATCH"
        } as AuthTokenValidationResult;
      }

      if (
        !Number.isFinite(claims.issuedAt) ||
        !Number.isFinite(claims.expiresAt) ||
        claims.expiresAt <= claims.issuedAt
      ) {
        return {
          valid: false,
          reason: "INVALID_TOKEN_TIMESTAMPS"
        } as AuthTokenValidationResult;
      }

      if (claims.issuedAt > nowSeconds + tolerance) {
        return {
          valid: false,
          reason: "TOKEN_ISSUED_IN_FUTURE"
        } as AuthTokenValidationResult;
      }

      if (claims.expiresAt <= nowSeconds - tolerance) {
        return {
          valid: false,
          reason: "TOKEN_EXPIRED"
        } as AuthTokenValidationResult;
      }

      if (
        claims.notBefore !== undefined &&
        claims.notBefore > nowSeconds + tolerance
      ) {
        return {
          valid: false,
          reason: "TOKEN_NOT_YET_VALID"
        } as AuthTokenValidationResult;
      }

      const principal =
        await this.dependencies.principals.findById(
          claims.subject
        );

      if (!principal || !principal.enabled) {
        return {
          valid: false,
          reason: "PRINCIPAL_NOT_ACTIVE"
        } as AuthTokenValidationResult;
      }

      if (
        principal.environment !==
        this.dependencies.config.environment
      ) {
        return {
          valid: false,
          reason: "PRINCIPAL_ENVIRONMENT_MISMATCH"
        } as AuthTokenValidationResult;
      }

      if (
        claims.integrationId &&
        principal.integrationId !== claims.integrationId
      ) {
        return {
          valid: false,
          reason: "INTEGRATION_MISMATCH"
        } as AuthTokenValidationResult;
      }

      return {
        valid: true,
        claims,
        principal
      } as AuthTokenValidationResult;
    } catch {
      return {
        valid: false,
        reason: "TOKEN_VALIDATION_FAILED"
      } as AuthTokenValidationResult;
    }
  }
}

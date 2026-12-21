
/**
 * BEAST GitHub Integration Engine
 * File: src/integrations/webhooks/webhook.signature.ts
 *
 * Secure inbound webhook signature verification.
 *
 * Security requirements:
 * - Verify signatures against the exact raw request bytes.
 * - Never log secrets, signatures, or raw payloads.
 * - Reject stale or malformed timestamps.
 * - Use provider-specific keys obtained from a secret manager.
 * - Never treat an unverified webhook as trusted business data.
 */

import {
  createHmac,
  createPublicKey,
  timingSafeEqual,
  verify as verifySignature,
  type KeyObject,
} from "node:crypto";

import type {
  WebhookProviderConfiguration,
  WebhookSignatureAlgorithm,
  WebhookSignatureFailureCode,
  WebhookSignatureVerificationResult,
} from "./webhook.types";

export interface WebhookVerificationKey {
  readonly providerId: string;
  readonly keyVersion: string;
  readonly algorithm: WebhookSignatureAlgorithm;

  /**
   * HMAC secret or Ed25519 public key material.
   * The caller must retrieve this from an approved secret manager.
   */
  readonly keyMaterial: string | Buffer;

  readonly active: boolean;
  readonly validFrom?: string;
  readonly validUntil?: string;
}

export interface WebhookSignatureInput {
  readonly provider: WebhookProviderConfiguration;
  readonly rawBody: Uint8Array;
  readonly signature?: string;
  readonly timestamp?: string;
  readonly keyVersion?: string;
  readonly key: WebhookVerificationKey;
  readonly receivedAt?: Date;
}

export interface WebhookSignatureVerifierOptions {
  readonly maximumClockToleranceSeconds?: number;
}

const DEFAULT_CLOCK_TOLERANCE_SECONDS = 300;
const MAXIMUM_CLOCK_TOLERANCE_SECONDS = 3600;

const HEX_SIGNATURE_PATTERN = /^[a-fA-F0-9]+$/;
const BASE64_SIGNATURE_PATTERN =
  /^[A-Za-z0-9+/]+={0,2}$/;

function failure(
  providerId: string,
  algorithm: WebhookSignatureAlgorithm,
  code: WebhookSignatureFailureCode,
  verifiedAt: Date
): WebhookSignatureVerificationResult {
  return {
    verified: false,
    algorithm,
    providerId,
    verifiedAt: verifiedAt.toISOString(),
    failureCode: code,
  };
}

function success(
  providerId: string,
  algorithm: WebhookSignatureAlgorithm,
  keyVersion: string,
  verifiedAt: Date
): WebhookSignatureVerificationResult {
  return {
    verified: true,
    algorithm,
    providerId,
    verifiedAt: verifiedAt.toISOString(),
    keyVersion,
  };
}

function parseTimestamp(value: string): Date | undefined {
  if (!/^\d{10,13}$/.test(value)) {
    return undefined;
  }

  const numeric = Number(value);

  if (!Number.isSafeInteger(numeric)) {
    return undefined;
  }

  // Accept Unix seconds or milliseconds.
  const milliseconds =
    value.length === 10 ? numeric * 1000 : numeric;

  const parsed = new Date(milliseconds);

  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }

  return parsed;
}

function isWithinTolerance(
  timestamp: Date,
  receivedAt: Date,
  toleranceSeconds: number
): boolean {
  const difference = Math.abs(
    receivedAt.getTime() - timestamp.getTime()
  );

  return difference <= toleranceSeconds * 1000;
}

function isKeyCurrentlyValid(
  key: WebhookVerificationKey,
  now: Date
): boolean {
  if (!key.active) {
    return false;
  }

  if (
    key.validFrom &&
    now.getTime() < new Date(key.validFrom).getTime()
  ) {
    return false;
  }

  if (
    key.validUntil &&
    now.getTime() > new Date(key.validUntil).getTime()
  ) {
    return false;
  }

  return true;
}

function decodeHexSignature(
  signature: string
): Buffer | undefined {
  if (
    !HEX_SIGNATURE_PATTERN.test(signature) ||
    signature.length % 2 !== 0
  ) {
    return undefined;
  }

  return Buffer.from(signature, "hex");
}

function decodeBase64Signature(
  signature: string
): Buffer | undefined {
  if (
    !BASE64_SIGNATURE_PATTERN.test(signature) ||
    signature.length % 4 !== 0
  ) {
    return undefined;
  }

  const decoded = Buffer.from(signature, "base64");

  if (decoded.toString("base64") !== signature) {
    return undefined;
  }

  return decoded;
}

function extractSignature(
  signatureHeader: string
): Buffer | undefined {
  const trimmed = signatureHeader.trim();

  const prefixedHex = trimmed.match(
    /^(?:sha256|sha512)=([a-fA-F0-9]+)$/i
  );

  if (prefixedHex) {
    return decodeHexSignature(prefixedHex[1]);
  }

  const prefixedBase64 = trimmed.match(
    /^(?:ed25519|signature)=([A-Za-z0-9+/]+={0,2})$/i
  );

  if (prefixedBase64) {
    return decodeBase64Signature(prefixedBase64[1]);
  }

  if (trimmed.includes("=")) {
    return undefined;
  }

  return (
    decodeHexSignature(trimmed) ??
    decodeBase64Signature(trimmed)
  );
}

function verifyHmac(
  algorithm: "sha256" | "sha512",
  keyMaterial: string | Buffer,
  rawBody: Uint8Array,
  suppliedSignature: Buffer
): boolean {
  const expected = createHmac(algorithm, keyMaterial)
    .update(rawBody)
    .digest();

  if (expected.length !== suppliedSignature.length) {
    return false;
  }

  return timingSafeEqual(expected, suppliedSignature);
}

function verifyEd25519(
  publicKeyMaterial: string | Buffer,
  rawBody: Uint8Array,
  suppliedSignature: Buffer
): boolean {
  const publicKey: KeyObject = createPublicKey(
    publicKeyMaterial
  );

  return verifySignature(
    null,
    Buffer.from(rawBody),
    publicKey,
    suppliedSignature
  );
}

export class WebhookSignatureVerifier {
  private readonly maximumClockToleranceSeconds: number;

  constructor(
    options: WebhookSignatureVerifierOptions = {}
  ) {
    const tolerance =
      options.maximumClockToleranceSeconds ??
      MAXIMUM_CLOCK_TOLERANCE_SECONDS;

    if (
      !Number.isInteger(tolerance) ||
      tolerance < 1 ||
      tolerance > MAXIMUM_CLOCK_TOLERANCE_SECONDS
    ) {
      throw new Error(
        "Maximum clock tolerance must be between 1 and 3600 seconds."
      );
    }

    this.maximumClockToleranceSeconds = tolerance;
  }

  verify(
    input: WebhookSignatureInput
  ): WebhookSignatureVerificationResult {
    const now = input.receivedAt ?? new Date();

    const provider = input.provider;
    const key = input.key;

    const algorithm = provider.signatureAlgorithm;

    if (!provider.enabled) {
      return failure(
        provider.providerId,
        algorithm,
        "PROVIDER_NOT_CONFIGURED",
        now
      );
    }

    if (
      key.providerId !== provider.providerId ||
      !key.active ||
      !isKeyCurrentlyValid(key, now)
    ) {
      return failure(
        provider.providerId,
        algorithm,
        "UNKNOWN_KEY_VERSION",
        now
      );
    }

    if (
      input.keyVersion &&
      input.keyVersion !== key.keyVersion
    ) {
      return failure(
        provider.providerId,
        algorithm,
        "UNKNOWN_KEY_VERSION",
        now
      );
    }

    if (key.algorithm !== algorithm) {
      return failure(
        provider.providerId,
        algorithm,
        "UNSUPPORTED_ALGORITHM",
        now
      );
    }

    if (
      algorithm !== "HMAC_SHA256" &&
      algorithm !== "HMAC_SHA512" &&
      algorithm !== "ED25519"
    ) {
      return failure(
        provider.providerId,
        algorithm,
        "UNSUPPORTED_ALGORITHM",
        now
      );
    }

    if (!input.signature) {
      return failure(
        provider.providerId,
        algorithm,
        "MISSING_SIGNATURE",
        now
      );
    }

    const suppliedSignature = extractSignature(
      input.signature
    );

    if (!suppliedSignature) {
      return failure(
        provider.providerId,
        algorithm,
        "INVALID_SIGNATURE_FORMAT",
        now
      );
    }

    if (!input.timestamp) {
      return failure(
        provider.providerId,
        algorithm,
        "MISSING_TIMESTAMP",
        now
      );
    }

    const parsedTimestamp = parseTimestamp(
      input.timestamp
    );

    if (!parsedTimestamp) {
      return failure(
        provider.providerId,
        algorithm,
        "INVALID_TIMESTAMP",
        now
      );
    }

    const tolerance = Math.min(
      provider.clockToleranceSeconds,
      this.maximumClockToleranceSeconds
    );

    if (
      !isWithinTolerance(
        parsedTimestamp,
        now,
        tolerance
      )
    ) {
      return failure(
        provider.providerId,
        algorithm,
        "TIMESTAMP_OUTSIDE_TOLERANCE",
        now
      );
    }

    try {
      let verified = false;

      if (algorithm === "HMAC_SHA256") {
        verified = verifyHmac(
          "sha256",
          key.keyMaterial,
          input.rawBody,
          suppliedSignature
        );
      }

      if (algorithm === "HMAC_SHA512") {
        verified = verifyHmac(
          "sha512",
          key.keyMaterial,
          input.rawBody,
          suppliedSignature
        );
      }

      if (algorithm === "ED25519") {
        verified = verifyEd25519(
          key.keyMaterial,
          input.rawBody,
          suppliedSignature
        );
      }

      if (!verified) {
        return failure(
          provider.providerId,
          algorithm,
          "INVALID_SIGNATURE",
          now
        );
      }

      return success(
        provider.providerId,
        algorithm,
        key.keyVersion,
        now
      );
    } catch {
      // Deliberately avoid logging key material or signature contents.
      return failure(
        provider.providerId,
        algorithm,
        "VERIFICATION_ERROR",
        now
      );
    }
  }
}

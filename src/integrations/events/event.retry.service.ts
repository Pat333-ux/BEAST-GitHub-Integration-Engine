
import {
  EventRetryPolicy,
  EventProcessingStatus
} from "./event.types";

export interface RetryDecisionInput {
  attemptCount: number;
  policy: EventRetryPolicy;
  now?: Date;
  retryable: boolean;
}

export interface RetryDecision {
  shouldRetry: boolean;
  status: EventProcessingStatus;
  attemptCount: number;
  nextAttemptAt?: string;
  delayMs?: number;
  reason:
    | "RETRY_SCHEDULED"
    | "ATTEMPTS_EXHAUSTED"
    | "NON_RETRYABLE_FAILURE"
    | "INVALID_ATTEMPT_COUNT";
}

export class EventRetryService {
  decide(input: RetryDecisionInput): RetryDecision {
    const now = input.now ?? new Date();
    const { policy, attemptCount } = input;

    if (
      !Number.isInteger(attemptCount) ||
      attemptCount < 0
    ) {
      return {
        shouldRetry: false,
        status: "FAILED",
        attemptCount: 0,
        reason: "INVALID_ATTEMPT_COUNT"
      };
    }

    if (!input.retryable) {
      return {
        shouldRetry: false,
        status: "FAILED",
        attemptCount,
        reason: "NON_RETRYABLE_FAILURE"
      };
    }

    if (
      !Number.isInteger(policy.maxAttempts) ||
      policy.maxAttempts < 1 ||
      policy.maxAttempts > 20 ||
      !Number.isFinite(policy.initialDelayMs) ||
      !Number.isFinite(policy.maxDelayMs) ||
      policy.initialDelayMs < 100 ||
      policy.maxDelayMs < policy.initialDelayMs ||
      !Number.isFinite(policy.multiplier) ||
      policy.multiplier < 1 ||
      policy.multiplier > 10
    ) {
      return {
        shouldRetry: false,
        status: "FAILED",
        attemptCount,
        reason: "NON_RETRYABLE_FAILURE"
      };
    }

    if (attemptCount >= policy.maxAttempts) {
      return {
        shouldRetry: false,
        status: "DEAD_LETTERED",
        attemptCount,
        reason: "ATTEMPTS_EXHAUSTED"
      };
    }

    const exponent = Math.max(0, attemptCount);

    const calculatedDelay =
      policy.initialDelayMs *
      Math.pow(policy.multiplier, exponent);

    let delayMs = Math.min(
      calculatedDelay,
      policy.maxDelayMs
    );

    if (policy.jitter) {
      // Full jitter reduces synchronized retry bursts.
      delayMs = Math.floor(Math.random() * delayMs);
    }

    const nextAttempt = new Date(
      now.getTime() + delayMs
    );

    return {
      shouldRetry: true,
      status: "RETRY_PENDING",
      attemptCount: attemptCount + 1,
      nextAttemptAt: nextAttempt.toISOString(),
      delayMs,
      reason: "RETRY_SCHEDULED"
    };
  }

  calculateDelay(
    attemptCount: number,
    policy: EventRetryPolicy
  ): number {
    if (
      !Number.isInteger(attemptCount) ||
      attemptCount < 0
    ) {
      throw new Error("Invalid retry attempt count.");
    }

    if (
      policy.initialDelayMs <= 0 ||
      policy.maxDelayMs < policy.initialDelayMs ||
      policy.multiplier < 1
    ) {
      throw new Error("Invalid retry policy.");
    }

    const delay =
      policy.initialDelayMs *
      Math.pow(attemptCount, 0) *
      Math.pow(policy.multiplier, attemptCount);

    return Math.min(delay, policy.maxDelayMs);
  }

  isRetryableHttpStatus(statusCode: number): boolean {
    if (!Number.isInteger(statusCode)) {
      return false;
    }

    return (
      statusCode === 408 ||
      statusCode === 425 ||
      statusCode === 429 ||
      statusCode >= 500 && statusCode <= 599
    );
  }
}

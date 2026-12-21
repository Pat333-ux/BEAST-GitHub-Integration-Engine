
import { randomUUID } from "node:crypto";

import {
  EventEnvelope,
  EventPublishResult,
  EventRepository,
  EventQueue
} from "./event.types";

import {
  validateEventEnvelope
} from "./event.schema";

export interface EventPublisherDependencies {
  repository: EventRepository;
  queue: EventQueue;
}

export interface EventPublisherOptions {
  maximumPayloadBytes: number;
  allowedClassifications: string[];
}

export class EventPublisherService {
  constructor(
    private readonly dependencies: EventPublisherDependencies,
    private readonly options: EventPublisherOptions
  ) {
    if (
      !Number.isInteger(options.maximumPayloadBytes) ||
      options.maximumPayloadBytes < 1
    ) {
      throw new Error(
        "maximumPayloadBytes must be a positive integer."
      );
    }
  }

  async publish<TPayload>(
    envelope: EventEnvelope<TPayload>
  ): Promise<EventPublishResult> {
    const validation = validateEventEnvelope(envelope);

    if (!validation.success) {
      throw new Error(
        `Invalid event envelope: ${validation.errors.join("; ")}`
      );
    }

    if (
      !this.options.allowedClassifications.includes(
        envelope.classification
      )
    ) {
      throw new Error(
        "Event classification is not permitted for publishing."
      );
    }

    const payloadBytes = Buffer.byteLength(
      JSON.stringify(envelope.payload ?? null),
      "utf8"
    );

    if (payloadBytes > this.options.maximumPayloadBytes) {
      throw new Error(
        "Event payload exceeds the configured size limit."
      );
    }

    const existing =
      await this.dependencies.repository.findByIdempotencyKey(
        envelope.idempotencyKey
      );

    if (existing) {
      return {
        accepted: true,
        eventId: existing.eventId,
        duplicate: true,
        status: existing.status
      };
    }

    const eventId = envelope.eventId || randomUUID();

    const normalizedEnvelope: EventEnvelope<TPayload> = {
      ...envelope,
      eventId,
      receivedAt: new Date().toISOString()
    };

    const eventRecord = {
      ...normalizedEnvelope,
      status: "PENDING" as const,
      attempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await this.dependencies.repository.create(
      eventRecord
    );

    await this.dependencies.queue.enqueue({
      eventId,
      eventType: normalizedEnvelope.eventType,
      eventVersion: normalizedEnvelope.eventVersion,
      priority: normalizedEnvelope.priority,
      queuedAt: new Date().toISOString(),
      attempt: 0
    });

    return {
      accepted: true,
      eventId,
      duplicate: false,
      status: "PENDING"
    };
  }
}

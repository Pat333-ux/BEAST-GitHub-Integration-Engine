
export type EventCategory =
  | "RESIDENT_SERVICES"
  | "PUBLIC_BENEFITS"
  | "HEALTHCARE"
  | "HOUSING"
  | "UTILITIES"
  | "COMMUNITY_SERVICES"
  | "GOVERNANCE"
  | "SECURITY"
  | "INTEGRATION"
  | "SYSTEM";

export type EventPriority =
  | "LOW"
  | "NORMAL"
  | "HIGH"
  | "CRITICAL";

export type EventProcessingStatus =
  | "RECEIVED"
  | "VALIDATED"
  | "QUEUED"
  | "PROCESSING"
  | "COMPLETED"
  | "RETRY_PENDING"
  | "FAILED"
  | "DEAD_LETTERED"
  | "CANCELLED";

export type EventDeliveryStatus =
  | "PENDING"
  | "SENDING"
  | "DELIVERED"
  | "ACKNOWLEDGED"
  | "RETRY_PENDING"
  | "FAILED"
  | "DEAD_LETTERED";

export type EventSourceType =
  | "INTERNAL_SERVICE"
  | "EXTERNAL_SYSTEM"
  | "AUTHORIZED_USER"
  | "SCHEDULED_JOB";

export type EventDataClassification =
  | "PUBLIC"
  | "INTERNAL"
  | "CONFIDENTIAL"
  | "RESTRICTED";

export interface EventActor {
  actorId: string;
  actorType: EventSourceType;
  integrationId?: string;
}

export interface EventEnvelope<TPayload = unknown> {
  eventId: string;
  eventType: string;
  eventVersion: string;
  category: EventCategory;
  priority: EventPriority;

  occurredAt: string;
  receivedAt: string;

  source: EventActor;

  correlationId: string;
  causationId?: string;
  idempotencyKey: string;

  classification: EventDataClassification;

  payload: TPayload;

  metadata?: Record<
    string,
    string | number | boolean | null
  >;
}

export interface EventRecord<TPayload = unknown> {
  id: string;
  envelope: EventEnvelope<TPayload>;
  status: EventProcessingStatus;
  attemptCount: number;
  nextAttemptAt?: string;
  lastAttemptAt?: string;
  completedAt?: string;
  failureCode?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EventSubscription {
  id: string;
  name: string;
  eventTypes: string[];
  categories: EventCategory[];
  enabled: boolean;
  destination: string;
  integrationId?: string;
  requiredScopes: string[];
  classificationLimit: EventDataClassification;
  createdAt: string;
  updatedAt: string;
}

export interface EventDeliveryRecord {
  id: string;
  eventId: string;
  subscriptionId: string;
  status: EventDeliveryStatus;
  attemptCount: number;
  nextAttemptAt?: string;
  lastAttemptAt?: string;
  deliveredAt?: string;
  acknowledgedAt?: string;
  failureCode?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EventRetryPolicy {
  maxAttempts: number;
  initialDelayMs: number;
  maxDelayMs: number;
  multiplier: number;
  jitter: boolean;
}

export interface EventProcessingContext {
  eventId: string;
  correlationId: string;
  causationId?: string;
  attempt: number;
  receivedAt: string;
  startedAt: string;
}

export interface EventHandler<TPayload = unknown> {
  eventType: string;
  eventVersion: string;
  handle(
    envelope: EventEnvelope<TPayload>,
    context: EventProcessingContext
  ): Promise<void>;
}

export interface EventQueueMessage {
  eventId: string;
  correlationId: string;
  enqueuedAt: string;
  priority: EventPriority;
  attempt: number;
}

export interface EventPublishResult {
  accepted: boolean;
  eventId: string;
  duplicate: boolean;
  status: EventProcessingStatus;
}

export interface EventProcessingResult {
  eventId: string;
  status: EventProcessingStatus;
  attempt: number;
  completedAt?: string;
  failureCode?: string;
}

export interface EventRepository {
  create<TPayload>(
    record: EventRecord<TPayload>
  ): Promise<void>;

  findById(
    eventId: string
  ): Promise<EventRecord | null>;

  findByIdempotencyKey(
    idempotencyKey: string
  ): Promise<EventRecord | null>;

  updateStatus(
    eventId: string,
    status: EventProcessingStatus,
    details?: {
      attemptCount?: number;
      nextAttemptAt?: string;
      lastAttemptAt?: string;
      completedAt?: string;
      failureCode?: string;
    }
  ): Promise<void>;
}

export interface EventQueue {
  enqueue(message: EventQueueMessage): Promise<void>;

  dequeue(
    visibilityTimeoutSeconds: number
  ): Promise<EventQueueMessage | null>;

  acknowledge(message: EventQueueMessage): Promise<void>;

  release(
    message: EventQueueMessage,
    delaySeconds: number
  ): Promise<void>;
}

export interface EventHandlerRegistry {
  register(handler: EventHandler): void;

  get(
    eventType: string,
    eventVersion: string
  ): EventHandler | undefined;

  list(): EventHandler[];
}

export interface EventDeadLetterRecord {
  id: string;
  eventId: string;
  correlationId: string;
  reasonCode: string;
  failedAt: string;
  attempts: number;
  originalPayloadReference?: string;
}

export interface EventDeadLetterRepository {
  create(record: EventDeadLetterRecord): Promise<void>;

  findById(
    id: string
  ): Promise<EventDeadLetterRecord | null>;

  listPending(limit: number): Promise<EventDeadLetterRecord[]>;
}

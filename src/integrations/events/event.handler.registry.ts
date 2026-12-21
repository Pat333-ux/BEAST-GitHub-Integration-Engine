
import {
  EventHandler,
  EventHandlerRegistry
} from "./event.types";

export interface EventHandlerRegistration {
  handler: EventHandler;
  enabled: boolean;
  registeredAt: string;
  registeredBy: string;
  approved: boolean;
}

export interface EventHandlerRegistryOptions {
  requireApproval: boolean;
  allowRuntimeRegistration: boolean;
}

function createHandlerKey(
  eventType: string,
  eventVersion: string
): string {
  return `${eventType.trim().toUpperCase()}:${eventVersion.trim()}`;
}

export class InMemoryEventHandlerRegistry
  implements EventHandlerRegistry {
  private readonly handlers = new Map<
    string,
    EventHandlerRegistration
  >();

  constructor(
    private readonly options: EventHandlerRegistryOptions
  ) {}

  register(handler: EventHandler): void {
    this.registerControlled({
      handler,
      enabled: true,
      registeredAt: new Date().toISOString(),
      registeredBy: "SYSTEM_BOOTSTRAP",
      approved: !this.options.requireApproval
    });
  }

  registerControlled(
    registration: EventHandlerRegistration
  ): void {
    if (!this.options.allowRuntimeRegistration) {
      throw new Error(
        "Runtime event-handler registration is disabled."
      );
    }

    const { handler } = registration;

    if (
      !handler.eventType ||
      !/^[A-Z0-9_.-]{1,150}$/.test(handler.eventType)
    ) {
      throw new Error("Invalid event-handler event type.");
    }

    if (
      !/^\d+\.\d+(\.\d+)?$/.test(handler.eventVersion)
    ) {
      throw new Error("Invalid event-handler version.");
    }

    if (typeof handler.handle !== "function") {
      throw new Error("Event handler must implement handle().");
    }

    if (
      this.options.requireApproval &&
      !registration.approved
    ) {
      throw new Error(
        "Event handler requires approval before registration."
      );
    }

    if (
      !registration.registeredBy.trim() ||
      Number.isNaN(
        new Date(registration.registeredAt).getTime()
      )
    ) {
      throw new Error(
        "Event-handler registration metadata is invalid."
      );
    }

    const key = createHandlerKey(
      handler.eventType,
      handler.eventVersion
    );

    if (this.handlers.has(key)) {
      throw new Error(
        `Event handler already registered for ${key}.`
      );
    }

    this.handlers.set(key, {
      ...registration,
      handler
    });
  }

  get(
    eventType: string,
    eventVersion: string
  ): EventHandler | undefined {
    const registration = this.handlers.get(
      createHandlerKey(eventType, eventVersion)
    );

    if (
      !registration ||
      !registration.enabled ||
      !registration.approved
    ) {
      return undefined;
    }

    return registration.handler;
  }

  list(): EventHandler[] {
    return [...this.handlers.values()]
      .filter(
        (registration) =>
          registration.enabled && registration.approved
      )
      .map((registration) => registration.handler);
  }

  disable(
    eventType: string,
    eventVersion: string
  ): boolean {
    const key = createHandlerKey(
      eventType,
      eventVersion
    );

    const registration = this.handlers.get(key);

    if (!registration) {
      return false;
    }

    this.handlers.set(key, {
      ...registration,
      enabled: false
    });

    return true;
  }

  enable(
    eventType: string,
    eventVersion: string
  ): boolean {
    const key = createHandlerKey(
      eventType,
      eventVersion
    );

    const registration = this.handlers.get(key);

    if (!registration) {
      return false;
    }

    if (
      this.options.requireApproval &&
      !registration.approved
    ) {
      return false;
    }

    this.handlers.set(key, {
      ...registration,
      enabled: true
    });

    return true;
  }

  remove(
    eventType: string,
    eventVersion: string
  ): boolean {
    return this.handlers.delete(
      createHandlerKey(eventType, eventVersion)
    );
  }

  has(
    eventType: string,
    eventVersion: string
  ): boolean {
    return this.handlers.has(
      createHandlerKey(eventType, eventVersion)
    );
  }
}

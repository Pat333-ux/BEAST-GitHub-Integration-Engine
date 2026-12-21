
/**
 * BEAST 3.0 — Government Integration Framework
 *
 * Central exports for government agency references,
 * program references, authorization evidence, integration
 * lifecycle management, route validation, audit, and health.
 *
 * IMPORTANT:
 * Exporting a module does not establish an external connection,
 * grant agency authorization, or permit outbound traffic.
 */

// Government integration contracts and interfaces.
export * from "./government.types";

// Government request and record validation schemas.
export * from "./government.schema";

// Public reference catalog.
// Catalog entries are discovery references only.
export * from "./government.catalog";

// Government integration repository implementations.
export * from "./government.repository";

// Government integration audit services.
export * from "./government.audit";

// Government integration lifecycle and authorization services.
export * from "./government.service";

// Government integration HTTP routes and error handler.
export * from "./government.routes";

// Government route-specific validation schemas.
export * from "./government.routes.schema";

// Government integration health assessment.
export * from "./government.health";

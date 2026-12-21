
/**
 * BEAST 3.0 Integration Registry
 *
 * Public module entry point.
 *
 * Import registry functionality through this module wherever possible.
 * Keep internal implementation details within the registry directory.
 */

// Registry lifecycle and status definitions
export {
  IntegrationStatus,
  getIntegrationStatusMetadata,
  isIntegrationStatus,
} from "./integration-status";

export type {
  IntegrationStatus as IntegrationStatusType,
  IntegrationStatusMetadata,
} from "./integration-status";

// Integration contracts and data types
export type {
  IntegrationCategory,
  IntegrationCommunicationMethod,
  IntegrationAuthenticationMethod,
  IntegrationDataClassification,
  IntegrationEvidence,
  IntegrationEndpoint,
  IntegrationOwner,
  IntegrationRetryPolicy,
  IntegrationCapabilities,
  IntegrationRecord,
  IntegrationRegistration,
  IntegrationUpdate,
  IntegrationSearch,
  IntegrationVerificationRequest,
  IntegrationHealth,
} from "./integration.types";

// Registry schemas
export {
  integrationRegistrationSchema,
  integrationUpdateSchema,
  integrationRecordSchema,
  integrationSearchSchema,
  integrationEvidenceSchema,
  integrationHealthSchema,
  integrationVerificationSchema,
} from "./integration.schema";

// Lifecycle transition rules
export {
  validateIntegrationTransition,
  getAllowedIntegrationTransitions,
  isProductionEligible,
} from "./integration-transition.rules";

// Initial discovery catalog
export {
  INTEGRATION_CATALOG,
  getCatalogEntries,
  getCatalogEntryById,
  getCatalogEntriesByCategory,
  getCatalogEntryCount,
} from "./integration.catalog";

// Repository abstraction and development implementation
export {
  InMemoryIntegrationRepository,
  DuplicateIntegrationError,
  InvalidIntegrationRepositoryInputError,
} from "./integration.repository";

export type {
  IntegrationRepository,
  IntegrationRepositorySearch,
} from "./integration.repository";

// Registry service
export {
  IntegrationRegistryService,
  IntegrationNotFoundError,
  IntegrationServiceValidationError,
} from "./integration.service";

export type {
  IntegrationRegistrationInput,
  IntegrationStatusChangeInput,
  IntegrationEvidenceInput,
  IntegrationServiceOptions,
} from "./integration.service";

// HTTP routes and permissions
export {
  createIntegrationRouter,
  integrationRouteErrorHandler,
} from "./integration.routes";

export type {
  IntegrationPermission,
  IntegrationRouteDependencies,
} from "./integration.routes";

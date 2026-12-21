
import type {
  IntegrationCategory,
  IntegrationRecord,
} from "./integration.types";
import { IntegrationStatus } from "./integration-status";

/**
 * BEAST 3.0 External Integration Discovery Catalog
 *
 * IMPORTANT:
 * These entries are planning and discovery targets only.
 * They do not establish an agency partnership, API availability,
 * webhook availability, data-sharing agreement, authorization,
 * credential access, or permission to connect.
 *
 * No catalog entry is enabled for outbound traffic.
 * Production use requires the full approval and verification lifecycle.
 */

type CatalogDefinition = {
  id: string;
  code: string;
  name: string;
  description: string;
  category: IntegrationCategory;
  owner: string;
  discoveryNotes: string[];
};

const definitions: CatalogDefinition[] = [
  // Indiana public-benefit systems
  {
    id: "indiana-fssa",
    code: "IN-FSSA",
    name: "Indiana Family and Social Services Administration",
    description:
      "Discovery target for authorized coordination with Indiana public-benefit programs.",
    category: "GOVERNMENT",
    owner: "Government Integrations",
    discoveryNotes: [
      "Determine whether an authorized technical interface exists.",
      "Identify applicable procurement, privacy, security, and data-sharing requirements.",
      "Do not access agency systems without written authorization.",
    ],
  },
  {
    id: "indiana-dfr",
    code: "IN-DFR",
    name: "Indiana Division of Family Resources",
    description:
      "Discovery target for resident assistance and benefit-program coordination.",
    category: "GOVERNMENT",
    owner: "Government Integrations",
    discoveryNotes: [
      "Confirm the appropriate agency contact and approved communication channel.",
      "Do not assume application-status or case-management API access.",
    ],
  },
  {
    id: "indiana-snap",
    code: "IN-SNAP",
    name: "Indiana SNAP Program",
    description:
      "Discovery target for authorized SNAP information and referral workflows.",
    category: "GOVERNMENT",
    owner: "Benefits Integrations",
    discoveryNotes: [
      "Identify federal and state requirements for any proposed data exchange.",
      "Resident-facing guidance must not be represented as an eligibility determination.",
    ],
  },
  {
    id: "indiana-medicaid",
    code: "IN-MEDICAID",
    name: "Indiana Medicaid",
    description:
      "Discovery target for authorized Medicaid-related coordination.",
    category: "HEALTHCARE",
    owner: "Healthcare Integrations",
    discoveryNotes: [
      "Assess HIPAA, Medicaid, and applicable state privacy requirements.",
      "Determine whether an approved partner or intermediary is required.",
    ],
  },
  {
    id: "indiana-tanf",
    code: "IN-TANF",
    name: "Indiana TANF",
    description:
      "Discovery target for authorized family-assistance coordination.",
    category: "GOVERNMENT",
    owner: "Benefits Integrations",
    discoveryNotes: [
      "Confirm program-specific data-sharing and referral requirements.",
    ],
  },
  {
    id: "indiana-liheap",
    code: "IN-LIHEAP",
    name: "Indiana LIHEAP",
    description:
      "Discovery target for energy-assistance information and referrals.",
    category: "GOVERNMENT",
    owner: "Benefits Integrations",
    discoveryNotes: [
      "Identify authorized state and community action agency channels.",
      "Do not assume direct application-system access.",
    ],
  },

  // Federal program discovery targets
  {
    id: "federal-cms",
    code: "FED-CMS",
    name: "Centers for Medicare and Medicaid Services",
    description:
      "Federal discovery target for applicable healthcare interoperability resources.",
    category: "FEDERAL",
    owner: "Federal Integrations",
    discoveryNotes: [
      "Research applicable CMS programs, published standards, and access requirements.",
      "A published standard does not establish permission to access protected data.",
    ],
  },
  {
    id: "federal-ssa",
    code: "FED-SSA",
    name: "Social Security Administration",
    description:
      "Federal discovery target for authorized Social Security-related coordination.",
    category: "FEDERAL",
    owner: "Federal Integrations",
    discoveryNotes: [
      "Identify approved verification and data-sharing pathways, if available.",
      "Do not automate access to restricted SSA systems.",
    ],
  },
  {
    id: "federal-usda-fns",
    code: "FED-USDA-FNS",
    name: "USDA Food and Nutrition Service",
    description:
      "Federal discovery target for public nutrition-program information.",
    category: "FEDERAL",
    owner: "Federal Integrations",
    discoveryNotes: [
      "Separate public program information from restricted individual records.",
    ],
  },
  {
    id: "federal-hud",
    code: "FED-HUD",
    name: "U.S. Department of Housing and Urban Development",
    description:
      "Federal discovery target for housing-program information and resources.",
    category: "FEDERAL",
    owner: "Federal Integrations",
    discoveryNotes: [
      "Identify public datasets, approved partner channels, and program restrictions.",
    ],
  },
  {
    id: "federal-hhs",
    code: "FED-HHS",
    name: "U.S. Department of Health and Human Services",
    description:
      "Federal discovery target for applicable health and human-services resources.",
    category: "FEDERAL",
    owner: "Federal Integrations",
    discoveryNotes: [
      "Determine which HHS operating division is relevant to each proposed use case.",
    ],
  },
  {
    id: "federal-dol",
    code: "FED-DOL",
    name: "U.S. Department of Labor",
    description:
      "Federal discovery target for workforce and employment resources.",
    category: "FEDERAL",
    owner: "Federal Integrations",
    discoveryNotes: [
      "Identify public workforce resources and authorized data-exchange pathways.",
    ],
  },

  // Community service discovery targets
  {
    id: "community-211",
    code: "COMM-211",
    name: "211 Community Resource Network",
    description:
      "Discovery target for community resource information and referral coordination.",
    category: "COMMUNITY",
    owner: "Community Integrations",
    discoveryNotes: [
      "Identify the applicable regional 211 operator.",
      "Confirm directory licensing, referral procedures, and data permissions.",
    ],
  },
  {
    id: "community-united-way",
    code: "COMM-UNITED-WAY",
    name: "United Way",
    description:
      "Discovery target for community resource and family-support coordination.",
    category: "COMMUNITY",
    owner: "Community Integrations",
    discoveryNotes: [
      "Identify the relevant local organization and approved partnership process.",
    ],
  },
  {
    id: "community-action-agencies",
    code: "COMM-CAA",
    name: "Community Action Agencies",
    description:
      "Discovery target for local assistance and community-service referrals.",
    category: "COMMUNITY",
    owner: "Community Integrations",
    discoveryNotes: [
      "Identify agencies by service area and program.",
      "Confirm each agency's independent authorization requirements.",
    ],
  },
  {
    id: "community-food-banks",
    code: "COMM-FOOD",
    name: "Food Banks and Food Pantries",
    description:
      "Discovery target for food-resource availability and referrals.",
    category: "COMMUNITY",
    owner: "Community Integrations",
    discoveryNotes: [
      "Confirm directory accuracy, service boundaries, and referral permissions.",
    ],
  },
  {
    id: "community-shelters",
    code: "COMM-SHELTER",
    name: "Shelters and Homelessness Response Providers",
    description:
      "Discovery target for housing-crisis referrals and service coordination.",
    category: "COMMUNITY",
    owner: "Community Integrations",
    discoveryNotes: [
      "Protect sensitive location and resident information.",
      "Confirm provider intake and referral procedures.",
    ],
  },
  {
    id: "community-workforce",
    code: "COMM-WORKFORCE",
    name: "Workforce Development Providers",
    description:
      "Discovery target for employment and training referrals.",
    category: "COMMUNITY",
    owner: "Workforce Integrations",
    discoveryNotes: [
      "Identify local workforce boards and participating service providers.",
    ],
  },
  {
    id: "community-transport",
    code: "COMM-TRANSPORT",
    name: "Transportation Assistance Providers",
    description:
      "Discovery target for transportation-resource referrals.",
    category: "COMMUNITY",
    owner: "Community Integrations",
    discoveryNotes: [
      "Confirm service areas, accessibility, scheduling, and referral rules.",
    ],
  },

  // Healthcare discovery targets
  {
    id: "healthcare-providers",
    code: "HEALTH-PROVIDERS",
    name: "Healthcare Providers",
    description:
      "Discovery target for authorized provider referral and care-coordination workflows.",
    category: "HEALTHCARE",
    owner: "Healthcare Integrations",
    discoveryNotes: [
      "Identify provider-specific interfaces and business associate requirements.",
      "Apply minimum-necessary access and appropriate consent or legal authority.",
    ],
  },
  {
    id: "healthcare-hie",
    code: "HEALTH-HIE",
    name: "Health Information Exchanges",
    description:
      "Discovery target for approved health information exchange participation.",
    category: "HEALTHCARE",
    owner: "Healthcare Integrations",
    discoveryNotes: [
      "Identify the applicable HIE and its participation requirements.",
      "Do not assume access to clinical records.",
    ],
  },
  {
    id: "healthcare-mco",
    code: "HEALTH-MCO",
    name: "Medicaid Managed Care Organizations",
    description:
      "Discovery target for authorized managed-care coordination.",
    category: "HEALTHCARE",
    owner: "Healthcare Integrations",
    discoveryNotes: [
      "Identify each organization's approved partner and vendor processes.",
    ],
  },

  // Housing and utility discovery targets
  {
    id: "housing-authorities",
    code: "HOUSING-AUTH",
    name: "Public Housing Authorities",
    description:
      "Discovery target for housing resource information and authorized referrals.",
    category: "HOUSING",
    owner: "Housing Integrations",
    discoveryNotes: [
      "Identify local authorities and program-specific referral requirements.",
    ],
  },
  {
    id: "housing-providers",
    code: "HOUSING-PROVIDERS",
    name: "Participating Housing Providers",
    description:
      "Discovery target for housing availability and referral coordination.",
    category: "HOUSING",
    owner: "Housing Integrations",
    discoveryNotes: [
      "Participation must be voluntary and documented.",
      "Do not expose resident information without a lawful basis.",
    ],
  },
  {
    id: "utility-providers",
    code: "UTILITY-PROVIDERS",
    name: "Utility Providers",
    description:
      "Discovery target for authorized utility-assistance coordination.",
    category: "UTILITY",
    owner: "Utility Integrations",
    discoveryNotes: [
      "Identify provider-specific assistance and verification procedures.",
      "Do not assume access to customer billing or account records.",
    ],
  },
  {
    id: "internet-providers",
    code: "UTILITY-INTERNET",
    name: "Internet Service Providers",
    description:
      "Discovery target for connectivity assistance and digital-access referrals.",
    category: "UTILITY",
    owner: "Utility Integrations",
    discoveryNotes: [
      "Confirm program availability and approved referral procedures.",
    ],
  },

  // Technology platforms
  {
    id: "technology-github",
    code: "TECH-GITHUB",
    name: "GitHub",
    description:
      "Discovery target for authorized source-control, repository, and automation integrations.",
    category: "TECHNOLOGY",
    owner: "Platform Engineering",
    discoveryNotes: [
      "Use organization-approved GitHub applications or tokens.",
      "Apply repository-specific least-privilege permissions.",
    ],
  },
  {
    id: "technology-cloud",
    code: "TECH-CLOUD",
    name: "Cloud Hosting Provider",
    description:
      "Discovery target for approved application hosting and infrastructure services.",
    category: "TECHNOLOGY",
    owner: "Platform Engineering",
    discoveryNotes: [
      "Select the provider and document its security and data-processing terms.",
    ],
  },
  {
    id: "technology-identity",
    code: "TECH-IDENTITY",
    name: "Identity Provider",
    description:
      "Discovery target for authentication and identity federation.",
    category: "TECHNOLOGY",
    owner: "Security Engineering",
    discoveryNotes: [
      "Require approved identity protocols, MFA, and documented trust configuration.",
    ],
  },
  {
    id: "technology-messaging",
    code: "TECH-MESSAGING",
    name: "Email and SMS Provider",
    description:
      "Discovery target for authorized resident notifications.",
    category: "TECHNOLOGY",
    owner: "Platform Engineering",
    discoveryNotes: [
      "Obtain communication consent and honor opt-out requirements.",
      "Do not place sensitive personal information in ordinary message content.",
    ],
  },
  {
    id: "technology-document-storage",
    code: "TECH-DOCUMENTS",
    name: "Secure Document Storage Provider",
    description:
      "Discovery target for encrypted document storage and controlled retrieval.",
    category: "TECHNOLOGY",
    owner: "Security Engineering",
    discoveryNotes: [
      "Require encryption, access controls, retention rules, and auditability.",
    ],
  },

  // Internal BEAST services and repositories
  {
    id: "internal-resident-services",
    code: "BEAST-RESIDENT",
    name: "BEAST Unified Resident Services Engine",
    description:
      "Internal integration target for resident-facing service coordination.",
    category: "INTERNAL",
    owner: "BEAST Platform Engineering",
    discoveryNotes: [
      "Confirm repository ownership, deployed service boundaries, and API contracts.",
    ],
  },
  {
    id: "internal-benefits-modernization",
    code: "BEAST-BENEFITS",
    name: "BEAST Public Benefits Modernization Engine",
    description:
      "Internal integration target for benefits workflow modernization.",
    category: "INTERNAL",
    owner: "Benefits Engineering",
    discoveryNotes: [
      "Confirm supported endpoints and data contracts before integration.",
    ],
  },
  {
    id: "internal-fssa-auto-apply",
    code: "BEAST-FSSA-AUTO",
    name: "FSSA Auto Apply",
    description:
      "Internal integration target for authorized application workflow coordination.",
    category: "INTERNAL",
    owner: "Benefits Engineering",
    discoveryNotes: [
      "Do not interpret internal workflow access as FSSA authorization.",
      "Confirm consent, legal authority, and permitted data scope.",
    ],
  },
  {
    id: "internal-hipaa-framework",
    code: "BEAST-HIPAA",
    name: "NWO HIPAA Compliance Framework",
    description:
      "Internal integration target for privacy and security control references.",
    category: "INTERNAL",
    owner: "Compliance Engineering",
    discoveryNotes: [
      "Treat compliance documentation as controls guidance, not proof of certification.",
    ],
  },
  {
    id: "internal-munisible",
    code: "BEAST-MUNISIBLE",
    name: "Munisible Task Force Platform",
    description:
      "Internal integration target for multi-agency coordination workflows.",
    category: "INTERNAL",
    owner: "Operations Engineering",
    discoveryNotes: [
      "Each participating organization requires separate documented authorization.",
    ],
  },
  {
    id: "internal-executive-administration",
    code: "BEAST-EXEC-ADMIN",
    name: "BEAST Executive Administration",
    description:
      "Internal integration target for administrative oversight and reporting.",
    category: "INTERNAL",
    owner: "BEAST Administration",
    discoveryNotes: [
      "Enforce role-based access and separation of administrative duties.",
    ],
  },
];

function createCatalogRecord(
  definition: CatalogDefinition,
): IntegrationRecord {
  return {
    id: definition.id,
    code: definition.code,
    name: definition.name,
    description: definition.description,
    category: definition.category,
    status: IntegrationStatus.PLANNED,
    enabled: false,
    owner: definition.owner,
    communicationMethods: [],
    authenticationMethods: [],
    dataClassifications: [],
    endpoints: [],
    capabilities: {
      inboundWebhooks: false,
      outboundWebhooks: false,
      outboundApi: false,
      inboundApi: false,
      fileExchange: false,
      residentDataExchange: false,
    },
    retryPolicy: {
      maxAttempts: 0,
      initialDelayMs: 0,
      maxDelayMs: 0,
      multiplier: 1,
    },
    authorizationScopes: [],
    evidence: [],
    metadata: {
      discoveryOnly: true,
      discoveryNotes: definition.discoveryNotes,
      catalogSource: "BEAST_INTERNAL_PLANNING",
      createdBy: "SYSTEM_CATALOG",
    },
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  };
}

export const INTEGRATION_CATALOG: readonly IntegrationRecord[] =
  Object.freeze(definitions.map(createCatalogRecord));

export function getCatalogEntries(): readonly IntegrationRecord[] {
  return INTEGRATION_CATALOG;
}

export function getCatalogEntryById(
  id: string,
): IntegrationRecord | undefined {
  return INTEGRATION_CATALOG.find((entry) => entry.id === id);
}

export function getCatalogEntriesByCategory(
  category: IntegrationCategory,
): readonly IntegrationRecord[] {
  return INTEGRATION_CATALOG.filter(
    (entry) => entry.category === category,
  );
}

export function getCatalogEntryCount(): number {
  return INTEGRATION_CATALOG.length;
}

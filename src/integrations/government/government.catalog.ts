
import {
  GovernmentAgencyIdentity,
  GovernmentProgramReference,
} from "./government.types";

/**
 * Government Discovery Catalog
 *
 * This catalog contains public agency and program references.
 *
 * IMPORTANT:
 * - Catalog entries are not agency partnerships.
 * - Catalog entries do not establish API availability.
 * - Catalog entries do not grant access to government systems.
 * - All external connections require separate authorization.
 */

export interface GovernmentCatalogEntry {
  agency: GovernmentAgencyIdentity;
  programs: GovernmentProgramReference[];
  discoveryStatus:
    | "PUBLIC_INFORMATION_ONLY"
    | "INTERFACE_RESEARCH_REQUIRED"
    | "AUTHORIZATION_REQUIRED";
  integrationEnabled: false;
  notes: string[];
}

const federalAgencyEntries: GovernmentCatalogEntry[] = [
  {
    agency: {
      agencyId: "USDA_FNS",
      legalName:
        "United States Department of Agriculture Food and Nutrition Service",
      displayName: "USDA Food and Nutrition Service",
      level: "FEDERAL",
      category: "FOOD_ASSISTANCE",
      jurisdiction: "United States",
      officialWebsite: "https://www.fns.usda.gov",
      publicContactUrl: "https://www.fns.usda.gov/contact-us",
    },
    programs: [
      {
        programId: "USDA_SNAP",
        agencyId: "USDA_FNS",
        programName: "Supplemental Nutrition Assistance Program",
        description:
          "Federal nutrition assistance program administered through participating state agencies.",
        jurisdiction: "United States",
        publicInformationUrl:
          "https://www.fns.usda.gov/snap/supplemental-nutrition-assistance-program",
        requiresSeparateAuthorization: true,
      },
    ],
    discoveryStatus: "INTERFACE_RESEARCH_REQUIRED",
    integrationEnabled: false,
    notes: [
      "Research public program information and state administrative responsibilities.",
      "Do not assume direct federal application-processing access.",
    ],
  },
  {
    agency: {
      agencyId: "CMS",
      legalName: "Centers for Medicare and Medicaid Services",
      displayName: "CMS",
      level: "FEDERAL",
      category: "HEALTHCARE",
      jurisdiction: "United States",
      officialWebsite: "https://www.cms.gov",
      publicContactUrl: "https://www.cms.gov/about-cms/contact",
    },
    programs: [
      {
        programId: "MEDICAID",
        agencyId: "CMS",
        programName: "Medicaid",
        description:
          "Joint federal-state health coverage program administered by states within federal requirements.",
        jurisdiction: "United States",
        publicInformationUrl:
          "https://www.medicaid.gov/medicaid/index.html",
        requiresSeparateAuthorization: true,
      },
      {
        programId: "CHIP",
        agencyId: "CMS",
        programName: "Children's Health Insurance Program",
        description:
          "Federal-state health coverage program for eligible children.",
        jurisdiction: "United States",
        publicInformationUrl:
          "https://www.medicaid.gov/chip/index.html",
        requiresSeparateAuthorization: true,
      },
    ],
    discoveryStatus: "INTERFACE_RESEARCH_REQUIRED",
    integrationEnabled: false,
    notes: [
      "CMS public resources do not establish access to state Medicaid case systems.",
      "Health information exchange requires separate privacy and security review.",
    ],
  },
  {
    agency: {
      agencyId: "SSA",
      legalName: "Social Security Administration",
      displayName: "Social Security Administration",
      level: "FEDERAL",
      category: "DISABILITY_SERVICES",
      jurisdiction: "United States",
      officialWebsite: "https://www.ssa.gov",
      publicContactUrl: "https://www.ssa.gov/agency/contact/",
    },
    programs: [
      {
        programId: "SSI",
        agencyId: "SSA",
        programName: "Supplemental Security Income",
        description:
          "Federal income assistance program for qualifying aged, blind, and disabled individuals.",
        jurisdiction: "United States",
        publicInformationUrl: "https://www.ssa.gov/ssi",
        requiresSeparateAuthorization: true,
      },
      {
        programId: "SSDI",
        agencyId: "SSA",
        programName: "Social Security Disability Insurance",
        description:
          "Federal disability insurance program based on qualifying work history and disability requirements.",
        jurisdiction: "United States",
        publicInformationUrl:
          "https://www.ssa.gov/disability",
        requiresSeparateAuthorization: true,
      },
    ],
    discoveryStatus: "INTERFACE_RESEARCH_REQUIRED",
    integrationEnabled: false,
    notes: [
      "Use public program information for initial resident guidance.",
      "No private claimant records may be accessed without an authorized process.",
    ],
  },
  {
    agency: {
      agencyId: "HUD",
      legalName: "United States Department of Housing and Urban Development",
      displayName: "HUD",
      level: "FEDERAL",
      category: "HOUSING",
      jurisdiction: "United States",
      officialWebsite: "https://www.hud.gov",
      publicContactUrl: "https://www.hud.gov/contact",
    },
    programs: [
      {
        programId: "HUD_HOUSING_CHOICE_VOUCHER",
        agencyId: "HUD",
        programName: "Housing Choice Voucher Program",
        description:
          "Federal rental assistance administered through participating public housing agencies.",
        jurisdiction: "United States",
        publicInformationUrl:
          "https://www.hud.gov/program_offices/public_indian_housing/programs/hcv",
        requiresSeparateAuthorization: true,
      },
    ],
    discoveryStatus: "INTERFACE_RESEARCH_REQUIRED",
    integrationEnabled: false,
    notes: [
      "Local public housing authorities may administer resident-facing services.",
      "Do not assume HUD provides a direct local application endpoint.",
    ],
  },
  {
    agency: {
      agencyId: "HHS",
      legalName: "United States Department of Health and Human Services",
      displayName: "HHS",
      level: "FEDERAL",
      category: "SOCIAL_SERVICES",
      jurisdiction: "United States",
      officialWebsite: "https://www.hhs.gov",
      publicContactUrl: "https://www.hhs.gov/about/contact-us/index.html",
    },
    programs: [
      {
        programId: "HHS_ACF",
        agencyId: "HHS",
        programName: "Administration for Children and Families",
        description:
          "Federal administration supporting programs related to children, families, and communities.",
        jurisdiction: "United States",
        publicInformationUrl: "https://acf.gov",
        requiresSeparateAuthorization: true,
      },
    ],
    discoveryStatus: "PUBLIC_INFORMATION_ONLY",
    integrationEnabled: false,
    notes: [
      "Catalog entry is for public program discovery and research.",
    ],
  },
];

const indianaAgencyEntries: GovernmentCatalogEntry[] = [
  {
    agency: {
      agencyId: "INDIANA_FSSA",
      legalName:
        "Indiana Family and Social Services Administration",
      displayName: "Indiana FSSA",
      level: "STATE",
      category: "PUBLIC_BENEFITS",
      jurisdiction: "Indiana, United States",
      officialWebsite: "https://www.in.gov/fssa/",
      publicContactUrl: "https://www.in.gov/fssa/",
    },
    programs: [
      {
        programId: "INDIANA_SNAP",
        agencyId: "INDIANA_FSSA",
        programName: "Indiana SNAP",
        description:
          "Indiana administration of the Supplemental Nutrition Assistance Program.",
        jurisdiction: "Indiana, United States",
        publicInformationUrl:
          "https://www.in.gov/fssa/dfr/snap-food-assistance/",
        requiresSeparateAuthorization: true,
      },
      {
        programId: "INDIANA_MEDICAID",
        agencyId: "INDIANA_FSSA",
        programName: "Indiana Medicaid",
        description:
          "Indiana Medicaid health coverage programs.",
        jurisdiction: "Indiana, United States",
        publicInformationUrl:
          "https://www.in.gov/medicaid/",
        requiresSeparateAuthorization: true,
      },
      {
        programId: "INDIANA_TANF",
        agencyId: "INDIANA_FSSA",
        programName: "Indiana TANF",
        description:
          "Temporary Assistance for Needy Families program administered in Indiana.",
        jurisdiction: "Indiana, United States",
        publicInformationUrl:
          "https://www.in.gov/fssa/dfr/",
        requiresSeparateAuthorization: true,
      },
      {
        programId: "INDIANA_LIHEAP",
        agencyId: "INDIANA_FSSA",
        programName: "Indiana Energy Assistance Program",
        description:
          "Indiana energy assistance resources for eligible households.",
        jurisdiction: "Indiana, United States",
        publicInformationUrl:
          "https://www.in.gov/ihcda/",
        requiresSeparateAuthorization: true,
      },
    ],
    discoveryStatus: "INTERFACE_RESEARCH_REQUIRED",
    integrationEnabled: false,
    notes: [
      "Primary Indiana public-benefit discovery reference.",
      "No FSSA authorization, credentials, API access, or partnership is implied.",
      "Confirm the responsible administering division for each program.",
      "Research approved application submission and status-sharing procedures.",
    ],
  },
  {
    agency: {
      agencyId: "INDIANA_IHCDA",
      legalName:
        "Indiana Housing and Community Development Authority",
      displayName: "Indiana Housing and Community Development Authority",
      level: "STATE",
      category: "HOUSING",
      jurisdiction: "Indiana, United States",
      officialWebsite: "https://www.in.gov/ihcda/",
      publicContactUrl: "https://www.in.gov/ihcda/",
    },
    programs: [
      {
        programId: "INDIANA_HOUSING_ASSISTANCE",
        agencyId: "INDIANA_IHCDA",
        programName: "Indiana Housing Assistance Resources",
        description:
          "State housing assistance and community development resources.",
        jurisdiction: "Indiana, United States",
        publicInformationUrl: "https://www.in.gov/ihcda/",
        requiresSeparateAuthorization: true,
      },
    ],
    discoveryStatus: "INTERFACE_RESEARCH_REQUIRED",
    integrationEnabled: false,
    notes: [
      "Identify individual program administrators before designing adapters.",
    ],
  },
  {
    agency: {
      agencyId: "INDIANA_DWD",
      legalName: "Indiana Department of Workforce Development",
      displayName: "Indiana DWD",
      level: "STATE",
      category: "WORKFORCE",
      jurisdiction: "Indiana, United States",
      officialWebsite: "https://www.in.gov/dwd/",
      publicContactUrl: "https://www.in.gov/dwd/",
    },
    programs: [
      {
        programId: "INDIANA_WORKFORCE_SERVICES",
        agencyId: "INDIANA_DWD",
        programName: "Indiana Workforce Development Services",
        description:
          "Employment, workforce training, and related public resources.",
        jurisdiction: "Indiana, United States",
        publicInformationUrl: "https://www.in.gov/dwd/",
        requiresSeparateAuthorization: true,
      },
    ],
    discoveryStatus: "PUBLIC_INFORMATION_ONLY",
    integrationEnabled: false,
    notes: [
      "Initial use should focus on public workforce and employment resources.",
    ],
  },
];

const localAgencyEntries: GovernmentCatalogEntry[] = [
  {
    agency: {
      agencyId: "VIGO_COUNTY_GOVERNMENT",
      legalName: "Vigo County Government",
      displayName: "Vigo County Government",
      level: "COUNTY",
      category: "SOCIAL_SERVICES",
      jurisdiction: "Vigo County, Indiana, United States",
      officialWebsite: "https://www.vigocounty.in.gov",
    },
    programs: [],
    discoveryStatus: "PUBLIC_INFORMATION_ONLY",
    integrationEnabled: false,
    notes: [
      "Local discovery reference for county government services.",
      "Identify the appropriate county department before requesting an integration.",
    ],
  },
];

export const governmentCatalog: GovernmentCatalogEntry[] = [
  ...federalAgencyEntries,
  ...indianaAgencyEntries,
  ...localAgencyEntries,
];

export function getGovernmentCatalog(): GovernmentCatalogEntry[] {
  return governmentCatalog.map((entry) => ({
    ...entry,
    agency: { ...entry.agency },
    programs: entry.programs.map((program) => ({
      ...program,
    })),
    notes: [...entry.notes],
  }));
}

export function findGovernmentAgency(
  agencyId: string,
): GovernmentCatalogEntry | undefined {
  return governmentCatalog.find(
    (entry) => entry.agency.agencyId === agencyId,
  );
}

export function findGovernmentProgram(
  programId: string,
): GovernmentProgramReference | undefined {
  for (const entry of governmentCatalog) {
    const program = entry.programs.find(
      (candidate) => candidate.programId === programId,
    );

    if (program) {
      return { ...program };
    }
  }

  return undefined;
}

export function listGovernmentAgenciesByLevel(
  level: GovernmentAgencyIdentity["level"],
): GovernmentCatalogEntry[] {
  return getGovernmentCatalog().filter(
    (entry) => entry.agency.level === level,
  );
}

export function listGovernmentAgenciesByCategory(
  category: GovernmentAgencyIdentity["category"],
): GovernmentCatalogEntry[] {
  return getGovernmentCatalog().filter(
    (entry) => entry.agency.category === category,
  );
}

export function listGovernmentPrograms(
  agencyId: string,
): GovernmentProgramReference[] {
  const entry = findGovernmentAgency(agencyId);

  return entry
    ? entry.programs.map((program) => ({ ...program }))
    : [];
}

export function getGovernmentCatalogSummary() {
  const entries = getGovernmentCatalog();

  return {
    totalAgencies: entries.length,
    totalPrograms: entries.reduce(
      (total, entry) => total + entry.programs.length,
      0,
    ),
    federalAgencies: entries.filter(
      (entry) => entry.agency.level === "FEDERAL",
    ).length,
    stateAgencies: entries.filter(
      (entry) => entry.agency.level === "STATE",
    ).length,
    countyAgencies: entries.filter(
      (entry) => entry.agency.level === "COUNTY",
    ).length,
    enabledIntegrations: entries.filter(
      (entry) => entry.integrationEnabled,
    ).length,
    discoveryOnly: entries.every(
      (entry) => !entry.integrationEnabled,
    ),
  };
}

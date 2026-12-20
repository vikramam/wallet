export interface InsuranceTheme {
  id: string;
  shortName: string;
  bg: string;
  accent: string;
  icon: "shield" | "bolt" | "check" | "square" | "crest";
}

const INSURER_THEMES: Array<{ keywords: string[]; theme: InsuranceTheme }> = [
  {
    keywords: ["icici", "lombard"],
    theme: {
      id: "icici",
      shortName: "ICICI Lombard",
      bg: "linear-gradient(135deg, #9A3412 0%, #7C2D12 45%, #270B0B 100%)",
      accent: "#FDBA74",
      icon: "shield",
    },
  },
  {
    keywords: ["hdfc", "ergo"],
    theme: {
      id: "hdfc",
      shortName: "HDFC ERGO",
      bg: "linear-gradient(135deg, #1E3A8A 0%, #991B1B 78%, #1E1B4B 100%)",
      accent: "#FCA5A5",
      icon: "square",
    },
  },
  {
    keywords: ["acko"],
    theme: {
      id: "acko",
      shortName: "ACKO General",
      bg: "linear-gradient(135deg, #6D28D9 0%, #4C1D95 55%, #1E1B4B 100%)",
      accent: "#DDD6FE",
      icon: "bolt",
    },
  },
  {
    keywords: ["digit", "go digit"],
    theme: {
      id: "digit",
      shortName: "Go Digit",
      bg: "linear-gradient(135deg, #B45309 0%, #78350F 45%, #18181B 100%)",
      accent: "#FDE047",
      icon: "check",
    },
  },
  {
    keywords: ["bajaj", "allianz"],
    theme: {
      id: "bajaj",
      shortName: "Bajaj Allianz",
      bg: "linear-gradient(135deg, #0369A1 0%, #1D4ED8 55%, #0F172A 100%)",
      accent: "#7DD3FC",
      icon: "crest",
    },
  },
  {
    keywords: ["tata", "aig"],
    theme: {
      id: "tata",
      shortName: "Tata AIG",
      bg: "linear-gradient(135deg, #0F172A 0%, #1E40AF 60%, #1E1B4B 100%)",
      accent: "#93C5FD",
      icon: "shield",
    },
  },
  {
    keywords: ["sbi general", "sbi"],
    theme: {
      id: "sbi",
      shortName: "SBI General",
      bg: "linear-gradient(135deg, #1D4ED8 0%, #0369A1 65%, #0C4A6E 100%)",
      accent: "#BAE6FD",
      icon: "crest",
    },
  },
  {
    keywords: ["new india", "oriental", "united india", "national insurance"],
    theme: {
      id: "psu",
      shortName: "Motor Insurance",
      bg: "linear-gradient(135deg, #0F766E 0%, #115E59 55%, #042F2E 100%)",
      accent: "#99F6E4",
      icon: "shield",
    },
  },
];

const DEFAULT_INSURER_THEME: InsuranceTheme = {
  id: "generic",
  shortName: "Motor Insurance",
  bg: "linear-gradient(135deg, #1E3A8A 0%, #1D4ED8 48%, #1E1B4B 100%)",
  accent: "#93C5FD",
  icon: "shield",
};

/** Resolve brand gradient and emblem for a motor insurer name or title. */
export function detectInsuranceTheme(issuer?: string, title?: string): InsuranceTheme {
  const hay = `${issuer || ""} ${title || ""}`.toLowerCase();
  for (const entry of INSURER_THEMES) {
    if (entry.keywords.some((k) => hay.includes(k))) {
      return entry.theme;
    }
  }
  return DEFAULT_INSURER_THEME;
}

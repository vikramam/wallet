export const BANK_ACCOUNT_TYPES = [
  "Savings",
  "Current",
  "NRE",
  "NRO",
  "Others",
] as const;

export type BankAccountType = (typeof BANK_ACCOUNT_TYPES)[number];

export interface BankTheme {
  id: string;
  bankName: string;
  shortMark: string;
  bg: string;
  color: string;
  subColor: string;
  accent: string;
  badgeBg: string;
  badgeColor: string;
  borderColor: string;
}

const BANK_THEMES: Array<BankTheme & { ifscPrefixes: string[]; keywords: string[] }> = [
  {
    id: "hdfc",
    bankName: "HDFC Bank",
    shortMark: "HDFC",
    bg: "linear-gradient(135deg, #003870 0%, #004C8F 58%, #002347 100%)",
    color: "#FFFFFF",
    subColor: "rgba(219, 234, 254, 0.78)",
    accent: "#ED232A",
    badgeBg: "rgba(237, 35, 42, 0.24)",
    badgeColor: "#FECACA",
    borderColor: "rgba(255, 255, 255, 0.16)",
    ifscPrefixes: ["HDFC"],
    keywords: ["HDFC"],
  },
  {
    id: "sbi",
    bankName: "State Bank of India",
    shortMark: "SBI",
    bg: "linear-gradient(135deg, #0E2B5C 0%, #1B4F9C 55%, #0D3575 100%)",
    color: "#FFFFFF",
    subColor: "rgba(186, 230, 253, 0.82)",
    accent: "#00B5EF",
    badgeBg: "rgba(0, 181, 239, 0.22)",
    badgeColor: "#BAE6FD",
    borderColor: "rgba(0, 181, 239, 0.28)",
    ifscPrefixes: ["SBIN"],
    keywords: ["SBI", "STATE BANK"],
  },
  {
    id: "icici",
    bankName: "ICICI Bank",
    shortMark: "ICICI",
    bg: "linear-gradient(135deg, #7C1919 0%, #9E211E 54%, #5A0F12 100%)",
    color: "#FFFFFF",
    subColor: "rgba(254, 215, 170, 0.85)",
    accent: "#F37021",
    badgeBg: "rgba(243, 112, 33, 0.26)",
    badgeColor: "#FED7AA",
    borderColor: "rgba(243, 112, 33, 0.3)",
    ifscPrefixes: ["ICIC"],
    keywords: ["ICICI"],
  },
  {
    id: "axis",
    bankName: "Axis Bank",
    shortMark: "AXIS",
    bg: "linear-gradient(135deg, #6E0D38 0%, #97144D 56%, #500828 100%)",
    color: "#FFFFFF",
    subColor: "rgba(251, 207, 232, 0.82)",
    accent: "#F472B6",
    badgeBg: "rgba(255, 255, 255, 0.16)",
    badgeColor: "#FFFFFF",
    borderColor: "rgba(255, 255, 255, 0.18)",
    ifscPrefixes: ["UTIB"],
    keywords: ["AXIS"],
  },
  {
    id: "kotak",
    bankName: "Kotak Mahindra Bank",
    shortMark: "KOTAK",
    bg: "linear-gradient(135deg, #1E293B 0%, #0F172A 62%, #450A0A 100%)",
    color: "#FFFFFF",
    subColor: "rgba(226, 232, 240, 0.78)",
    accent: "#ED1C24",
    badgeBg: "rgba(237, 28, 36, 0.25)",
    badgeColor: "#FCA5A5",
    borderColor: "rgba(237, 28, 36, 0.28)",
    ifscPrefixes: ["KKBK"],
    keywords: ["KOTAK"],
  },
  {
    id: "idfc",
    bankName: "IDFC FIRST Bank",
    shortMark: "IDFC",
    bg: "linear-gradient(135deg, #7F1D1D 0%, #9D1D27 55%, #450A0A 100%)",
    color: "#FFFFFF",
    subColor: "rgba(254, 226, 226, 0.8)",
    accent: "#FBBF24",
    badgeBg: "rgba(251, 191, 36, 0.22)",
    badgeColor: "#FDE68A",
    borderColor: "rgba(255, 255, 255, 0.16)",
    ifscPrefixes: ["IDFB"],
    keywords: ["IDFC"],
  },
  {
    id: "bob",
    bankName: "Bank of Baroda",
    shortMark: "BOB",
    bg: "linear-gradient(135deg, #EA580C 0%, #F26522 52%, #9A3412 100%)",
    color: "#FFFFFF",
    subColor: "rgba(255, 237, 213, 0.88)",
    accent: "#FEF08A",
    badgeBg: "rgba(255, 255, 255, 0.18)",
    badgeColor: "#FFFFFF",
    borderColor: "rgba(255, 255, 255, 0.22)",
    ifscPrefixes: ["BARB"],
    keywords: ["BARODA", "BOB"],
  },
  {
    id: "canara",
    bankName: "Canara Bank",
    shortMark: "CANARA",
    bg: "linear-gradient(135deg, #0284C7 0%, #0369A1 56%, #075985 100%)",
    color: "#FFFFFF",
    subColor: "rgba(224, 242, 254, 0.85)",
    accent: "#FDB813",
    badgeBg: "rgba(253, 184, 19, 0.24)",
    badgeColor: "#FEF08A",
    borderColor: "rgba(253, 184, 19, 0.28)",
    ifscPrefixes: ["CNRB"],
    keywords: ["CANARA"],
  },
  {
    id: "pnb",
    bankName: "Punjab National Bank",
    shortMark: "PNB",
    bg: "linear-gradient(135deg, #7B1130 0%, #8E1538 55%, #4C0519 100%)",
    color: "#FFFFFF",
    subColor: "rgba(254, 240, 138, 0.85)",
    accent: "#FACC15",
    badgeBg: "rgba(250, 204, 21, 0.22)",
    badgeColor: "#FEF08A",
    borderColor: "rgba(250, 204, 21, 0.26)",
    ifscPrefixes: ["PUNB"],
    keywords: ["PNB", "PUNJAB NATIONAL"],
  },
  {
    id: "yes",
    bankName: "YES Bank",
    shortMark: "YES",
    bg: "linear-gradient(135deg, #002F6C 0%, #00469B 56%, #0A1E45 100%)",
    color: "#FFFFFF",
    subColor: "rgba(219, 234, 254, 0.82)",
    accent: "#EF4444",
    badgeBg: "rgba(239, 68, 68, 0.22)",
    badgeColor: "#FECACA",
    borderColor: "rgba(255, 255, 255, 0.16)",
    ifscPrefixes: ["YESB"],
    keywords: ["YES BANK"],
  },
  {
    id: "indusind",
    bankName: "IndusInd Bank",
    shortMark: "INDUSIND",
    bg: "linear-gradient(135deg, #6B1D1D 0%, #8B2626 55%, #471111 100%)",
    color: "#FFFFFF",
    subColor: "rgba(254, 226, 226, 0.8)",
    accent: "#F59E0B",
    badgeBg: "rgba(255, 255, 255, 0.16)",
    badgeColor: "#FFFFFF",
    borderColor: "rgba(255, 255, 255, 0.18)",
    ifscPrefixes: ["INDB"],
    keywords: ["INDUSIND"],
  },
  {
    id: "federal",
    bankName: "Federal Bank",
    shortMark: "FEDERAL",
    bg: "linear-gradient(135deg, #004B87 0%, #0066B3 55%, #003563 100%)",
    color: "#FFFFFF",
    subColor: "rgba(224, 242, 254, 0.84)",
    accent: "#FBBF24",
    badgeBg: "rgba(251, 191, 36, 0.24)",
    badgeColor: "#FEF08A",
    borderColor: "rgba(251, 191, 36, 0.28)",
    ifscPrefixes: ["FDRL"],
    keywords: ["FEDERAL"],
  },
  {
    id: "union",
    bankName: "Union Bank of India",
    shortMark: "UBI",
    bg: "linear-gradient(135deg, #0C4A6E 0%, #0369A1 55%, #1E293B 100%)",
    color: "#FFFFFF",
    subColor: "rgba(224, 242, 254, 0.8)",
    accent: "#EF4444",
    badgeBg: "rgba(239, 68, 68, 0.24)",
    badgeColor: "#FECACA",
    borderColor: "rgba(255, 255, 255, 0.16)",
    ifscPrefixes: ["UBIN"],
    keywords: ["UNION BANK"],
  },
  {
    id: "hsbc",
    bankName: "HSBC Bank",
    shortMark: "HSBC",
    bg: "linear-gradient(135deg, #1E1E22 0%, #2D2D34 55%, #111115 100%)",
    color: "#FFFFFF",
    subColor: "rgba(228, 228, 231, 0.78)",
    accent: "#DB0011",
    badgeBg: "rgba(219, 0, 17, 0.26)",
    badgeColor: "#FCA5A5",
    borderColor: "rgba(219, 0, 17, 0.3)",
    ifscPrefixes: ["HSBC"],
    keywords: ["HSBC"],
  },
  {
    id: "scb",
    bankName: "Standard Chartered",
    shortMark: "SC",
    bg: "linear-gradient(135deg, #046A38 0%, #0072CE 100%)",
    color: "#FFFFFF",
    subColor: "rgba(224, 242, 254, 0.84)",
    accent: "#38D200",
    badgeBg: "rgba(255, 255, 255, 0.18)",
    badgeColor: "#FFFFFF",
    borderColor: "rgba(255, 255, 255, 0.18)",
    ifscPrefixes: ["SCBL"],
    keywords: ["STANDARD CHARTERED"],
  },
  {
    id: "dbs",
    bankName: "DBS Bank",
    shortMark: "DBS",
    bg: "linear-gradient(135deg, #18181B 0%, #27272A 55%, #3F1014 100%)",
    color: "#FFFFFF",
    subColor: "rgba(228, 228, 231, 0.78)",
    accent: "#EF4444",
    badgeBg: "rgba(239, 68, 68, 0.25)",
    badgeColor: "#FCA5A5",
    borderColor: "rgba(239, 68, 68, 0.26)",
    ifscPrefixes: ["DBSS"],
    keywords: ["DBS"],
  },
];

const DEFAULT_BANK_THEME: BankTheme = {
  id: "generic",
  bankName: "Bank Account",
  shortMark: "BANK",
  bg: "linear-gradient(135deg, #0F2942 0%, #0E4D64 58%, #0A2533 100%)",
  color: "#FFFFFF",
  subColor: "rgba(207, 250, 254, 0.8)",
  accent: "#06B6D4",
  badgeBg: "rgba(6, 182, 212, 0.22)",
  badgeColor: "#A5F3FC",
  borderColor: "rgba(255, 255, 255, 0.16)",
};

export function detectBankTheme(ifscOrText: string, bankNameHint?: string): BankTheme {
  const ifscUpper = (ifscOrText || "").trim().toUpperCase();
  const prefix = ifscUpper.slice(0, 4);

  if (prefix.length === 4) {
    const byIfsc = BANK_THEMES.find((b) => b.ifscPrefixes.includes(prefix));
    if (byIfsc) return byIfsc;
  }

  const combined = `${ifscOrText || ""} ${bankNameHint || ""}`.toUpperCase();
  const byKw = BANK_THEMES.find((b) =>
    b.keywords.some((kw) => combined.includes(kw))
  );
  if (byKw) return byKw;

  if (bankNameHint?.trim()) {
    return {
      ...DEFAULT_BANK_THEME,
      bankName: bankNameHint.trim(),
      shortMark: bankNameHint.trim().slice(0, 6).toUpperCase(),
    };
  }
  return DEFAULT_BANK_THEME;
}

export function maskAccountNumber(accountNo: string): string {
  const clean = accountNo.replace(/\s+/g, "");
  if (clean.length <= 4) return clean;
  const tail = clean.slice(-4);
  return `•••• •••• ${tail}`;
}

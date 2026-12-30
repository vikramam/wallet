"use client";

import type { DocType, VaultDocument } from "@/types/vault";
import { detectCardNetwork, formatDocDisplayNumber } from "@/lib/doc-parsers";
import { detectBankTheme } from "@/lib/bank-themes";
import { detectInsuranceTheme } from "@/lib/insurance-themes";
import { parseExpiryDate } from "@/lib/expiry-date";

function findFieldVal(
  doc: VaultDocument,
  keys: string[],
  labelRegex?: RegExp
): string {
  const byKey = doc.fields.find((f) => keys.includes(f.key) && f.value.trim());
  if (byKey) return byKey.value.trim();
  if (labelRegex) {
    const byLabel = doc.fields.find(
      (f) => labelRegex.test(f.label) && f.value.trim()
    );
    if (byLabel) return byLabel.value.trim();
  }
  return "";
}

type CardNetwork = "visa" | "mastercard" | "rupay" | "amex" | "card";

function resolveCardNetwork(doc: VaultDocument): CardNetwork {
  const fieldNet = findFieldVal(doc, ["network"], /network/i).toLowerCase();
  const combined = `${fieldNet} ${doc.badge} ${doc.title}`.toLowerCase();
  if (combined.includes("rupay")) return "rupay";
  if (combined.includes("visa")) return "visa";
  if (combined.includes("master")) return "mastercard";
  if (combined.includes("amex") || combined.includes("american express")) {
    return "amex";
  }
  const fromDigits = detectCardNetwork(doc.primaryNumber || "").toLowerCase();
  if (fromDigits === "visa") return "visa";
  if (fromDigits === "mastercard") return "mastercard";
  if (fromDigits === "rupay") return "rupay";
  if (fromDigits === "amex") return "amex";
  return "card";
}

function CardNetworkLogo({ network }: { network: CardNetwork }) {
  if (network === "visa") {
    return (
      <div className="flex items-center select-none" aria-label="Visa">
        <span className="font-black italic text-[19px] leading-none tracking-tight text-white">
          VISA
        </span>
      </div>
    );
  }
  if (network === "rupay") {
    return (
      <div className="flex items-center gap-1 select-none" aria-label="RuPay">
        <span className="font-extrabold italic text-sm leading-none tracking-tight text-white">
          RuPay
        </span>
        <svg className="w-4 h-3.5 shrink-0" viewBox="0 0 18 14" fill="none">
          <path d="M2 2l5 5-5 5" stroke="#F97316" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M8 2l5 5-5 5" stroke="#22C55E" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    );
  }
  if (network === "amex") {
    return (
      <span
        className="px-1.5 py-0.5 rounded bg-[#0EA5E9]/90 text-[10px] font-black tracking-wider text-white"
        aria-label="American Express"
      >
        AMEX
      </span>
    );
  }
  if (network === "mastercard") {
    return (
      <div className="flex -space-x-2" aria-label="Mastercard">
        <span className="w-6 h-6 rounded-full bg-[#EA580C]" />
        <span className="w-6 h-6 rounded-full bg-[#FACC15]/90" />
      </div>
    );
  }
  return (
    <span className="text-xs font-bold tracking-widest text-white/75 uppercase">
      CARD
    </span>
  );
}

export function getCategoryAccentColor(type: DocType): string {
  switch (type) {
    case "passport":
      return "#4F46E5";
    case "rc":
    case "dl":
      return "#059669";
    case "insurance":
      return "#2563EB";
    case "card":
      return "#7C3AED";
    case "bank":
      return "#0891B2";
    case "aadhaar":
    case "pan":
    case "other":
    default:
      return "#2563EB";
  }
}

export function isVoterIdDoc(
  doc: Pick<VaultDocument, "type" | "title" | "issuer" | "badge" | "primaryNumber">
): boolean {
  const text = `${doc.title} ${doc.issuer} ${doc.badge}`.toLowerCase();
  if (/voter|epic|election\s*commission|elector/.test(text)) return true;
  const cleanNum = (doc.primaryNumber || "").replace(/\s+/g, "");
  return doc.type === "other" && /^[A-Z]{3}\d{7}$/i.test(cleanNum);
}

export interface CertificateVisualTheme {
  heroBg: string;
  heroColor: string;
  heroBorder: string;
  badgeBg: string;
  badgeColor: string;
  badgeLabel: string;
  thumbBg: string;
  thumbColor: string;
  code: string;
  subLabel: string;
}

export function getCertificateVisual(
  doc: Pick<VaultDocument, "category" | "certCategory" | "title" | "badge" | "hasPdfAttachment">
): CertificateVisualTheme | null {
  if (doc.category !== "certificate" && doc.category !== "education") return null;
  const text = `${doc.title} ${doc.badge} ${doc.certCategory || ""}`.toLowerCase();
  if (/birth/.test(text)) {
    return {
      heroBg: "linear-gradient(135deg, #FFF7ED 0%, #FED7AA 100%)",
      heroColor: "#7C2D12",
      heroBorder: "rgba(234, 88, 12, 0.28)",
      badgeBg: "rgba(124, 45, 18, 0.14)",
      badgeColor: "#7C2D12",
      badgeLabel: "Birth Cert",
      thumbBg: "linear-gradient(135deg, #F97316, #EA580C)",
      thumbColor: "#FFFFFF",
      code: "BC",
      subLabel: "Personal Record",
    };
  }
  if (/marriage|wedding/.test(text)) {
    return {
      heroBg: "linear-gradient(135deg, #FDF2F8 0%, #FBCFE8 100%)",
      heroColor: "#831843",
      heroBorder: "rgba(219, 39, 119, 0.25)",
      badgeBg: "rgba(131, 24, 67, 0.14)",
      badgeColor: "#831843",
      badgeLabel: "Marriage",
      thumbBg: "linear-gradient(135deg, #EC4899, #BE185D)",
      thumbColor: "#FFFFFF",
      code: "MC",
      subLabel: "Personal Record",
    };
  }
  if (doc.certCategory === "medical" || /medical|health|vaccine|report|hospital/.test(text)) {
    return {
      heroBg: "linear-gradient(135deg, #F0FDFA 0%, #99F6E4 100%)",
      heroColor: "#134E4A",
      heroBorder: "rgba(13, 148, 136, 0.25)",
      badgeBg: "rgba(19, 78, 74, 0.14)",
      badgeColor: "#134E4A",
      badgeLabel: "Medical",
      thumbBg: "linear-gradient(135deg, #14B8A6, #0F766E)",
      thumbColor: "#FFFFFF",
      code: "MED",
      subLabel: "Medical Record",
    };
  }
  if (doc.category === "education" || doc.certCategory === "education" || /sem|degree|diploma|mark|sslc|puc|bsc|bca|mca|msc/.test(text)) {
    return {
      heroBg: "linear-gradient(135deg, #EEF2FF 0%, #C7D2FE 100%)",
      heroColor: "#312E81",
      heroBorder: "rgba(79, 70, 229, 0.25)",
      badgeBg: "rgba(49, 46, 129, 0.14)",
      badgeColor: "#312E81",
      badgeLabel: "Education",
      thumbBg: "linear-gradient(135deg, #6366F1, #4338CA)",
      thumbColor: "#FFFFFF",
      code: "EDU",
      subLabel: "Education Record",
    };
  }
  if (doc.certCategory === "property" || /property|deed|land|house|lease|rent/.test(text)) {
    return {
      heroBg: "linear-gradient(135deg, #ECFDF5 0%, #A7F3D0 100%)",
      heroColor: "#064E3B",
      heroBorder: "rgba(5, 150, 105, 0.25)",
      badgeBg: "rgba(6, 78, 59, 0.14)",
      badgeColor: "#064E3B",
      badgeLabel: "Property",
      thumbBg: "linear-gradient(135deg, #10B981, #047857)",
      thumbColor: "#FFFFFF",
      code: "PROP",
      subLabel: "Property Record",
    };
  }
  if (doc.certCategory === "employment" || /\bep\b|work\s*pass|visa|offer|salary|employment|experience/.test(text)) {
    return {
      heroBg: "linear-gradient(135deg, #EFF6FF 0%, #BFDBFE 100%)",
      heroColor: "#1E3A8A",
      heroBorder: "rgba(37, 99, 235, 0.25)",
      badgeBg: "rgba(30, 58, 138, 0.14)",
      badgeColor: "#1E3A8A",
      badgeLabel: /\bep\b|pass|visa/.test(text) ? "Pass" : "Work",
      thumbBg: "linear-gradient(135deg, #0EA5E9, #0369A1)",
      thumbColor: "#FFFFFF",
      code: /\bep\b/.test(text) ? "EP" : "WK",
      subLabel: "Work Record",
    };
  }
  if (/photo|size|headshot|portrait/.test(text)) {
    return {
      heroBg: "linear-gradient(135deg, #F5F3FF 0%, #DDD6FE 100%)",
      heroColor: "#4C1D95",
      heroBorder: "rgba(124, 58, 237, 0.25)",
      badgeBg: "rgba(76, 29, 149, 0.14)",
      badgeColor: "#4C1D95",
      badgeLabel: "Photo",
      thumbBg: "linear-gradient(135deg, #8B5CF6, #6D28D9)",
      thumbColor: "#FFFFFF",
      code: "IMG",
      subLabel: "Saved Photo",
    };
  }
  return {
    heroBg: "linear-gradient(135deg, #F1F5F9 0%, #E0E7FF 100%)",
    heroColor: "#1E293B",
    heroBorder: "rgba(71, 85, 105, 0.25)",
    badgeBg: "rgba(30, 41, 59, 0.14)",
    badgeColor: "#1E293B",
    badgeLabel: doc.hasPdfAttachment ? "PDF" : "Document",
    thumbBg: "linear-gradient(135deg, #64748B, #334155)",
    thumbColor: "#FFFFFF",
    code: doc.hasPdfAttachment ? "PDF" : "DOC",
    subLabel: "Saved Document",
  };
}

export function isPucDoc(
  doc: Pick<VaultDocument, "type" | "category" | "badge" | "title">
): boolean {
  return (
    doc.type === "other" &&
    doc.category === "vehicle" &&
    (doc.badge?.toUpperCase() === "PUC" || /\bPUC\b/i.test(doc.title))
  );
}

export function getCardStyle(
  type: DocType,
  cardNetwork?: string,
  isVoterId = false,
  isPuc = false
): {
  bg: string;
  color: string;
} {
  if (isVoterId) {
    return {
      bg: "linear-gradient(135deg, #F0FDFA 0%, #CCFBF1 52%, #99F6E4 100%)",
      color: "#0F172A",
    };
  }
  if (isPuc) {
    return {
      bg: "linear-gradient(135deg, #0F3D3E 0%, #115E59 52%, #0D9488 100%)",
      color: "#FFFFFF",
    };
  }
  switch (type) {
    case "passport":
      return {
        bg: "linear-gradient(135deg, #091533 0%, #162E63 58%, #0E1F47 100%)",
        color: "#FFFFFF",
      };
    case "card": {
      const net = (cardNetwork || "").toLowerCase();
      if (net.includes("visa")) {
        return {
          bg: "linear-gradient(135deg, #0B1F52 0%, #1E40AF 58%, #1D4ED8 100%)",
          color: "#FFFFFF",
        };
      }
      if (net.includes("master")) {
        return {
          bg: "linear-gradient(135deg, #1C1917 0%, #451A03 55%, #991B1B 100%)",
          color: "#FFFFFF",
        };
      }
      if (net.includes("rupay")) {
        return {
          bg: "linear-gradient(135deg, #04392E 0%, #065F46 52%, #0D9488 100%)",
          color: "#FFFFFF",
        };
      }
      if (net.includes("amex")) {
        return {
          bg: "linear-gradient(135deg, #0F172A 0%, #334155 60%, #475569 100%)",
          color: "#FFFFFF",
        };
      }
      return {
        bg: "linear-gradient(125deg, #4B515E 0%, #232730 44%, #111318 100%)",
        color: "#FFFFFF",
      };
    }
    case "aadhaar":
      return {
        bg: "linear-gradient(135deg, #FFFFFF 0%, #FFF7ED 55%, #EFF6FF 100%)",
        color: "#0F1115",
      };
    case "pan":
      return {
        bg: "linear-gradient(135deg, #E2F4FD 0%, #A9DCF9 55%, #79C4F2 100%)",
        color: "#0C2A44",
      };
    case "rc":
      return {
        bg: "linear-gradient(135deg, #064E3B 0%, #047857 55%, #0D9488 100%)",
        color: "#FFFFFF",
      };
    case "dl":
      return {
        bg: "linear-gradient(135deg, #FEF3C7 0%, #FDE68A 55%, #F59E0B 100%)",
        color: "#291802",
      };
    case "insurance":
      return {
        bg: "linear-gradient(135deg, #1E3A8A 0%, #1D4ED8 48%, #1E1B4B 100%)",
        color: "#FFFFFF",
      };
    case "bank":
      return {
        bg: "linear-gradient(135deg, #0F2942 0%, #0E4D64 58%, #0A2533 100%)",
        color: "#FFFFFF",
      };
    default:
      return {
        bg: "linear-gradient(135deg, #F1F5F9 0%, #CBD5E1 100%)",
        color: "#0F1115",
      };
  }
}

export function SpatialCardArt({
  doc,
  revealed = false,
  profileName,
  cvvRevealed = false,
  onToggleCvv,
  linkedInsurance,
  linkedPuc,
}: {
  doc: VaultDocument;
  revealed?: boolean;
  profileName?: string;
  cvvRevealed?: boolean;
  onToggleCvv?: () => void;
  linkedInsurance?: VaultDocument | null;
  linkedPuc?: VaultDocument | null;
}) {
  const isVoter = isVoterIdDoc(doc);
  const isPuc = isPucDoc(doc);
  const cardNetwork = doc.type === "card" ? resolveCardNetwork(doc) : "card";
  const { bg, color } = getCardStyle(doc.type, cardNetwork, isVoter, isPuc);
  const rawDisplayNumber = revealed
    ? doc.primaryNumber || doc.maskedNumber
    : doc.maskedNumber || doc.primaryNumber;
  const displayNumber = formatDocDisplayNumber(doc.type, rawDisplayNumber);

  const aadhaarDob =
    doc.type === "aadhaar" ? findFieldVal(doc, ["dob"], /dob|birth/i) : "";
  const passportDob =
    doc.type === "passport" ? findFieldVal(doc, ["dob"], /dob|birth/i) : "";
  const passportIssue =
    doc.type === "passport"
      ? findFieldVal(doc, ["issue_date", "doi"], /issue/i)
      : "";
  const passportExpiry =
    doc.type === "passport"
      ? doc.expiryDate ||
        findFieldVal(doc, ["expiry", "valid_till"], /expir|valid/i)
      : "";
  const cardCvv = doc.type === "card" ? findFieldVal(doc, ["cvv"], /cvv|cvc/i) : "";
  const passportBadge = (() => {
    if (doc.type !== "passport") return "";
    const parsedExp = passportExpiry ? parseExpiryDate(passportExpiry) : null;
    if (!parsedExp) return "Passport";
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return parsedExp < today ? "Expired" : `Valid ${parsedExp.getFullYear()}`;
  })();

  const bankIfsc =
    doc.type === "bank" ? findFieldVal(doc, ["ifsc"], /ifsc/i) : "";
  const bankBranch =
    doc.type === "bank" ? findFieldVal(doc, ["branch"], /branch/i) : "";
  const bankAccType =
    doc.type === "bank"
      ? findFieldVal(doc, ["account_type"], /account\s*type|type/i) ||
        doc.badge ||
        "Savings"
      : "";
  const bankName =
    doc.type === "bank"
      ? findFieldVal(doc, ["bank_name"], /bank\s*name/i) || doc.title
      : "";
  const bankTheme =
    doc.type === "bank"
      ? detectBankTheme(`${bankIfsc} ${doc.issuer}`, bankName)
      : null;

  const insInsurer =
    doc.type === "insurance"
      ? findFieldVal(doc, ["insurer"], /insurer/i) || doc.issuer || "Motor Insurance"
      : "";
  const insCoverage =
    doc.type === "insurance"
      ? findFieldVal(doc, ["coverage_type"], /coverage/i) || doc.badge || "Comprehensive"
      : "";
  const insVehicleNo =
    doc.type === "insurance"
      ? findFieldVal(doc, ["vehicle_number"], /vehicle/i)
      : "";
  const insTheme =
    doc.type === "insurance"
      ? detectInsuranceTheme(insInsurer, doc.title)
      : null;

  const certTheme = getCertificateVisual(doc);
  const effectiveBg = bankTheme
    ? bankTheme.bg
    : insTheme
      ? insTheme.bg
      : certTheme
        ? certTheme.heroBg
        : bg;
  const effectiveColor = bankTheme
    ? bankTheme.color
    : insTheme
      ? "#FFFFFF"
      : certTheme
        ? certTheme.heroColor
        : color;
  const borderColor = bankTheme
    ? bankTheme.borderColor
    : certTheme
      ? certTheme.heroBorder
      : doc.type === "aadhaar"
        ? "rgba(245, 158, 11, 0.35)"
        : doc.type === "pan"
          ? "rgba(14, 116, 144, 0.3)"
          : doc.type === "dl"
            ? "rgba(180, 83, 9, 0.35)"
            : "rgba(255, 255, 255, 0.16)";

  const formattedBankNumber =
    doc.type === "bank" && revealed
      ? displayNumber.replace(/(.{4})(?=.)/g, "$1 ").trim()
      : displayNumber;

  return (
    <div
      className="w-full h-full rounded-[22px] px-4 pt-2.5 pb-3.5 flex flex-col justify-between relative overflow-hidden"
      style={{
        background: effectiveBg,
        color: effectiveColor,
        border: `1px solid ${borderColor}`,
      }}
    >
      {/* Aadhaar Authentic Top Tricolor Ribbon */}
      {doc.type === "aadhaar" && (
        <div className="absolute top-0 left-0 right-0 h-1 flex">
          <span className="flex-1 bg-[#FF9933]" />
          <span className="flex-1 bg-[#FFFFFF]" />
          <span className="flex-1 bg-[#138808]" />
        </div>
      )}

      {/* Bank Branded Top Accent Bar */}
      {bankTheme && (
        <div
          className="absolute top-0 left-0 right-0 h-1"
          style={{ backgroundColor: bankTheme.accent }}
        />
      )}

      {/* Subtle Diagonal Glass Sheen */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "linear-gradient(115deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.03) 40%, transparent 66%)",
        }}
      />

      {/* TOP PEEKING HEADER STRIP (always visible even when stacked behind other cards!) */}
      <div
        className={`relative z-10 flex items-center justify-between gap-2 ${
          doc.type === "aadhaar" ? "pt-0.5" : ""
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-1.5 h-4 rounded-full shrink-0"
            style={{ backgroundColor: getCategoryAccentColor(doc.type) }}
          />
          <span className="text-sm font-bold tracking-tight truncate">
            {doc.title}
          </span>
          {profileName && (
            <span className="text-xs opacity-70 truncate shrink-0">
              • {profileName}
            </span>
          )}
        </div>

        <span
          className="text-xs font-semibold px-2.5 py-0.5 rounded-full shrink-0"
          style={
            bankTheme
              ? { backgroundColor: bankTheme.badgeBg, color: bankTheme.badgeColor }
              : certTheme
              ? { backgroundColor: certTheme.badgeBg, color: certTheme.badgeColor }
              : isVoter
              ? { backgroundColor: "rgba(13, 148, 136, 0.14)", color: "#0F766E" }
              : doc.type === "aadhaar"
              ? { backgroundColor: "rgba(224, 62, 45, 0.12)", color: "#B91C1C" }
              : doc.type === "pan"
              ? { backgroundColor: "rgba(12, 42, 68, 0.12)", color: "#0C2A44" }
              : doc.type === "dl"
              ? { backgroundColor: "rgba(41, 24, 2, 0.12)", color: "#451A03" }
              : { backgroundColor: "rgba(255, 255, 255, 0.16)", color: "#FFFFFF" }
          }
        >
          {bankTheme
            ? bankAccType
            : certTheme
            ? certTheme.badgeLabel
            : doc.type === "passport"
            ? passportBadge
            : doc.type === "insurance"
            ? "Insurance"
            : isVoter
            ? "EPIC"
            : doc.badge}
        </span>
      </div>

      {/* REALISTIC MIDDLE + BOTTOM CARD DESIGN BY TYPE */}
      {doc.type === "passport" && (
        <div className="relative z-10 flex-1 flex flex-col justify-between pt-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold tracking-widest text-[#E6C675] uppercase">
                Republic of India
              </div>
              <div className="text-sm font-bold text-white truncate mt-0.5">
                {doc.holderName}
              </div>
            </div>
            {/* Gold e-Passport Crest & Biometric Chip */}
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="w-6 h-4 rounded border border-[#E6C675]/60 flex items-center justify-center">
                <span className="w-2 h-2 rounded-full border border-[#E6C675]" />
              </div>
              <svg
                className="w-7 h-7 text-[#E6C675]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <circle cx="12" cy="12" r="9" />
                <ellipse cx="12" cy="12" rx="4.5" ry="9" />
                <path d="M3 12h18" />
              </svg>
            </div>
          </div>

          {/* Aligned Passport Dates Grid: DOB, Date of Issue, Date of Expiry */}
          <div className="grid grid-cols-3 gap-2 pt-1.5 pb-1">
            <div className="text-left min-w-0">
              <div className="text-[10px] font-semibold tracking-wider uppercase text-[#E6C675]/75">
                DOB
              </div>
              <div className="text-xs font-semibold text-white truncate">
                {passportDob || "—"}
              </div>
            </div>
            <div className="text-center min-w-0">
              <div className="text-[10px] font-semibold tracking-wider uppercase text-[#E6C675]/75">
                Issued
              </div>
              <div className="text-xs font-semibold text-white truncate">
                {passportIssue || "—"}
              </div>
            </div>
            <div className="text-right min-w-0">
              <div className="text-[10px] font-semibold tracking-wider uppercase text-[#E6C675]/75">
                Expires
              </div>
              <div className="text-xs font-semibold text-white truncate">
                {passportExpiry || "—"}
              </div>
            </div>
          </div>

          <div className="pt-1.5 border-t border-[#E6C675]/25 flex items-center justify-between gap-2">
            <span className="font-mono text-sm font-bold tracking-wider text-white">
              {displayNumber}
            </span>
            <span className="font-mono text-xs text-[#E6C675]/80 truncate">
              P&lt;IND&lt;&lt;{doc.holderName.split(" ")[0]?.toUpperCase()}
            </span>
          </div>
        </div>
      )}

      {doc.type === "card" && (
        <div className="relative z-10 flex-1 flex flex-col justify-between pt-2">
          <div className="flex items-center justify-between">
            {/* Gold EMV Chip + Contactless NFC Waves */}
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-6 rounded-md bg-gradient-to-br from-[#FDE68A] via-[#F59E0B] to-[#B45309] border border-amber-200/40 grid grid-cols-2 gap-px p-1">
                <span className="border border-amber-900/35 rounded-[1px]" />
                <span className="border border-amber-900/35 rounded-[1px]" />
              </div>
              <svg
                className="w-5 h-5 text-white/70"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M8.5 16.5a6 6 0 0 0 0-9" />
                <path d="M12 19a9.5 9.5 0 0 0 0-14" />
              </svg>
            </div>
            {/* Authentic Network Logo (Visa / Mastercard / RuPay / Amex) */}
            <CardNetworkLogo network={cardNetwork} />
          </div>

          <div className="flex items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="font-mono text-sm font-bold tracking-widest text-white">
                {displayNumber}
              </div>
              <div className="text-xs text-white/70 mt-0.5 uppercase truncate">
                {doc.holderName}
              </div>
            </div>
            <div className="flex items-end gap-3 shrink-0">
              {cardCvv && onToggleCvv && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleCvv();
                  }}
                  className="text-right px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/15 transition"
                >
                  <div className="text-[10px] text-white/60">CVV</div>
                  <div className="font-mono text-xs font-semibold text-white">
                    {cvvRevealed ? cardCvv : "•••"}
                  </div>
                </button>
              )}
              {doc.expiryDate && (
                <div className="text-right">
                  <div className="text-[10px] text-white/60">VALID THRU</div>
                  <div className="font-mono text-xs font-semibold text-white">
                    {doc.expiryDate}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {doc.type === "aadhaar" && (
        <div className="relative z-10 flex-1 flex flex-col justify-between pt-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {/* Portrait Silhouette */}
              <div className="w-10 h-12 rounded-lg bg-[#DBEAFE] border border-[#BFDBFE] flex items-center justify-center shrink-0">
                <svg
                  className="w-6 h-6 text-[#2563EB]"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <circle cx="12" cy="8.5" r="3.5" />
                  <path d="M5 20c0-3.3 3.1-5.5 7-5.5s7 2.2 7 5.5" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#64748B]">
                  GOVERNMENT OF INDIA
                </div>
                <div className="text-sm font-bold truncate mt-0.5">
                  {doc.holderName}
                </div>
                {aadhaarDob && (
                  <div className="text-xs font-medium text-[#475569]">
                    DOB: {aadhaarDob}
                  </div>
                )}
              </div>
            </div>

            {/* Sunburst Fingerprint Aadhaar Emblem */}
            <svg
              className="w-9 h-9 text-[#E03E2D] shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M4 15a8 8 0 0 1 16 0M7 16a5 5 0 0 1 10 0M10 17a2 2 0 0 1 4 0" />
              <path d="M12 3v2M6 6l1.5 1.5M18 6l-1.5 1.5" stroke="#F59E0B" />
            </svg>
          </div>

          <div className="flex items-end justify-between gap-2 pt-1">
            <div className="font-mono text-base font-bold tracking-wider">
              {displayNumber}
            </div>
            {/* Mini QR Matrix */}
            <div className="w-8 h-8 rounded bg-[#0F1115]/10 grid grid-cols-3 gap-0.5 p-1 shrink-0">
              <span className="bg-[#0F1115]/75" />
              <span />
              <span className="bg-[#0F1115]/75" />
              <span />
              <span className="bg-[#0F1115]/75" />
              <span />
              <span className="bg-[#0F1115]/75" />
              <span className="bg-[#0F1115]/75" />
              <span className="bg-[#0F1115]/75" />
            </div>
          </div>
        </div>
      )}

      {isVoter && (
        <div className="relative z-10 flex-1 flex flex-col justify-between pt-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-bold tracking-wide text-[#0F766E] uppercase truncate">
                Election Commission of India
              </div>
              <div className="text-sm font-bold mt-0.5 uppercase truncate">
                {doc.holderName}
              </div>
            </div>
            {/* ECI Tricolor Ballot Mark */}
            <div className="w-8 h-8 rounded-full bg-white/75 border border-[#0D9488]/30 flex items-center justify-center gap-0.5 shrink-0 shadow-xs">
              <span className="w-1 h-3.5 rounded-full bg-[#FF9933]" />
              <span className="w-1 h-3.5 rounded-full bg-[#1E3A8A]" />
              <span className="w-1 h-3.5 rounded-full bg-[#138808]" />
            </div>
          </div>

          <div className="flex items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] text-[#0F766E] font-semibold">
                Electors Photo Identity Card
              </div>
              <div className="font-mono text-base font-bold tracking-widest mt-0.5">
                {displayNumber}
              </div>
            </div>
            <div className="w-10 h-11 rounded-lg bg-[#FFFFFF]/85 border border-[#0D9488]/35 flex items-center justify-center shrink-0">
              <svg
                className="w-6 h-6 text-[#0F766E]"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <circle cx="12" cy="8.5" r="3.5" />
                <path d="M5 20c0-3.2 3.1-5.5 7-5.5s7 2.3 7 5.5" />
              </svg>
            </div>
          </div>
        </div>
      )}

      {!isVoter && doc.type === "pan" && (
        <div className="relative z-10 flex-1 flex flex-col justify-between pt-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold tracking-wide text-[#0369A1]">
                INCOME TAX DEPARTMENT
              </div>
              <div className="text-sm font-bold mt-0.5 uppercase">
                {doc.holderName}
              </div>
            </div>
            {/* Ashoka / Tax Seal */}
            <div className="w-8 h-8 rounded-full border-2 border-dashed border-[#0369A1]/45 flex items-center justify-center text-xs font-bold text-[#0369A1]">
              IN
            </div>
          </div>

          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-xs text-[#0369A1] font-semibold">
                Permanent Account Number
              </div>
              <div className="font-mono text-base font-bold tracking-widest mt-0.5">
                {displayNumber}
              </div>
            </div>
            <div className="w-10 h-11 rounded-lg bg-[#FFFFFF]/80 border border-[#0284C7]/35 flex items-center justify-center shrink-0">
              <svg
                className="w-6 h-6 text-[#0C4A6E]"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <circle cx="12" cy="8.5" r="3.5" />
                <path d="M5 20c0-3.2 3.1-5.5 7-5.5s7 2.3 7 5.5" />
              </svg>
            </div>
          </div>
        </div>
      )}

      {doc.type === "rc" && (() => {
        const formatCompliance = (
          linkedDoc: VaultDocument | null | undefined,
          emptyText: string
        ) => {
          if (!linkedDoc) {
            return {
              dotColor: "rgba(255,255,255,0.32)",
              dotGlow: "none",
              textColor: "rgba(255,255,255,0.58)",
              label: emptyText,
            };
          }
          const exp = parseExpiryDate(linkedDoc.expiryDate);
          const daysLeft = exp
            ? Math.ceil((exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : null;
          const expShort = exp
            ? exp.toLocaleDateString("en-GB", {
                day: "2-digit",
                month: "short",
                year: "2-digit",
              })
            : linkedDoc.expiryDate || "Check";
          const isExp = daysLeft !== null && daysLeft < 0;
          const isSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 30;
          const dotColor = isExp ? "#F87171" : isSoon ? "#FBBF24" : "#34D399";
          const dotGlow = isExp
            ? "0 0 6px rgba(248,113,113,0.75)"
            : isSoon
            ? "0 0 6px rgba(251,191,36,0.75)"
            : "0 0 6px rgba(52,211,153,0.75)";
          const textColor = isExp ? "#FCA5A5" : isSoon ? "#FDE68A" : "#ECFDF5";
          const label =
            daysLeft === null
              ? expShort
              : daysLeft < 0
              ? `Exp ${expShort}`
              : `${expShort} · ${daysLeft}d`;
          return { dotColor, dotGlow, textColor, label };
        };

        const insKicker = linkedInsurance
          ? `INSURANCE · ${
              findFieldVal(linkedInsurance, ["insurer"], /insurer/i) ||
              linkedInsurance.issuer ||
              "Active"
            }`
          : "INSURANCE";
        const insStatus = formatCompliance(linkedInsurance, "Not linked");
        const pucStatus = formatCompliance(linkedPuc, "Not linked");

        return (
          <div className="relative z-10 flex-1 flex flex-col justify-between pt-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[15px] font-extrabold tracking-tight text-white truncate">
                {doc.holderName}
              </div>
              <div className="w-8 h-6 rounded bg-gradient-to-br from-[#FDE68A] to-[#D97706] border border-amber-200/40 shrink-0" />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-[10px] px-2.5 py-1.5 bg-black/15 border border-white/10 min-w-0">
                <div className="text-[9.5px] font-bold tracking-wide text-[#D1FAE5]/80 truncate">
                  {insKicker}
                </div>
                <div
                  className="flex items-center gap-1.5 text-[11px] font-bold whitespace-nowrap mt-0.5"
                  style={{ color: insStatus.textColor }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: insStatus.dotColor,
                      boxShadow: insStatus.dotGlow,
                    }}
                  />
                  <span className="truncate">{insStatus.label}</span>
                </div>
              </div>

              <div className="rounded-[10px] px-2.5 py-1.5 bg-black/15 border border-white/10 min-w-0">
                <div className="text-[9.5px] font-bold tracking-wide text-[#D1FAE5]/80 truncate">
                  PUC CERTIFICATE
                </div>
                <div
                  className="flex items-center gap-1.5 text-[11px] font-bold whitespace-nowrap mt-0.5"
                  style={{ color: pucStatus.textColor }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: pucStatus.dotColor,
                      boxShadow: pucStatus.dotGlow,
                    }}
                  />
                  <span className="truncate">{pucStatus.label}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-lg bg-white text-[#0F1115] overflow-hidden shadow-sm">
                <span className="px-1.5 py-1 bg-[#1D4ED8] text-white text-xs font-bold">
                  IND
                </span>
                <span className="px-2.5 py-1 font-mono text-sm font-bold tracking-wider">
                  {displayNumber}
                </span>
              </div>
              <span className="text-xs font-semibold text-[#A7F3D0]">
                {doc.statusLabel}
              </span>
            </div>
          </div>
        );
      })()}

      {doc.type === "dl" && (
        <div className="relative z-10 flex-1 flex flex-col justify-between pt-2">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-[#78350F]">
                RTO • SARATHI INDIA
              </div>
              <div className="text-sm font-bold mt-0.5 truncate">
                {/^(?:DOB|DATE OF BIRTH|NAME|DL HOLDER|CARDHOLDER)$/i.test(
                  (doc.holderName || "").trim()
                ) || !doc.holderName?.trim()
                  ? profileName || "DL Holder"
                  : doc.holderName}
              </div>
            </div>
            <div className="w-8 h-6 rounded bg-gradient-to-br from-[#FEF9C3] to-[#D97706] border border-amber-800/30 shrink-0" />
          </div>

          <div className="flex items-end justify-between gap-2">
            <div className="font-mono text-sm font-bold tracking-wider">
              {displayNumber}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {(() => {
                const dlExpStr =
                  doc.expiryDate ||
                  findFieldVal(doc, ["valid_till"], /valid\s*till|expir/i);
                if (!dlExpStr) return null;
                const exp = parseExpiryDate(dlExpStr);
                const isExp = exp ? exp.getTime() < Date.now() : false;
                return (
                  <div className="text-right leading-tight">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-[#78350F]/75">
                      {isExp ? "Expired" : "Valid Until"}
                    </div>
                    <div
                      className="text-xs font-extrabold"
                      style={{ color: isExp ? "#991B1B" : "#451A03" }}
                    >
                      {dlExpStr}
                    </div>
                  </div>
                );
              })()}
              <svg
                className="w-6 h-6 text-[#78350F]/55 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="2.5" />
                <path d="M3 12h6.5M14.5 12H21M12 14.5V21" />
              </svg>
            </div>
          </div>
        </div>
      )}

      {doc.type === "bank" && bankTheme && (
        <div className="relative z-10 flex-1 flex flex-col justify-between pt-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div
                className="text-[11px] font-semibold tracking-wider uppercase truncate"
                style={{ color: bankTheme.subColor }}
              >
                Account Holder
              </div>
              <div className="text-sm font-bold text-white truncate mt-0.5">
                {doc.holderName}
              </div>
            </div>
            {/* Respective Bank Emblem Monogram */}
            <div
              className="px-2.5 py-1 rounded-lg text-xs font-black tracking-wider shrink-0 shadow-sm"
              style={{
                backgroundColor: bankTheme.badgeBg,
                color: bankTheme.color,
                border: `1px solid ${bankTheme.accent}`,
              }}
            >
              {bankTheme.shortMark}
            </div>
          </div>

          <div className="font-mono text-base font-bold tracking-wider text-white">
            {formattedBankNumber}
          </div>

          <div className="pt-1.5 border-t border-white/15 grid grid-cols-2 gap-2">
            <div className="min-w-0 text-left">
              <div
                className="text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: bankTheme.subColor }}
              >
                IFSC Code
              </div>
              <div className="font-mono text-xs font-bold text-white truncate">
                {bankIfsc || "—"}
              </div>
            </div>
            <div className="min-w-0 text-right">
              <div
                className="text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: bankTheme.subColor }}
              >
                Branch
              </div>
              <div className="text-xs font-semibold text-white truncate">
                {bankBranch || "—"}
              </div>
            </div>
          </div>
        </div>
      )}

      {doc.type === "insurance" && (
        <div className="relative z-10 flex-1 flex flex-col justify-between pt-2">
          {/* Watermark Shield */}
          <svg
            className="absolute -right-4 -bottom-5 w-32 h-32 opacity-[0.08] pointer-events-none"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" />
          </svg>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: "rgba(255,255,255,0.16)",
                  border: "1px solid rgba(255,255,255,0.22)",
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={insTheme?.accent || "#93C5FD"}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" />
                  <path d="M9 12l2 2 4-4" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-white truncate">
                  {insInsurer}
                </div>
                <div className="text-[10px] font-semibold text-white/70 uppercase tracking-wider">
                  Motor Insurance
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <span className="text-[10.5px] font-semibold text-white/70">Type: </span>
              <span className="text-[11.5px] font-bold text-white">{insCoverage}</span>
            </div>
          </div>

          <div className="mt-1">
            <div className="text-[9px] font-bold uppercase tracking-wider text-white/60">
              Policy Number
            </div>
            <div className="font-mono text-xs font-bold tracking-wider text-white truncate">
              {displayNumber}
            </div>
          </div>

          <div className="flex items-end justify-between gap-2">
            <span className="px-2 py-1 rounded-lg bg-black/25 border border-white/15 font-mono text-[11px] font-bold text-white truncate">
              {insVehicleNo || "Motor Policy"}
            </span>
            {(() => {
              const exp = parseExpiryDate(doc.expiryDate);
              const daysLeft = exp
                ? Math.ceil((exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
                : null;
              const expColor =
                daysLeft !== null && daysLeft < 0
                  ? "#FCA5A5"
                  : daysLeft !== null && daysLeft <= 30
                  ? "#FDE68A"
                  : "#6EE7B7";
              return (
                <div className="text-right shrink-0">
                  <div className="text-[9px] uppercase tracking-wider text-white/65">
                    {daysLeft !== null && daysLeft < 0 ? "Expired" : "Valid Until"}
                  </div>
                  <div className="text-[11px] font-extrabold" style={{ color: expColor }}>
                    {doc.expiryDate || "Check Date"}
                    {daysLeft !== null
                      ? daysLeft < 0
                        ? ` (${Math.abs(daysLeft)}d ago)`
                        : ` (${daysLeft}d)`
                      : ""}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {isPuc && (() => {
        const regVal = findFieldVal(doc, ["reg_no"], /reg/i) || "";
        const exp = parseExpiryDate(doc.expiryDate);
        const daysLeft = exp
          ? Math.ceil((exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
          : null;
        const expShort = exp
          ? exp.toLocaleDateString("en-GB", {
              day: "2-digit",
              month: "short",
              year: "2-digit",
            })
          : doc.expiryDate || "Check Date";
        const expColor =
          daysLeft !== null && daysLeft < 0
            ? "#FCA5A5"
            : daysLeft !== null && daysLeft <= 30
            ? "#FDE68A"
            : "#6EE7B7";

        return (
          <div className="relative z-10 flex-1 flex flex-col justify-between pt-2">
            {/* Blended CO2 + Leaf Emission Watermark */}
            <svg
              className="absolute -right-2 -bottom-2 w-32 h-32 opacity-[0.11] text-[#CCFBF1] pointer-events-none"
              viewBox="0 0 120 120"
              fill="none"
            >
              <path
                d="M32 76h56a18 18 0 0 0 2.5-35.8A24 24 0 0 0 44 33a20 20 0 0 0-12 43Z"
                fill="currentColor"
              />
              <text
                x="60"
                y="63"
                textAnchor="middle"
                fontFamily="system-ui, sans-serif"
                fontWeight="900"
                fontSize="22"
                fill="#0F3D3E"
              >
                CO₂
              </text>
              <path
                d="M88 26c6 0 12 4 12 11 0 6-5 11-12 11-4 0-7-2-9-4 3-7 5-13 9-18Z"
                fill="currentColor"
              />
            </svg>

            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-[#CCFBF1]"
                style={{
                  backgroundColor: "rgba(255,255,255,0.14)",
                  border: "1px solid rgba(255,255,255,0.22)",
                }}
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M6.5 18h11a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.4 8.5 4.5 4.5 0 0 0 6.5 18Z" />
                  <text
                    x="12"
                    y="15.2"
                    textAnchor="middle"
                    fontFamily="system-ui, sans-serif"
                    fontWeight="800"
                    fontSize="5.8"
                    fill="currentColor"
                    stroke="none"
                  >
                    CO₂
                  </text>
                </svg>
              </div>
              <div className="min-w-0">
                <div
                  className="text-[10px] font-extrabold tracking-wider uppercase"
                  style={{ color: daysLeft !== null && daysLeft < 0 ? "#FCA5A5" : "#99F6E4" }}
                >
                  {daysLeft !== null && daysLeft < 0 ? "Expired On" : "Valid Upto"}
                </div>
                <div
                  className="flex items-baseline gap-2 flex-wrap text-xl font-extrabold tracking-tight leading-tight mt-0.5"
                  style={{ color: daysLeft !== null && daysLeft < 0 ? "#FCA5A5" : "#ECFDF5" }}
                >
                  <span>{expShort}</span>
                  {daysLeft !== null && daysLeft >= 0 && (
                    <span
                      className="text-xs font-bold px-2 py-0.5 rounded-full bg-black/25"
                      style={{ color: expColor }}
                    >
                      {daysLeft}d left
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              {regVal ? (
                <div className="inline-flex items-center rounded-lg bg-white text-[#0F1115] overflow-hidden shadow-sm">
                  <span className="px-1.5 py-1 bg-[#1D4ED8] text-white text-[10px] font-extrabold">
                    IND
                  </span>
                  <span className="px-2.5 py-1 font-mono text-xs font-extrabold tracking-wider">
                    {regVal}
                  </span>
                </div>
              ) : (
                <span className="text-xs font-semibold text-[#99F6E4] truncate">
                  {doc.holderName}
                </span>
              )}
              <div className="font-mono text-[11px] font-bold text-[#CCFBF1] truncate text-right">
                {displayNumber ? `PUCC · ${displayNumber}` : "Emission Test"}
              </div>
            </div>
          </div>
        );
      })()}

      {!isVoter && !isPuc && doc.type === "other" && (
        certTheme ? (
          <div className="relative z-10 flex-1 flex flex-col justify-end pt-2">
            <div className="text-lg font-extrabold tracking-tight leading-tight truncate">
              {doc.holderName || doc.title}
            </div>
            <div className="text-xs font-semibold opacity-75 mt-0.5">
              {certTheme.subLabel} • {doc.hasPdfAttachment ? "PDF Saved" : "Photo Saved"}
            </div>
          </div>
        ) : (
          <div className="relative z-10 flex-1 flex flex-col justify-between pt-2">
            <div className="text-xs opacity-75">{doc.holderName}</div>
            <div className="font-mono text-sm font-bold tracking-wider">
              {displayNumber}
            </div>
          </div>
        )
      )}
    </div>
  );
}

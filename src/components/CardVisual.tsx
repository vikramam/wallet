"use client";

import React from "react";
import type { DocType, VaultDocument } from "@/types/vault";

interface CardTheme {
  bgStyle: string;
  subColor: string;
  pillClass: string;
  btnDark: string;
  btnSoft: string;
  divider: string;
  tricolor?: boolean;
  chip?: boolean;
}

const CARD_THEMES: Record<DocType, CardTheme> = {
  aadhaar: {
    bgStyle:
      "linear-gradient(135deg, #FFFDF9 0%, #FFF3E6 55%, #FFE7D6 100%)",
    subColor: "text-[#6B4E3D]",
    pillClass: "bg-[#E03E2D]/12 text-[#B91C1C]",
    btnDark: "bg-[#0C1419] text-[#FFFFFF]",
    btnSoft: "bg-[#FFFFFF] text-[#0C1419] border border-[#E5D5C5]",
    divider: "border-[#E6CBB3]",
    tricolor: true,
  },
  passport: {
    bgStyle:
      "linear-gradient(135deg, #0A1E42 0%, #153673 55%, #1D4ED8 100%)",
    subColor: "text-[#E7C675]",
    pillClass: "bg-[#F4D078]/20 text-[#FBE39E]",
    btnDark: "bg-[#F4D078] text-[#0C1419]",
    btnSoft: "bg-[#FFFFFF]/15 text-[#FFFFFF]",
    divider: "border-[#FFFFFF]/20",
  },
  pan: {
    bgStyle:
      "linear-gradient(135deg, #E4F4FD 0%, #B8E2FA 55%, #7CC7F5 100%)",
    subColor: "text-[#0C4A6E]",
    pillClass: "bg-[#0369A1]/15 text-[#0369A1]",
    btnDark: "bg-[#0C1419] text-[#FFFFFF]",
    btnSoft: "bg-[#FFFFFF]/80 text-[#0C1419]",
    divider: "border-[#0C4A6E]/15",
  },
  rc: {
    bgStyle:
      "linear-gradient(135deg, #064E3B 0%, #047857 55%, #0D9488 100%)",
    subColor: "text-[#A7F3D0]",
    pillClass: "bg-[#92EC47] text-[#0C1419]",
    btnDark: "bg-[#FFFFFF] text-[#0C1419]",
    btnSoft: "bg-[#FFFFFF]/15 text-[#FFFFFF]",
    divider: "border-[#FFFFFF]/20",
    chip: true,
  },
  dl: {
    bgStyle:
      "linear-gradient(135deg, #FEF3C7 0%, #FDE68A 55%, #FCD34D 100%)",
    subColor: "text-[#78350F]",
    pillClass: "bg-[#0C1419]/10 text-[#0C1419]",
    btnDark: "bg-[#0C1419] text-[#FFFFFF]",
    btnSoft: "bg-[#FFFFFF]/75 text-[#0C1419]",
    divider: "border-[#78350F]/15",
    chip: true,
  },
  card: {
    bgStyle:
      "linear-gradient(135deg, #1E1B4B 0%, #4C1D95 55%, #7E22CE 100%)",
    subColor: "text-[#DDD6FE]",
    pillClass: "bg-[#FFFFFF]/20 text-[#FFFFFF]",
    btnDark: "bg-[#92EC47] text-[#0C1419]",
    btnSoft: "bg-[#FFFFFF]/15 text-[#FFFFFF]",
    divider: "border-[#FFFFFF]/20",
    chip: true,
  },
  other: {
    bgStyle: "linear-gradient(135deg, #F3F5FA 0%, #E7ECF5 100%)",
    subColor: "text-[#6B7482]",
    pillClass: "bg-[#326AFD]/15 text-[#326AFD]",
    btnDark: "bg-[#0C1419] text-[#FFFFFF]",
    btnSoft: "bg-[#FFFFFF] text-[#0C1419]",
    divider: "border-[#DCE2EE]",
  },
};

function CardEmblem({ type }: { type: DocType }) {
  switch (type) {
    case "passport":
      return (
        <svg className="w-36 h-36 opacity-20 pointer-events-none select-none" viewBox="0 0 120 120" fill="none">
          <circle cx="60" cy="60" r="46" stroke="#F4D078" strokeWidth="2.2" />
          <ellipse cx="60" cy="60" rx="24" ry="46" stroke="#F4D078" strokeWidth="1.6" />
          <path d="M14 60h92M22 38h76M22 82h76" stroke="#F4D078" strokeWidth="1.6" />
          <circle cx="60" cy="18" r="4" fill="#F4D078" />
        </svg>
      );
    case "aadhaar":
      return (
        <svg className="w-36 h-36 opacity-25 pointer-events-none select-none" viewBox="0 0 120 120" fill="none">
          <path d="M22 68a38 38 0 0 1 76 0" stroke="#E03E2D" strokeWidth="4" strokeLinecap="round" />
          <path d="M32 72a28 28 0 0 1 56 0" stroke="#F59E0B" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M42 76a18 18 0 0 1 36 0" stroke="#E03E2D" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M51 80a9 9 0 0 1 18 0" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
          <path d="M60 18v10M35 25l5 9M85 25l-5 9M18 44l9 4M102 44l-9 4" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    case "pan":
      return (
        <svg className="w-36 h-36 opacity-20 pointer-events-none select-none" viewBox="0 0 120 120" fill="none">
          <circle cx="60" cy="60" r="42" stroke="#0C4A6E" strokeWidth="2.5" strokeDasharray="6 4" />
          <circle cx="60" cy="60" r="28" stroke="#0C4A6E" strokeWidth="2" />
          <path d="M60 22l7 21h22l-18 13 7 21-18-13-18 13 7-21-18-13h22z" stroke="#0C4A6E" strokeWidth="2" />
        </svg>
      );
    case "rc":
      return (
        <svg className="w-40 h-40 opacity-20 pointer-events-none select-none" viewBox="0 0 140 120" fill="none">
          <path d="M22 74l12-24c3-6 9-10 16-10h40c7 0 13 4 16 10l12 24" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" />
          <rect x="16" y="72" width="108" height="22" rx="8" stroke="#FFFFFF" strokeWidth="3.5" />
          <circle cx="38" cy="96" r="10" stroke="#FFFFFF" strokeWidth="3.5" />
          <circle cx="102" cy="96" r="10" stroke="#FFFFFF" strokeWidth="3.5" />
        </svg>
      );
    case "dl":
      return (
        <svg className="w-36 h-36 opacity-20 pointer-events-none select-none" viewBox="0 0 120 120" fill="none">
          <circle cx="60" cy="60" r="42" stroke="#0C1419" strokeWidth="5" />
          <circle cx="60" cy="60" r="11" stroke="#0C1419" strokeWidth="4" />
          <path d="M20 56h29M71 56h29M60 71v31" stroke="#0C1419" strokeWidth="5" strokeLinecap="round" />
        </svg>
      );
    case "card":
      return (
        <svg className="w-40 h-40 opacity-25 pointer-events-none select-none" viewBox="0 0 140 120" fill="none">
          <circle cx="58" cy="60" r="32" fill="#F43F5E" fillOpacity="0.55" />
          <circle cx="88" cy="60" r="32" fill="#F59E0B" fillOpacity="0.55" />
          <path d="M18 30c6 8 6 20 0 28M27 24c9 11 9 29 0 40" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg className="w-32 h-32 opacity-15 pointer-events-none select-none" viewBox="0 0 120 120" fill="none">
          <rect x="24" y="18" width="72" height="84" rx="12" stroke="#0C1419" strokeWidth="3" />
          <path d="M40 46h40M40 62h40M40 78h24" stroke="#0C1419" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
  }
}

interface CardVisualProps {
  doc: VaultDocument;
  profileName?: string;
  isOpen: boolean;
  revealNumber?: boolean;
  interactive?: boolean;
  onToggle?: () => void;
  onCopy?: () => void;
  onDetails?: () => void;
  onBringToTop?: () => void;
}

export function CardVisual({
  doc,
  profileName,
  isOpen,
  revealNumber = false,
  interactive = true,
  onToggle,
  onCopy,
  onDetails,
  onBringToTop,
}: CardVisualProps) {
  const theme = CARD_THEMES[doc.type] || CARD_THEMES.other;
  const isLightText =
    doc.type === "passport" || doc.type === "rc" || doc.type === "card";
  const textColor = isLightText ? "#FFFFFF" : "#0C1419";
  const borderCol =
    doc.type === "aadhaar"
      ? "#F2D7BF"
      : doc.type === "passport"
      ? "#264FA3"
      : doc.type === "pan"
      ? "#8CC6EC"
      : doc.type === "rc"
      ? "#10B981"
      : doc.type === "dl"
      ? "#F59E0B"
      : doc.type === "card"
      ? "#8B5CF6"
      : "#DCE2EE";

  const displayedNum = revealNumber
    ? doc.primaryNumber || doc.maskedNumber
    : doc.maskedNumber || doc.primaryNumber;

  return (
    <div
      onClick={interactive ? onToggle : undefined}
      className={`relative overflow-hidden card-gloss rounded-[24px] p-4 ${
        isOpen ? "pb-4" : "pb-11"
      } ${interactive ? "cursor-pointer tap-press stack-ease" : ""}`}
      style={{
        background: theme.bgStyle,
        color: textColor,
        border: `1px solid ${borderCol}`,
      }}
    >
      {theme.tricolor && (
        <div className="absolute top-0 left-0 right-0 h-1.5 flex overflow-hidden rounded-t-[24px]">
          <span className="flex-1 bg-[#FF9933]" />
          <span className="flex-1 bg-[#FFFFFF]" />
          <span className="flex-1 bg-[#138808]" />
        </div>
      )}

      <div className="absolute -right-4 -bottom-4 pointer-events-none">
        <CardEmblem type={doc.type} />
      </div>

      <div
        className={`relative z-10 flex items-start justify-between gap-2 ${
          theme.tricolor ? "pt-1" : ""
        }`}
      >
        <div className="min-w-0">
          <div className="text-xs font-semibold tracking-wide opacity-80 truncate">
            {doc.issuer}
          </div>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <h2 className="text-lg font-bold leading-tight">{doc.title}</h2>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${theme.pillClass}`}
            >
              {doc.badge}
            </span>
          </div>
          <p className={`text-sm mt-1.5 ${theme.subColor}`}>
            {profileName ? `${profileName} • ` : ""}
            {doc.holderName} •{" "}
            <span className="font-mono font-bold">{displayedNum}</span>
          </p>
        </div>

        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${theme.pillClass}`}
          >
            {doc.statusLabel}
          </span>
          {theme.chip && (
            <div className="w-8 h-6 rounded-md bg-gradient-to-br from-[#FDE68A] to-[#D97706] border border-[#B45309]/40 flex items-center justify-center shrink-0">
              <div className="w-4 h-3 border border-[#78350F]/45 rounded-sm" />
            </div>
          )}
        </div>
      </div>

      {isOpen && (
        <div
          className={`relative z-10 mt-3.5 pt-3 border-t ${theme.divider} space-y-3`}
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate opacity-85">
              {doc.hasFrontImage || doc.hasBackImage
                ? `Encrypted scans saved (${
                    [doc.hasFrontImage ? "Front" : "", doc.hasBackImage ? "Back" : ""]
                      .filter(Boolean)
                      .join(" + ")
                  })`
                : "Text fields encrypted locally"}
            </span>
            {interactive && onBringToTop && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onBringToTop();
                }}
                className="font-semibold underline underline-offset-2 shrink-0"
              >
                Bring to Top
              </button>
            )}
          </div>

          {interactive && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCopy?.();
                }}
                className={`flex-1 py-2.5 rounded-full text-sm font-semibold ${theme.btnSoft}`}
              >
                Copy #
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDetails?.();
                }}
                className={`flex-1 py-2.5 rounded-full text-sm font-semibold ${theme.btnDark}`}
              >
                Details &amp; Share
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

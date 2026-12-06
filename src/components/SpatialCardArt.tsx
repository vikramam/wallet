"use client";

import React from "react";
import type { DocType, VaultDocument } from "@/types/vault";

export function getCardStyle(type: DocType): {
  bg: string;
  color: string;
} {
  switch (type) {
    case "passport":
      return {
        bg: "linear-gradient(135deg, #0D1528 0%, #192646 65%, #111A30 100%)",
        color: "#FFFFFF",
      };
    case "card":
      return {
        bg: "linear-gradient(125deg, #646A75 0%, #2B2F37 42%, #14161B 100%)",
        color: "#FFFFFF",
      };
    case "aadhaar":
      return {
        bg: "linear-gradient(135deg, #FFFFFF 0%, #E7F0FB 100%)",
        color: "#0F1115",
      };
    case "pan":
      return {
        bg: "linear-gradient(135deg, #0D646B 0%, #154A6A 52%, #1C2F57 100%)",
        color: "#FFFFFF",
      };
    case "rc":
      return {
        bg: "linear-gradient(135deg, #065F46 0%, #0D9488 100%)",
        color: "#FFFFFF",
      };
    case "dl":
      return {
        bg: "linear-gradient(135deg, #FEF3C7 0%, #FDE68A 55%, #FCD34D 100%)",
        color: "#0F1115",
      };
    default:
      return {
        bg: "linear-gradient(135deg, #E2E8F0 0%, #CBD5E1 100%)",
        color: "#0F1115",
      };
  }
}

export function SpatialCardArt({
  doc,
  revealed = false,
  profileName,
}: {
  doc: VaultDocument;
  revealed?: boolean;
  profileName?: string;
}) {
  const { bg, color } = getCardStyle(doc.type);
  const displayNumber = revealed
    ? doc.primaryNumber || doc.maskedNumber
    : doc.maskedNumber || doc.primaryNumber;

  return (
    <div
      className="w-full h-full rounded-[18px] p-4 flex flex-col justify-between relative overflow-hidden"
      style={{ background: bg, color }}
    >
      {/* Subtle diagonal glass sheen */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "linear-gradient(115deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.02) 42%, transparent 68%)",
        }}
      />

      {/* Top Row */}
      {doc.type === "aadhaar" ? (
        <div className="relative z-10 flex items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="text-base font-bold tracking-tight leading-none">
              {doc.title}
            </div>
            <div className="flex gap-1 pt-0.5">
              <span className="w-11 h-1 rounded-full bg-[#EF4444]" />
              <span className="w-6 h-1 rounded-full bg-[#3B82F6]" />
            </div>
          </div>
          <svg
            className="w-8 h-8 text-[#E03E2D] shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="M4 15a8 8 0 0 1 16 0M7 16a5 5 0 0 1 10 0M10 17a2 2 0 0 1 4 0" />
            <path
              d="M12 3v2M6 6l1.5 1.5M18 6l-1.5 1.5"
              stroke="#F59E0B"
            />
          </svg>
        </div>
      ) : doc.type === "card" ? (
        <div className="relative z-10 flex items-center justify-between gap-2">
          <span className="text-base font-bold tracking-tight truncate">
            {doc.title}
          </span>
          <div className="flex -space-x-2 shrink-0">
            <span className="w-5 h-5 rounded-full bg-[#EA580C]" />
            <span className="w-5 h-5 rounded-full bg-[#FACC15]/90" />
          </div>
        </div>
      ) : (
        <div className="relative z-10 flex items-center justify-between gap-2">
          <span className="text-base font-bold tracking-tight truncate">
            {doc.title}
          </span>
          <span className="text-xs px-2.5 py-0.5 rounded-full bg-white/15 font-medium shrink-0">
            {profileName || doc.badge}
          </span>
        </div>
      )}

      {/* Bottom Row */}
      {doc.type === "aadhaar" ? (
        <div className="relative z-10 flex items-end justify-between gap-2">
          <div className="flex items-end gap-2 min-w-0">
            <div className="w-8 h-9 rounded-lg bg-[#C7DCF5] flex items-center justify-center shrink-0">
              <svg
                className="w-5 h-5 text-[#3B82F6]"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <circle cx="12" cy="8" r="4" />
                <path d="M4 20c0-3.5 3.6-6 8-6s8 2.5 8 6" />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="text-xs opacity-70 truncate">{doc.holderName}</div>
              <div className="font-mono text-sm font-bold tracking-wider truncate">
                {displayNumber}
              </div>
            </div>
          </div>
          <div className="w-7 h-7 rounded bg-[#0F1115]/10 grid grid-cols-3 gap-0.5 p-1 shrink-0">
            <span className="bg-[#0F1115]/70" />
            <span />
            <span className="bg-[#0F1115]/70" />
            <span />
            <span className="bg-[#0F1115]/70" />
            <span />
            <span className="bg-[#0F1115]/70" />
            <span className="bg-[#0F1115]/70" />
            <span className="bg-[#0F1115]/70" />
          </div>
        </div>
      ) : doc.type === "pan" ? (
        <div className="relative z-10 flex items-end justify-between gap-2">
          <div className="min-w-0 pb-0.5">
            <div className="font-mono text-sm font-bold tracking-wider text-white/95 truncate">
              {displayNumber}
            </div>
            <div className="text-xs text-white/75 truncate mt-0.5">
              {doc.holderName}
            </div>
          </div>
          <div className="w-9 h-10 rounded-lg bg-[#E2E8F0] border border-white/40 flex items-center justify-center shrink-0">
            <svg
              className="w-6 h-6 text-[#334155]"
              fill="currentColor"
              viewBox="0 0 24 24"
            >
              <circle cx="12" cy="8.5" r="3.5" />
              <path d="M5 20c0-3.2 3.1-5.5 7-5.5s7 2.3 7 5.5" />
            </svg>
          </div>
        </div>
      ) : doc.type === "card" ? (
        <div className="relative z-10 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs text-white/70 truncate">{doc.holderName}</div>
            <div className="font-mono text-sm text-white/95 font-bold tracking-wider truncate">
              {displayNumber}
            </div>
          </div>
          <div className="w-7 h-5 rounded bg-gradient-to-br from-amber-200 to-amber-500 opacity-90 shrink-0" />
        </div>
      ) : (
        <div className="relative z-10 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs opacity-75 truncate">{doc.holderName}</div>
            <div className="font-mono text-sm font-bold tracking-wider truncate mt-0.5">
              {displayNumber}
            </div>
          </div>
          {doc.type === "passport" && (
            <svg
              className="w-8 h-8 text-[#E6C675]/80 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <circle cx="12" cy="12" r="9" />
              <ellipse cx="12" cy="12" rx="4.5" ry="9" />
              <path d="M3 12h18" />
            </svg>
          )}
        </div>
      )}
    </div>
  );
}

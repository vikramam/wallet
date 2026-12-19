"use client";

import React from "react";
import { Calendar } from "lucide-react";

export type DateFieldMode = "full" | "mmyy";

export function detectDateFieldMode(
  key: string,
  label: string,
  docType?: string
): DateFieldMode | null {
  const k = (key || "").toLowerCase();
  const l = (label || "").toLowerCase();
  if (
    (docType === "card" && (k === "expiry" || /expir|valid/.test(l))) ||
    /mm\s*\/\s*yy/.test(l)
  ) {
    return "mmyy";
  }
  if (
    ["dob", "issue_date", "doi", "expiry", "valid_till", "valid_upto", "reg_date"].includes(k) ||
    /\b(?:dob|birth|date|issue|expir|valid|validity)\b/i.test(l)
  ) {
    return "full";
  }
  return null;
}

export function formatAutoSlashDate(raw: string, mode: DateFieldMode): string {
  const maxDigits = mode === "mmyy" ? 4 : 8;
  const digits = raw.replace(/\D/g, "").slice(0, maxDigits);
  if (mode === "mmyy") {
    if (digits.length <= 2) return digits;
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function toIsoDate(ddmmyyyy: string): string {
  const m = ddmmyyyy.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return "";
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function fromIsoDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function isDateValid(val: string, mode: DateFieldMode): boolean {
  const digits = val.replace(/\D/g, "");
  if (mode === "mmyy") {
    if (digits.length < 4) return true;
    const mm = Number(digits.slice(0, 2));
    return mm >= 1 && mm <= 12;
  }
  if (digits.length < 8) return true;
  const dd = Number(digits.slice(0, 2));
  const mm = Number(digits.slice(2, 4));
  const yyyy = Number(digits.slice(4, 8));
  return dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12 && yyyy >= 1900 && yyyy <= 2099;
}

export function SmartDateInput({
  value,
  onChange,
  mode = "full",
  placeholder,
  className = "w-full px-3 py-2.5 rounded-xl text-sm font-medium focus:outline-none",
  style,
}: {
  value: string;
  onChange: (nextVal: string) => void;
  mode?: DateFieldMode;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const invalid = !isDateValid(value, mode);
  const resolvedPlaceholder =
    placeholder || (mode === "mmyy" ? "MM/YY" : "DD/MM/YYYY");

  return (
    <div className="relative flex items-center">
      <input
        type="text"
        inputMode="numeric"
        maxLength={mode === "mmyy" ? 5 : 10}
        placeholder={resolvedPlaceholder}
        value={value}
        onChange={(e) => onChange(formatAutoSlashDate(e.target.value, mode))}
        className={`${className} ${mode === "full" ? "pr-9" : ""}`}
        style={{
          ...style,
          ...(invalid ? { border: "1px solid #F59E0B" } : {}),
        }}
      />
      {mode === "full" && (
        <label
          title="Pick date from calendar"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg flex items-center justify-center cursor-pointer hover:opacity-80"
          style={{ color: "var(--text-secondary)" }}
        >
          <Calendar className="w-3.5 h-3.5 pointer-events-none" />
          <input
            type="date"
            value={toIsoDate(value)}
            onChange={(e) => {
              const formatted = fromIsoDate(e.target.value);
              if (formatted) onChange(formatted);
            }}
            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
            aria-label="Pick date from calendar"
          />
        </label>
      )}
    </div>
  );
}

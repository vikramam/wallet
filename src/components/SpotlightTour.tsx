"use client";

import React, { useEffect, useState } from "react";

export const TOUR_SEEN_KEY = "docvault-tour-seen";

interface TourStep {
  target: string;
  title: string;
  desc: string;
  placement: "top" | "bottom";
}

const TOUR_STEPS: TourStep[] = [
  {
    target: "capsule",
    placement: "bottom",
    title: "Overview Briefing, Expand & Lock",
    desc: "Tap the Shield icon (green, amber, or red by status) anytime to reopen your Overview Briefing, fan out cards, unmask numbers, or lock your wallet.",
  },
  {
    target: "fab",
    placement: "top",
    title: "Tap + to Scan or Add Any Doc",
    desc: "Auto-scan any ID, PDF, or QR, pick Identity, Vehicle (RC, Insurance, PUC), Bank Account, Card, or upload Certificates & Education papers — 100% on-device.",
  },
  {
    target: "vault",
    placement: "top",
    title: "Search, Bundled Vehicles & Quick Copy",
    desc: "Search any ID, filter by family member, view linked Insurance & PUC expanded under each RC with readable dates, and copy numbers in 1 tap.",
  },
  {
    target: "profile",
    placement: "top",
    title: "Family Circle & Encrypted Sharing",
    desc: "Manage profiles for yourself and family members, transfer IDs between them, or share password-protected .docvault files.",
  },
  {
    target: "settings",
    placement: "top",
    title: "100% Local, Biometric & Drive Sync",
    desc: "Everything stays encrypted on your phone with Biometric/PIN lock, Display Size controls, offline backups, and optional Google Drive sync.",
  },
];

interface SpotlightTourProps {
  open: boolean;
  onClose: () => void;
  onStepTarget?: (target: string) => void;
}

export function SpotlightTour({ open, onClose, onStepTarget }: SpotlightTourProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!open) return;
    setStepIdx(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const target = TOUR_STEPS[stepIdx]?.target;
    if (target) onStepTarget?.(target);

    const updateRect = () => {
      if (!target) return;
      const el = document.querySelector(`[data-tour="${target}"]`);
      if (el) {
        setRect(el.getBoundingClientRect());
      } else {
        setRect(null);
      }
    };
    updateRect();
    const t = setTimeout(updateRect, 60);
    window.addEventListener("resize", updateRect);
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", updateRect);
    };
  }, [open, stepIdx, onStepTarget]);

  if (!open) return null;

  const step = TOUR_STEPS[stepIdx];
  const isLast = stepIdx === TOUR_STEPS.length - 1;

  function finish() {
    localStorage.setItem(TOUR_SEEN_KEY, "true");
    onClose();
  }

  const tooltipStyle: React.CSSProperties =
    step.placement === "bottom" && rect
      ? { top: Math.min(window.innerHeight - 230, rect.bottom + 14) }
      : rect
      ? { bottom: Math.max(88, window.innerHeight - rect.top + 14) }
      : { bottom: 96 };

  return (
    <div className="fixed inset-0 z-[80]">
      <div
        className="absolute inset-0 bg-black/75 transition-opacity"
        onClick={finish}
      />

      {rect && (
        <div
          className="fixed pointer-events-none rounded-full transition-all duration-300"
          style={{
            left: rect.left - 6,
            top: rect.top - 6,
            width: rect.width + 12,
            height: rect.height + 12,
            boxShadow:
              "0 0 0 3px rgba(59, 130, 246, 0.85), 0 0 28px rgba(59, 130, 246, 0.7)",
            backgroundColor: "rgba(255,255,255,0.08)",
          }}
        />
      )}

      <div
        className="fixed left-4 right-4 max-w-sm mx-auto rounded-2xl p-4 space-y-2.5 shadow-2xl"
        style={{
          ...tooltipStyle,
          backgroundColor: "var(--bg-sheet)",
          border: "1px solid rgba(96, 165, 250, 0.45)",
          color: "var(--text-primary)",
        }}
      >
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#3B82F6]">
            Step {stepIdx + 1} of {TOUR_STEPS.length}
          </span>
          <button
            type="button"
            onClick={finish}
            className="text-xs font-semibold"
            style={{ color: "var(--text-secondary)" }}
          >
            Skip
          </button>
        </div>

        <div className="text-sm font-bold">{step.title}</div>
        <p
          className="text-xs leading-relaxed"
          style={{ color: "var(--text-secondary)" }}
        >
          {step.desc}
        </p>

        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-1.5">
            {TOUR_STEPS.map((s, i) => (
              <span
                key={s.target}
                className={`h-1.5 rounded-full transition-all ${
                  i === stepIdx ? "w-4 bg-[#326AFD]" : "w-1.5 bg-slate-500/40"
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="px-3 py-1.5 rounded-full text-xs font-semibold"
                style={{
                  backgroundColor: "var(--bg-thumb)",
                  color: "var(--text-primary)",
                }}
              >
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => (isLast ? finish() : setStepIdx((i) => i + 1))}
              className="tap-press px-3.5 py-1.5 rounded-full bg-[#326AFD] text-white text-xs font-bold"
            >
              {isLast ? "Done ✓" : "Next →"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

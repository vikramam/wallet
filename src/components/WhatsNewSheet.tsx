"use client";

import { FileUp, Share2, UserCheck } from "lucide-react";

export const WHATS_NEW_VERSION = "2027-01-02";
export const WHATS_NEW_SEEN_KEY = "docvault-whats-new-seen";

interface WhatsNewSheetProps {
  open: boolean;
  onDismiss: () => void;
}

const HIGHLIGHTS = [
  {
    icon: FileUp,
    title: "Open backups directly",
    desc: "Tap any .docvault file from WhatsApp or Files to preview and restore in seconds.",
    tintBg: "rgba(16, 185, 129, 0.13)",
    tintBorder: "rgba(16, 185, 129, 0.24)",
    tintColor: "#10B981",
  },
  {
    icon: UserCheck,
    title: "Safer owner selection",
    desc: "New IDs require choosing who they belong to before saving, avoiding mix-ups.",
    tintBg: "rgba(244, 63, 94, 0.13)",
    tintBorder: "rgba(244, 63, 94, 0.24)",
    tintColor: "#F43F5E",
  },
  {
    icon: Share2,
    title: "Share with friends",
    desc: "Invite family and friends to DocVault in one tap from Settings.",
    tintBg: "rgba(59, 130, 246, 0.13)",
    tintBorder: "rgba(59, 130, 246, 0.24)",
    tintColor: "#3B82F6",
  },
];

export function WhatsNewSheet({ open, onDismiss }: WhatsNewSheetProps) {
  if (!open) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
      className="fixed inset-0 z-[78] bg-black/70 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 modal-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="whats-new-title"
    >
      <div
        className="w-full max-w-md rounded-t-[32px] sm:rounded-[32px] px-7 pt-3 pb-7 shadow-2xl modal-sheet-in"
        style={{
          backgroundColor: "var(--bg-sheet)",
          color: "var(--text-primary)",
          borderTop: "1px solid var(--border-subtle)",
        }}
      >
        <div
          className="w-10 h-1 rounded-full mx-auto mb-6"
          style={{ backgroundColor: "var(--border-subtle)" }}
        />

        <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#3B82F6] mb-2">
          What&apos;s New
        </div>
        <h2
          id="whats-new-title"
          className="text-[28px] font-extrabold tracking-[-0.04em] leading-[1.08] mb-6"
        >
          Fresh updates
          <br />
          in DocVault
        </h2>

        <div className="mb-7">
          {HIGHLIGHTS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex items-start gap-4 py-3.5"
                style={
                  idx === 0
                    ? { paddingTop: 0 }
                    : { borderTop: "1px solid var(--border-subtle)" }
                }
              >
                <div
                  className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5"
                  style={{
                    backgroundColor: item.tintBg,
                    border: `1px solid ${item.tintBorder}`,
                    color: item.tintColor,
                  }}
                >
                  <Icon className="w-[18px] h-[18px]" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-bold tracking-[-0.01em] mb-0.5">
                    {item.title}
                  </div>
                  <p
                    className="text-[13px] leading-[1.42]"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {item.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="tap-press w-full py-3.5 rounded-full text-[15px] font-bold tracking-[-0.01em]"
          style={{
            backgroundColor: "var(--accent-fab-bg)",
            color: "var(--accent-fab-icon)",
          }}
        >
          Continue
        </button>
      </div>
    </div>
  );
}

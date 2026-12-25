"use client";

import { useMemo, useState } from "react";
import type { FamilyProfile, VaultDocument } from "@/types/vault";
import { parseExpiryDate } from "@/lib/expiry-date";
import { findLinkedInsuranceForRc, findLinkedPucForRc } from "@/lib/vault-db";

interface VaultOverviewProps {
  documents: VaultDocument[];
  profiles: FamilyProfile[];
  activeProfileId: string;
  onSelectProfile: (id: string) => void;
  onSelectDoc: (doc: VaultDocument) => void;
  onOpenVehicleWallet: () => void;
  onOpenSettings: () => void;
}

interface AttentionItem {
  doc: VaultDocument;
  daysLeft: number;
  isExpired: boolean;
  label: string;
  ownerName: string;
}

function formatShortDate(d: Date): string {
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "2-digit",
  });
}

export function VaultOverview({
  documents,
  profiles,
  activeProfileId,
  onSelectProfile,
  onSelectDoc,
  onOpenVehicleWallet,
  onOpenSettings,
}: VaultOverviewProps) {
  const [showAllAttention, setShowAllAttention] = useState(false);

  const profileMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of profiles) m.set(p.id, p.name);
    return m;
  }, [profiles]);

  const filteredDocs = useMemo(() => {
    if (activeProfileId === "all") return documents;
    return documents.filter((d) => d.profileId === activeProfileId);
  }, [documents, activeProfileId]);

  const stats = useMemo(() => {
    const now = Date.now();
    const expired: AttentionItem[] = [];
    const expiringSoon: AttentionItem[] = [];
    let validCount = 0;

    for (const doc of filteredDocs) {
      const exp = parseExpiryDate(doc.expiryDate);
      if (!exp) {
        validCount++;
        continue;
      }
      const daysLeft = Math.ceil((exp.getTime() - now) / (1000 * 60 * 60 * 24));
      const ownerName = profileMap.get(doc.profileId) || "Self";
      if (daysLeft < 0) {
        expired.push({
          doc,
          daysLeft,
          isExpired: true,
          label: `Expired ${formatShortDate(exp)}`,
          ownerName,
        });
      } else if (daysLeft <= 30) {
        expiringSoon.push({
          doc,
          daysLeft,
          isExpired: false,
          label: daysLeft === 0 ? "Expires today" : `Expires in ${daysLeft}d`,
          ownerName,
        });
      } else {
        validCount++;
      }
    }

    expired.sort((a, b) => a.daysLeft - b.daysLeft);
    expiringSoon.sort((a, b) => a.daysLeft - b.daysLeft);

    const total = filteredDocs.length;
    const activePct = total > 0 ? Math.round((validCount / total) * 100) : 100;

    // Vehicle readiness across RCs in filteredDocs
    const rcs = filteredDocs.filter((d) => d.type === "rc");
    let vehiclesReady = 0;
    let missingInsCount = 0;
    let missingPucCount = 0;
    let expiredVehCount = 0;

    for (const rc of rcs) {
      const rcExp = parseExpiryDate(rc.expiryDate);
      const rcOk = !rcExp || rcExp.getTime() >= now;

      const ins = findLinkedInsuranceForRc(rc, documents);
      const insExp = ins ? parseExpiryDate(ins.expiryDate) : null;
      const insOk = Boolean(ins) && (!insExp || insExp.getTime() >= now);

      const puc = findLinkedPucForRc(rc, documents);
      const pucExp = puc ? parseExpiryDate(puc.expiryDate) : null;
      const pucOk = Boolean(puc) && (!pucExp || pucExp.getTime() >= now);

      if (!ins) missingInsCount++;
      if (!puc) missingPucCount++;
      if ((ins && !insOk) || (puc && !pucOk) || !rcOk) expiredVehCount++;
      if (rcOk && insOk && pucOk) vehiclesReady++;
    }

    let vehicleSub = "No vehicles added";
    let vehicleTone: "ok" | "warn" | "bad" = "ok";
    if (rcs.length > 0) {
      if (vehiclesReady === rcs.length) {
        vehicleSub = "All RC, Ins & PUC valid";
        vehicleTone = "ok";
      } else if (expiredVehCount > 0) {
        vehicleSub = `${expiredVehCount} expired`;
        vehicleTone = "bad";
      } else {
        const parts: string[] = [];
        if (missingInsCount > 0) parts.push(`${missingInsCount} Ins missing`);
        if (missingPucCount > 0) parts.push(`${missingPucCount} PUC missing`);
        vehicleSub = parts.join(" · ") || "Check compliance";
        vehicleTone = "warn";
      }
    }

    return {
      total,
      validCount,
      activePct,
      expired,
      expiringSoon,
      attention: [...expired, ...expiringSoon],
      vehicleTotal: rcs.length,
      vehiclesReady,
      vehicleSub,
      vehicleTone,
    };
  }, [filteredDocs, documents, profileMap]);

  const autoSyncOn =
    typeof window !== "undefined" &&
    localStorage.getItem("docvault-drive-autosync") === "true";

  // Conic ring gradient angles
  const total = Math.max(1, stats.total);
  const validDeg = Math.round((stats.validCount / total) * 360);
  const soonDeg = Math.round((stats.expiringSoon.length / total) * 360);
  const ringBg =
    stats.total === 0
      ? "conic-gradient(#10B981 0deg 360deg)"
      : `conic-gradient(#10B981 0deg ${validDeg}deg, #F59E0B ${validDeg}deg ${validDeg + soonDeg}deg, #EF4444 ${validDeg + soonDeg}deg 360deg)`;

  const visibleAttention = showAllAttention
    ? stats.attention
    : stats.attention.slice(0, 4);

  return (
    <div className="space-y-3.5 pb-6">
      {/* Family Filter Pills */}
      {profiles.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectProfile("all")}
            className="tap-press px-3 py-1.5 rounded-full text-xs font-semibold transition"
            style={
              activeProfileId === "all"
                ? {
                    backgroundColor: "var(--text-primary)",
                    color: "var(--bg-canvas)",
                  }
                : {
                    backgroundColor: "var(--bg-card)",
                    color: "var(--text-secondary)",
                    border: "1px solid var(--border-subtle)",
                  }
            }
          >
            All Family
          </button>
          {profiles.map((p) => {
            const on = activeProfileId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectProfile(p.id)}
                className="tap-press px-3 py-1.5 rounded-full text-xs font-semibold transition"
                style={
                  on
                    ? {
                        backgroundColor: "var(--text-primary)",
                        color: "var(--bg-canvas)",
                      }
                    : {
                        backgroundColor: "var(--bg-card)",
                        color: "var(--text-secondary)",
                        border: "1px solid var(--border-subtle)",
                      }
                }
              >
                {p.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Hero Health Ring Card */}
      <div
        className="rounded-2xl p-4 flex items-center gap-3.5"
        style={{
          backgroundColor: "var(--bg-card)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div
          className="w-14 h-14 rounded-full flex items-center justify-center shrink-0"
          style={{ background: ringBg }}
        >
          <div
            className="w-11 h-11 rounded-full flex items-center justify-center text-xs font-extrabold"
            style={{
              backgroundColor: "var(--bg-card)",
              color: "var(--text-primary)",
            }}
          >
            {stats.activePct}%
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-sm font-extrabold">
            {stats.total === 0
              ? "Your Vault Is Ready"
              : `${stats.validCount} of ${stats.total} Docs Active`}
          </div>
          <div
            className="text-xs mt-0.5 leading-snug"
            style={{ color: "var(--text-secondary)" }}
          >
            {stats.total === 0
              ? "Tap + below to scan your first ID, RC, Insurance, or PUC."
              : stats.attention.length === 0
              ? "All documents and vehicles are up to date."
              : `${stats.expired.length} expired & ${stats.expiringSoon.length} expiring within 30 days.`}
          </div>
        </div>
      </div>

      {/* 2-Column Mini Summary Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onOpenVehicleWallet}
          className="tap-press rounded-2xl p-3.5 text-left transition"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div
            className="text-[10px] font-bold uppercase tracking-wider"
            style={{ color: "var(--text-secondary)" }}
          >
            Vehicles
          </div>
          <div className="text-base font-extrabold mt-0.5">
            {stats.vehicleTotal > 0
              ? `${stats.vehiclesReady} / ${stats.vehicleTotal} Ready`
              : "0 Added"}
          </div>
          <div
            className="text-[11px] font-semibold mt-0.5 truncate"
            style={{
              color:
                stats.vehicleTone === "bad"
                  ? "#F87171"
                  : stats.vehicleTone === "warn"
                  ? "#FBBF24"
                  : "#10B981",
            }}
          >
            {stats.vehicleSub}
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="tap-press rounded-2xl p-3.5 text-left transition"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div
            className="text-[10px] font-bold uppercase tracking-wider"
            style={{ color: "var(--text-secondary)" }}
          >
            Drive Backup
          </div>
          <div className="text-base font-extrabold mt-0.5">
            {autoSyncOn ? "Auto-Sync On" : "Manual"}
          </div>
          <div
            className="text-[11px] font-semibold mt-0.5 truncate"
            style={{ color: autoSyncOn ? "#10B981" : "var(--text-secondary)" }}
          >
            {autoSyncOn ? "AES-256 Protected" : "Manage in Settings →"}
          </div>
        </button>
      </div>

      {/* Needs Attention List */}
      <div
        className="rounded-2xl p-3.5 space-y-2.5"
        style={{
          backgroundColor: "var(--bg-card)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div className="flex items-center justify-between">
          <span
            className="text-[11px] font-bold uppercase tracking-wider"
            style={{ color: "var(--text-secondary)" }}
          >
            Needs Attention
          </span>
          {stats.attention.length > 4 && (
            <button
              type="button"
              onClick={() => setShowAllAttention((s) => !s)}
              className="text-[11px] font-bold text-blue-500"
            >
              {showAllAttention ? "Show less" : `See all ${stats.attention.length} →`}
            </button>
          )}
        </div>

        {stats.attention.length === 0 ? (
          <div
            className="rounded-xl px-3 py-3 text-xs font-medium text-center"
            style={{
              backgroundColor: "rgba(16, 185, 129, 0.08)",
              color: "#10B981",
              border: "1px solid rgba(16, 185, 129, 0.22)",
            }}
          >
            No expired or expiring documents right now.
          </div>
        ) : (
          <div className="space-y-1.5">
            {visibleAttention.map((item) => (
              <button
                key={item.doc.id}
                type="button"
                onClick={() => onSelectDoc(item.doc)}
                className="tap-press w-full rounded-xl px-3 py-2.5 flex items-center justify-between gap-2.5 text-left transition"
                style={{
                  backgroundColor: "var(--bg-sheet)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">
                    {item.doc.title}
                  </div>
                  <div
                    className="text-[11px] font-medium truncate mt-0.5"
                    style={{
                      color: item.isExpired ? "#F87171" : "#FBBF24",
                    }}
                  >
                    {item.label} • {item.ownerName}
                  </div>
                </div>
                <span
                  className="px-2.5 py-1 rounded-full text-[10.5px] font-bold shrink-0"
                  style={{
                    backgroundColor: item.isExpired
                      ? "rgba(239, 68, 68, 0.14)"
                      : "rgba(245, 158, 11, 0.14)",
                    color: item.isExpired ? "#F87171" : "#FBBF24",
                  }}
                >
                  {item.isExpired ? "Renew" : "View"}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

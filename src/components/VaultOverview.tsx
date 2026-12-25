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
}

interface AttentionItem {
  doc: VaultDocument;
  daysLeft: number;
  isExpired: boolean;
  label: string;
  ownerName: string;
}

type AttentionGroupKey = "vehicle" | "cards" | "identity";

function formatShortDate(d: Date): string {
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "2-digit",
  });
}

function isPuc(doc: VaultDocument): boolean {
  return (
    doc.type === "other" &&
    doc.category === "vehicle" &&
    (doc.badge?.toUpperCase() === "PUC" || /\bPUC\b/i.test(doc.title))
  );
}

function getAttentionGroup(doc: VaultDocument): AttentionGroupKey {
  if (
    doc.type === "rc" ||
    doc.type === "dl" ||
    doc.type === "insurance" ||
    doc.category === "vehicle"
  ) {
    return "vehicle";
  }
  if (doc.type === "card" || doc.type === "bank") {
    return "cards";
  }
  return "identity";
}

function DocItemIcon({ doc }: { doc: VaultDocument }) {
  if (isPuc(doc)) {
    return (
      <div
        className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
        style={{
          backgroundColor: "rgba(20, 184, 166, 0.14)",
          color: "#2DD4BF",
          border: "1px solid rgba(20, 184, 166, 0.24)",
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6.5 18h11a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.4 8.5 4.5 4.5 0 0 0 6.5 18Z" />
        </svg>
      </div>
    );
  }
  if (doc.type === "insurance") {
    return (
      <div
        className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
        style={{
          backgroundColor: "rgba(59, 130, 246, 0.14)",
          color: "#60A5FA",
          border: "1px solid rgba(59, 130, 246, 0.24)",
        }}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" />
        </svg>
      </div>
    );
  }
  if (doc.type === "dl" || doc.type === "rc") {
    return (
      <div
        className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
        style={{
          backgroundColor: "rgba(16, 185, 129, 0.14)",
          color: "#34D399",
          border: "1px solid rgba(16, 185, 129, 0.24)",
        }}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <circle cx="9" cy="12" r="2" />
          <path d="M14 10h4M14 14h3" />
        </svg>
      </div>
    );
  }
  if (doc.type === "card" || doc.type === "bank") {
    return (
      <div
        className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
        style={{
          backgroundColor: "rgba(139, 92, 246, 0.14)",
          color: "#A78BFA",
          border: "1px solid rgba(139, 92, 246, 0.24)",
        }}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
        </svg>
      </div>
    );
  }
  return (
    <div
      className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
      style={{
        backgroundColor: "rgba(99, 102, 241, 0.14)",
        color: "#818CF8",
        border: "1px solid rgba(99, 102, 241, 0.24)",
      }}
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </svg>
    </div>
  );
}

export function VaultOverview({
  documents,
  profiles,
  activeProfileId,
  onSelectProfile,
  onSelectDoc,
  onOpenVehicleWallet,
}: VaultOverviewProps) {
  const [onlyExpiringFilter, setOnlyExpiringFilter] = useState(false);

  // Always order Self first in the family pills
  const orderedProfiles = useMemo(() => {
    return [...profiles].sort((a, b) => {
      const aSelf = a.relation === "Self" || a.id === "self" ? 0 : 1;
      const bSelf = b.relation === "Self" || b.id === "self" ? 0 : 1;
      return aSelf - bSelf;
    });
  }, [profiles]);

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
    let missingCount = 0;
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

      if (!ins || !puc) missingCount++;
      if ((ins && !insOk) || (puc && !pucOk) || !rcOk) expiredVehCount++;
      if (rcOk && insOk && pucOk) vehiclesReady++;
    }

    let vehicleSub = "No vehicles added";
    let vehicleTone: "ok" | "warn" | "bad" = "ok";
    if (rcs.length > 0) {
      if (vehiclesReady === rcs.length) {
        vehicleSub = "All RC, Ins & PUC valid";
        vehicleTone = "ok";
      } else {
        const parts: string[] = [];
        if (expiredVehCount > 0) parts.push(`${expiredVehCount} exp`);
        if (missingCount > 0) parts.push(`${missingCount} missing`);
        vehicleSub = parts.join(" • ") || "Check compliance";
        vehicleTone = expiredVehCount > 0 ? "bad" : "warn";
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

  const activeItems = onlyExpiringFilter ? stats.expiringSoon : stats.attention;

  const groupedAttention = useMemo(() => {
    const groups: Record<AttentionGroupKey, AttentionItem[]> = {
      vehicle: [],
      cards: [],
      identity: [],
    };
    for (const item of activeItems) {
      groups[getAttentionGroup(item.doc)].push(item);
    }
    return [
      { key: "vehicle" as const, title: "Vehicle (DL, Insurance, PUC)", items: groups.vehicle },
      { key: "cards" as const, title: "Cards", items: groups.cards },
      { key: "identity" as const, title: "Identity", items: groups.identity },
    ].filter((g) => g.items.length > 0);
  }, [activeItems]);

  const circumference = 138.23; // 2 * Math.PI * 22
  const dashOffset =
    circumference - (Math.max(0, Math.min(100, stats.activePct)) / 100) * circumference;

  return (
    <div className="space-y-3.5 pb-6">
      {/* Self-First Family Filter Pills */}
      {orderedProfiles.length > 1 && (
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
          {orderedProfiles.map((p) => {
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

      {/* Animated Cohesive Bento Hero */}
      <div className="grid grid-cols-[1.15fr_1fr] gap-2.5">
        <div
          className="bento-anim-1 relative rounded-[22px] p-4 flex flex-col justify-between gap-3 overflow-hidden"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid rgba(16, 185, 129, 0.25)",
          }}
        >
          <div
            className="bento-aura-breath absolute -top-6 -left-6 w-28 h-28 rounded-full pointer-events-none"
            style={{
              background:
                "radial-gradient(circle, rgba(16, 185, 129, 0.26), transparent 70%)",
            }}
          />
          <div className="relative z-10 w-[52px] h-[52px] flex items-center justify-center">
            <svg className="w-[52px] h-[52px] -rotate-90" viewBox="0 0 52 52">
              <circle
                cx="26"
                cy="26"
                r="22"
                fill="none"
                stroke={
                  stats.expired.length > 0
                    ? "rgba(239, 68, 68, 0.28)"
                    : "rgba(255, 255, 255, 0.12)"
                }
                strokeWidth="5"
              />
              <circle
                className="bento-ring-draw"
                cx="26"
                cy="26"
                r="22"
                fill="none"
                stroke="#10B981"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <span className="absolute text-xs font-extrabold">{stats.activePct}%</span>
          </div>

          <div className="relative z-10">
            <div className="text-[14.5px] font-extrabold leading-tight">
              {stats.total === 0
                ? "Vault Ready"
                : `${stats.validCount} / ${stats.total} Active`}
            </div>
            <div
              className="text-[11px] font-semibold mt-0.5"
              style={{
                color: stats.expired.length > 0 ? "#F87171" : "#10B981",
              }}
            >
              {stats.total === 0
                ? "Tap + to scan"
                : stats.expired.length > 0
                ? `${stats.expired.length} expired docs`
                : "All docs valid"}
            </div>
          </div>
        </div>

        <div className="bento-anim-2 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onOpenVehicleWallet}
            className="tap-press flex-1 rounded-[18px] px-3.5 py-2.5 text-left flex flex-col justify-center"
            style={{
              backgroundColor: "var(--bg-card)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div
              className="text-[9.5px] font-bold uppercase tracking-wider"
              style={{ color: "var(--text-secondary)" }}
            >
              Vehicles
            </div>
            <div className="text-[14.5px] font-extrabold mt-0.5">
              {stats.vehicleTotal > 0
                ? `${stats.vehiclesReady} / ${stats.vehicleTotal} Ready`
                : "0 Added"}
            </div>
            <div
              className="text-[10.5px] font-semibold truncate mt-0.5"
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
            onClick={() => setOnlyExpiringFilter((v) => !v)}
            className="tap-press flex-1 rounded-[18px] px-3.5 py-2.5 text-left flex flex-col justify-center"
            style={{
              backgroundColor: "var(--bg-card)",
              border: onlyExpiringFilter
                ? "1px solid rgba(251, 191, 36, 0.45)"
                : "1px solid var(--border-subtle)",
            }}
          >
            <div
              className="text-[9.5px] font-bold uppercase tracking-wider"
              style={{ color: "var(--text-secondary)" }}
            >
              Expiring ≤ 30d
            </div>
            <div
              className="text-[14.5px] font-extrabold mt-0.5"
              style={{
                color: stats.expiringSoon.length > 0 ? "#FBBF24" : "#10B981",
              }}
            >
              {stats.expiringSoon.length === 0
                ? "All Clear"
                : `${stats.expiringSoon.length} ${
                    stats.expiringSoon.length === 1 ? "Doc" : "Docs"
                  }`}
            </div>
            <div
              className="text-[10.5px] font-medium truncate mt-0.5"
              style={{ color: "var(--text-secondary)" }}
            >
              {stats.expiringSoon[0]
                ? `Next: ${stats.expiringSoon[0].doc.title} (${stats.expiringSoon[0].daysLeft}d)`
                : "Nothing due soon"}
            </div>
          </button>
        </div>
      </div>

      {/* Categorized Needs Attention */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <span
            className="text-[10.5px] font-extrabold uppercase tracking-wider"
            style={{ color: "var(--text-secondary)" }}
          >
            {onlyExpiringFilter ? "Expiring Within 30 Days" : "Needs Attention"}
          </span>
          <span className="text-[11px] font-bold text-blue-500">
            {onlyExpiringFilter ? (
              <button type="button" onClick={() => setOnlyExpiringFilter(false)}>
                Show all ({stats.attention.length})
              </button>
            ) : (
              `${stats.attention.length} total`
            )}
          </span>
        </div>

        {groupedAttention.length === 0 ? (
          <div
            className="bento-anim-3 rounded-[20px] px-4 py-4 text-xs font-semibold text-center"
            style={{
              backgroundColor: "rgba(16, 185, 129, 0.08)",
              color: "#10B981",
              border: "1px solid rgba(16, 185, 129, 0.22)",
            }}
          >
            {onlyExpiringFilter
              ? "No documents expiring within the next 30 days."
              : "All documents are active and up to date."}
          </div>
        ) : (
          groupedAttention.map((group, idx) => (
            <div
              key={group.key}
              className={`rounded-[20px] px-3.5 py-3 space-y-1 ${
                idx === 0 ? "bento-anim-3" : "bento-anim-4"
              }`}
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div
                className="flex items-center justify-between pb-1.5 mb-1"
                style={{ borderBottom: "1px solid var(--border-subtle)" }}
              >
                <div className="flex items-center gap-2 text-[11.5px] font-extrabold">
                  <span
                    className="bento-pulse-beacon w-2 h-2 rounded-full"
                    style={{
                      backgroundColor: group.items.some((i) => i.isExpired)
                        ? "#F87171"
                        : "#FBBF24",
                    }}
                  />
                  <span>{group.title}</span>
                </div>
                <span
                  className="px-2 py-0.5 rounded-full text-[10px] font-extrabold"
                  style={{
                    backgroundColor: group.items.some((i) => i.isExpired)
                      ? "rgba(239, 68, 68, 0.16)"
                      : "rgba(245, 158, 11, 0.16)",
                    color: group.items.some((i) => i.isExpired)
                      ? "#F87171"
                      : "#FBBF24",
                  }}
                >
                  {group.items.length}
                </span>
              </div>

              {group.items.map((item, rIdx) => (
                <button
                  key={item.doc.id}
                  type="button"
                  onClick={() => onSelectDoc(item.doc)}
                  className="tap-press w-full py-2 px-0.5 flex items-center justify-between gap-2.5 text-left transition"
                  style={
                    rIdx > 0
                      ? { borderTop: "1px solid var(--border-subtle)" }
                      : undefined
                  }
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <DocItemIcon doc={item.doc} />
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">
                        {item.doc.title}
                      </div>
                      <div
                        className="text-[10.5px] font-medium truncate mt-0.5"
                        style={{
                          color: item.isExpired ? "#F87171" : "#FBBF24",
                        }}
                      >
                        {item.label} • {item.ownerName}
                      </div>
                    </div>
                  </div>
                  <span
                    className="text-sm font-bold shrink-0"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    ›
                  </span>
                </button>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

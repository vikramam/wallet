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
  dateFormatted: string;
  ownerName: string;
  isSelfOwner: boolean;
}

type AttentionGroupKey = "vehicle" | "cards" | "identity";

function formatShortDate(d: Date, isCard: boolean): string {
  if (isCard) {
    return d.toLocaleDateString("en-GB", {
      month: "short",
      year: "numeric",
    });
  }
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
        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
        style={{ backgroundColor: "rgba(255, 255, 255, 0.05)", color: "#2DD4BF" }}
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
        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
        style={{ backgroundColor: "rgba(255, 255, 255, 0.05)", color: "#60A5FA" }}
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
        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
        style={{ backgroundColor: "rgba(255, 255, 255, 0.05)", color: "#34D399" }}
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
        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
        style={{ backgroundColor: "rgba(255, 255, 255, 0.05)", color: "#A78BFA" }}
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
      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
      style={{ backgroundColor: "rgba(255, 255, 255, 0.05)", color: "#818CF8" }}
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

  const orderedProfiles = useMemo(() => {
    return [...profiles].sort((a, b) => {
      const aSelf = a.relation === "Self" || a.id === "self" ? 0 : 1;
      const bSelf = b.relation === "Self" || b.id === "self" ? 0 : 1;
      return aSelf - bSelf;
    });
  }, [profiles]);

  const selfProfile = useMemo(
    () =>
      orderedProfiles.find((p) => p.relation === "Self" || p.id === "self") ||
      orderedProfiles[0],
    [orderedProfiles]
  );

  const profileMap = useMemo(() => {
    const m = new Map<string, FamilyProfile>();
    for (const p of profiles) m.set(p.id, p);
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
      const prof = profileMap.get(doc.profileId);
      const ownerName = prof?.name || "Self";
      const isSelfOwner =
        !prof || prof.id === selfProfile?.id || prof.relation === "Self";
      const dateFormatted = formatShortDate(exp, doc.type === "card");

      if (daysLeft < 0) {
        expired.push({
          doc,
          daysLeft,
          isExpired: true,
          dateFormatted,
          ownerName,
          isSelfOwner,
        });
      } else if (daysLeft <= 30) {
        expiringSoon.push({
          doc,
          daysLeft,
          isExpired: false,
          dateFormatted,
          ownerName,
          isSelfOwner,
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

    let vehicleSub = "None added";
    let vehicleTone: "ok" | "warn" | "bad" = "ok";
    if (rcs.length > 0) {
      if (vehiclesReady === rcs.length) {
        vehicleSub = "All valid";
        vehicleTone = "ok";
      } else {
        const parts: string[] = [];
        if (expiredVehCount > 0) parts.push(`${expiredVehCount} exp`);
        if (missingCount > 0) parts.push(`${missingCount} miss`);
        vehicleSub = parts.join(" • ") || "Check";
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
  }, [filteredDocs, documents, profileMap, selfProfile]);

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
      {
        key: "vehicle" as const,
        title: "Vehicle",
        accent: "#34D399",
        items: groups.vehicle,
      },
      {
        key: "cards" as const,
        title: "Cards",
        accent: "#A78BFA",
        items: groups.cards,
      },
      {
        key: "identity" as const,
        title: "Identity",
        accent: "#60A5FA",
        items: groups.identity,
      },
    ].filter((g) => g.items.length > 0);
  }, [activeItems]);

  const circumference = 169.65; // 2 * Math.PI * 27
  const dashOffset =
    circumference - (Math.max(0, Math.min(100, stats.activePct)) / 100) * circumference;

  const selfDisplayName = selfProfile?.name || "There";

  return (
    <div className="space-y-4 pb-6">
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

      {/* Open Metro Hero */}
      <div
        className="bento-anim-1 flex items-center gap-4 pb-3.5"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <div className="relative w-16 h-16 flex items-center justify-center shrink-0">
          <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64">
            <circle
              cx="32"
              cy="32"
              r="27"
              fill="none"
              stroke={
                stats.expired.length > 0
                  ? "rgba(239, 68, 68, 0.28)"
                  : "rgba(255, 255, 255, 0.12)"
              }
              strokeWidth="5"
            />
            <circle
              className="metro-ring-draw"
              cx="32"
              cy="32"
              r="27"
              fill="none"
              stroke="#10B981"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <span className="absolute text-sm font-extrabold">{stats.activePct}%</span>
        </div>

        <div className="min-w-0">
          <div
            className="text-[24px] font-light tracking-[-0.03em] leading-[1.1]"
            style={{ color: "var(--text-secondary)" }}
          >
            {stats.total === 0 ? (
              <strong style={{ color: "var(--text-primary)" }}>Vault Ready</strong>
            ) : (
              <>
                <strong style={{ color: "var(--text-primary)" }}>
                  {stats.validCount}
                </strong>{" "}
                of {stats.total} active
              </>
            )}
          </div>
          <div
            className="text-xs mt-1"
            style={{ color: "var(--text-secondary)" }}
          >
            Encrypted vault health across family
          </div>
        </div>
      </div>

      {/* 3-Column Metro Hairline Stats */}
      <div
        className="bento-anim-2 grid grid-cols-3 pb-3.5"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <button
          type="button"
          onClick={onOpenVehicleWallet}
          className="tap-press text-left pr-2"
        >
          <div className="text-[21px] font-extrabold tracking-tight leading-none">
            {stats.vehicleTotal > 0
              ? `${stats.vehiclesReady}/${stats.vehicleTotal}`
              : "0"}
          </div>
          <div
            className="text-[10px] font-bold uppercase tracking-wider mt-1"
            style={{ color: "var(--text-secondary)" }}
          >
            Vehicles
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
          className="tap-press text-left px-3"
          style={{ borderLeft: "1px solid var(--border-subtle)" }}
        >
          <div
            className="text-[21px] font-extrabold tracking-tight leading-none"
            style={{
              color: stats.expiringSoon.length > 0 ? "#FBBF24" : "#10B981",
            }}
          >
            {stats.expiringSoon.length}
          </div>
          <div
            className="text-[10px] font-bold uppercase tracking-wider mt-1"
            style={{ color: "var(--text-secondary)" }}
          >
            Due ≤ 30d
          </div>
          <div
            className="text-[10.5px] font-semibold truncate mt-0.5"
            style={{
              color:
                stats.expiringSoon.length > 0
                  ? "#FDE68A"
                  : "var(--text-secondary)",
            }}
          >
            {stats.expiringSoon[0]
              ? `${stats.expiringSoon[0].daysLeft}d next`
              : "All clear"}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setOnlyExpiringFilter(false)}
          className="tap-press text-left pl-3"
          style={{ borderLeft: "1px solid var(--border-subtle)" }}
        >
          <div
            className="text-[21px] font-extrabold tracking-tight leading-none"
            style={{
              color: stats.expired.length > 0 ? "#F87171" : "#10B981",
            }}
          >
            {stats.expired.length}
          </div>
          <div
            className="text-[10px] font-bold uppercase tracking-wider mt-1"
            style={{ color: "var(--text-secondary)" }}
          >
            Expired
          </div>
          <div
            className="text-[10.5px] font-semibold truncate mt-0.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {stats.expired.length > 0 ? "Tap below" : "None"}
          </div>
        </button>
      </div>

      {/* Conversational Metro Greeting */}
      <div className="bento-anim-3 flex items-baseline justify-between gap-2">
        <div
          className="text-[18px] font-light tracking-[-0.02em] leading-snug"
          style={{ color: "var(--text-secondary)" }}
        >
          <strong style={{ color: "var(--text-primary)", fontWeight: 800 }}>
            {selfDisplayName}
          </strong>
          , here is your Vault summary
        </div>
        {onlyExpiringFilter && (
          <button
            type="button"
            onClick={() => setOnlyExpiringFilter(false)}
            className="text-[11px] font-bold text-blue-500 shrink-0"
          >
            Show all
          </button>
        )}
      </div>

      {/* Open-Canvas Categorized Metro Alert Feed */}
      {groupedAttention.length === 0 ? (
        <div
          className="bento-anim-4 pl-3 py-1 text-xs font-semibold"
          style={{
            borderLeft: "2.5px solid #10B981",
            color: "#10B981",
          }}
        >
          {onlyExpiringFilter
            ? "No documents are expiring within the next 30 days."
            : "All your documents and vehicles are active and up to date."}
        </div>
      ) : (
        <div className="space-y-4">
          {groupedAttention.map((group) => (
            <div key={group.key} className="space-y-2.5">
              <div
                className="text-[10.5px] font-extrabold uppercase tracking-[0.11em]"
                style={{ color: group.accent }}
              >
                {group.title} • {group.items.length}
              </div>

              <div className="space-y-2.5">
                {group.items.map((item, idx) => {
                  const ownerPrefix = item.isSelfOwner
                    ? "Your"
                    : `${item.ownerName}'s`;
                  return (
                    <button
                      key={item.doc.id}
                      type="button"
                      onClick={() => onSelectDoc(item.doc)}
                      className={`tap-press w-full pl-3 flex items-center justify-between gap-3 text-left ${
                        item.isExpired ? "metro-row-red" : "metro-row-amber"
                      }`}
                      style={{
                        borderLeftWidth: "2.5px",
                        borderLeftStyle: "solid",
                        animationDelay: `${0.18 + idx * 0.06}s, 0s`,
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <DocItemIcon doc={item.doc} />
                        <div className="min-w-0">
                          <div
                            className="text-[13px] leading-snug truncate"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            {ownerPrefix}{" "}
                            <strong
                              className="font-bold"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {item.doc.title}
                            </strong>{" "}
                            {item.isExpired ? "" : "is expiring"}
                          </div>
                          <div
                            className="text-[11px] font-bold mt-0.5"
                            style={{
                              color: item.isExpired ? "#FCA5A5" : "#FDE68A",
                            }}
                          >
                            {item.isExpired
                              ? `Expired on ${item.dateFormatted}`
                              : item.daysLeft === 0
                              ? `Expires today (${item.dateFormatted})`
                              : `In ${item.daysLeft} ${
                                  item.daysLeft === 1 ? "day" : "days"
                                } • ${item.dateFormatted}`}
                          </div>
                        </div>
                      </div>
                      <span
                        className="text-base font-semibold shrink-0"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        ›
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

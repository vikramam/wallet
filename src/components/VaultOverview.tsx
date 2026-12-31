"use client";

import { useMemo, useState } from "react";
import type { FamilyProfile, VaultDocument } from "@/types/vault";
import { parseExpiryDate } from "@/lib/expiry-date";
import {
  findLinkedInsuranceForRc,
  findLinkedPucForRc,
  findLinkedRcForPuc,
  getDocVehicleNumber,
  normalizeVehicleReg,
} from "@/lib/vault-db";

interface VaultOverviewProps {
  documents: VaultDocument[];
  profiles: FamilyProfile[];
  activeProfileId: string;
  onSelectProfile: (id: string) => void;
  onSelectDoc: (doc: VaultDocument) => void;
  onOpenVehicleWallet: () => void;
  onOpenScanner?: () => void;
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

function getVehicleLabel(rc: VaultDocument): string {
  const cleanedTitle = (rc.title || "").replace(/\s+RC$/i, "").trim();
  if (cleanedTitle && !/^vehicle$/i.test(cleanedTitle)) {
    return cleanedTitle;
  }
  const model = rc.fields
    .find((f) => /model/i.test(f.key) || /model/i.test(f.label))
    ?.value?.trim();
  if (model) return model;
  return rc.primaryNumber?.trim() || "";
}

function getAttentionDisplayTitle(
  doc: VaultDocument,
  allDocs: VaultDocument[]
): string {
  if (isPuc(doc)) {
    const rc = findLinkedRcForPuc(doc, allDocs);
    const label = rc ? getVehicleLabel(rc) : getDocVehicleNumber(doc);
    if (label && !doc.title.toLowerCase().includes(label.toLowerCase())) {
      return `${label} PUC`;
    }
    return doc.title;
  }
  if (doc.type === "insurance") {
    const rcs = allDocs.filter((d) => d.type === "rc");
    const insNorm = normalizeVehicleReg(getDocVehicleNumber(doc));
    const rc =
      rcs.find((r) => doc.linkedDocId === r.id || r.linkedDocId === doc.id) ||
      (insNorm
        ? rcs.find((r) => normalizeVehicleReg(r.primaryNumber) === insNorm)
        : undefined);
    const label = rc ? getVehicleLabel(rc) : getDocVehicleNumber(doc);
    if (label && !doc.title.toLowerCase().includes(label.toLowerCase())) {
      return `${label} Insurance`;
    }
    return doc.title;
  }
  return doc.title;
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
  const boxStyle = {
    backgroundColor: "var(--bg-card)",
    border: "1px solid var(--border-subtle)",
  };
  if (isPuc(doc)) {
    return (
      <div
        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-teal-500"
        style={boxStyle}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6.5 18h11a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.4 8.5 4.5 4.5 0 0 0 6.5 18Z" />
        </svg>
      </div>
    );
  }
  if (doc.type === "insurance") {
    return (
      <div
        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-blue-500"
        style={boxStyle}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" />
        </svg>
      </div>
    );
  }
  if (doc.type === "dl" || doc.type === "rc") {
    return (
      <div
        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-emerald-500"
        style={boxStyle}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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
        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-violet-500"
        style={boxStyle}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
        </svg>
      </div>
    );
  }
  return (
    <div
      className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-indigo-500"
      style={boxStyle}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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
  onOpenScanner,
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
    const overviewEligible = documents.filter(
      (d) => d.category !== "certificate" && d.category !== "education"
    );
    if (activeProfileId === "all") return overviewEligible;
    return overviewEligible.filter((d) => d.profileId === activeProfileId);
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
        accent: "#059669",
        items: groups.vehicle,
      },
      {
        key: "cards" as const,
        title: "Cards",
        accent: "#7C3AED",
        items: groups.cards,
      },
      {
        key: "identity" as const,
        title: "Identity",
        accent: "#2563EB",
        items: groups.identity,
      },
    ].filter((g) => g.items.length > 0);
  }, [activeItems]);

  const circumference = 169.65; // 2 * Math.PI * 27
  const dashOffset =
    circumference - (Math.max(0, Math.min(100, stats.activePct)) / 100) * circumference;

  const selfDisplayName = selfProfile?.name || "There";

  return (
    <div className="space-y-4 pb-12">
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
        className="bento-anim-1 flex items-center gap-4 pb-4"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <div className="relative w-[68px] h-[68px] flex items-center justify-center shrink-0">
          <svg className="w-[68px] h-[68px] -rotate-90" viewBox="0 0 64 64">
            <circle
              cx="32"
              cy="32"
              r="27"
              fill="none"
              stroke={
                stats.expired.length > 0
                  ? "rgba(239, 68, 68, 0.25)"
                  : "var(--border-subtle)"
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
          <span className="absolute text-[15px] font-extrabold">{stats.activePct}%</span>
        </div>

        <div className="min-w-0">
          <div
            className="text-[26px] font-light tracking-[-0.03em] leading-[1.1]"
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
            className="text-[13px] mt-1"
            style={{ color: "var(--text-secondary)" }}
          >
            Encrypted vault health across family
          </div>
        </div>
      </div>

      {/* 3-Column Metro Hairline Stats */}
      <div
        className="bento-anim-2 grid grid-cols-3 pb-4"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <button
          type="button"
          onClick={onOpenVehicleWallet}
          className="tap-press text-left pr-2"
        >
          <div className="text-[24px] font-extrabold tracking-tight leading-none">
            {stats.vehicleTotal > 0
              ? `${stats.vehiclesReady}/${stats.vehicleTotal}`
              : "0"}
          </div>
          <div
            className="text-[11px] font-bold uppercase tracking-wider mt-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            Vehicles
          </div>
          <div
            className="text-xs font-semibold truncate mt-0.5"
            style={{
              color:
                stats.vehicleTone === "bad"
                  ? "#EF4444"
                  : stats.vehicleTone === "warn"
                  ? "#D97706"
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
            className="text-[24px] font-extrabold tracking-tight leading-none"
            style={{
              color: stats.expiringSoon.length > 0 ? "#D97706" : "#10B981",
            }}
          >
            {stats.expiringSoon.length}
          </div>
          <div
            className="text-[11px] font-bold uppercase tracking-wider mt-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            Due in 30 days
          </div>
          <div
            className="text-xs font-semibold truncate mt-0.5"
            style={{
              color:
                stats.expiringSoon.length > 0
                  ? "#D97706"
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
            className="text-[24px] font-extrabold tracking-tight leading-none"
            style={{
              color: stats.expired.length > 0 ? "#EF4444" : "#10B981",
            }}
          >
            {stats.expired.length}
          </div>
          <div
            className="text-[11px] font-bold uppercase tracking-wider mt-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            Expired
          </div>
          <div
            className="text-xs font-semibold truncate mt-0.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {stats.expired.length > 0 ? "Tap below" : "None"}
          </div>
        </button>
      </div>

      {/* Conversational Metro Greeting */}
      <div className="bento-anim-3 flex items-baseline justify-between gap-2">
        <div>
          <div
            className="text-[20px] font-light tracking-[-0.02em] leading-snug"
            style={{ color: "var(--text-secondary)" }}
          >
            <strong style={{ color: "var(--text-primary)", fontWeight: 800 }}>
              {selfDisplayName}
            </strong>
            {documents.length === 0
              ? ", let’s set up your Vault"
              : ", here is your Vault summary"}
          </div>
          {documents.length === 0 && (
            <p
              className="text-xs leading-relaxed mt-1"
              style={{ color: "var(--text-secondary)" }}
            >
              Scan any ID or vehicle PDF — everything is read locally on your phone with zero cloud uploads.
            </p>
          )}
        </div>
        {onlyExpiringFilter && (
          <button
            type="button"
            onClick={() => setOnlyExpiringFilter(false)}
            className="text-xs font-bold text-blue-500 shrink-0"
          >
            Show all
          </button>
        )}
      </div>

      {/* Open-Canvas Categorized Metro Alert Feed (or First-Time Quick Start) */}
      {documents.length === 0 ? (
        <div className="bento-anim-4 space-y-3">
          <div
            className="text-xs font-extrabold uppercase tracking-[0.1em]"
            style={{ color: "#10B981" }}
          >
            Quick Start
          </div>
          {[
            {
              accent: "#326AFD",
              title: "Scan your first Identity ID",
              sub: "Aadhaar, PAN, Passport, or Voter ID",
            },
            {
              accent: "#10B981",
              title: "Add Vehicle RC, Insurance & PUC",
              sub: "Auto-links policies & tracks expiry",
            },
            {
              accent: "#8B5CF6",
              title: "Save Cards & Bank Details",
              sub: "Mask numbers & copy in 1 tap",
            },
          ].map((item) => (
            <button
              key={item.title}
              type="button"
              onClick={() => onOpenScanner?.()}
              className="tap-press w-full pl-3 py-1 flex items-center justify-between gap-3 text-left"
              style={{ borderLeft: `2.5px solid ${item.accent}` }}
            >
              <div className="min-w-0">
                <div
                  className="text-sm font-bold truncate"
                  style={{ color: "var(--text-primary)" }}
                >
                  {item.title}
                </div>
                <div
                  className="text-xs truncate mt-0.5"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {item.sub}
                </div>
              </div>
              <span
                className="text-lg font-semibold shrink-0"
                style={{ color: "var(--text-secondary)" }}
              >
                ›
              </span>
            </button>
          ))}
        </div>
      ) : groupedAttention.length === 0 ? (
        <div
          className="bento-anim-4 pl-3 py-1 text-sm font-semibold"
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
                className="text-xs font-extrabold uppercase tracking-[0.1em]"
                style={{ color: group.accent }}
              >
                {group.title} • {group.items.length}
              </div>

              <div className="space-y-3">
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
                      <div className="flex items-center gap-3 min-w-0">
                        <DocItemIcon doc={item.doc} />
                        <div className="min-w-0">
                          <div
                            className="text-[14.5px] leading-snug truncate"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            {ownerPrefix}{" "}
                            <strong
                              className="font-bold"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {getAttentionDisplayTitle(item.doc, documents)}
                            </strong>{" "}
                            {item.isExpired ? "" : "is expiring"}
                          </div>
                          <div
                            className="text-xs font-bold mt-0.5"
                            style={{
                              color: item.isExpired ? "#EF4444" : "#D97706",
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
                        className="text-lg font-semibold shrink-0"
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

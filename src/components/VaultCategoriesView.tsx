"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Baby,
  Briefcase,
  ChevronDown,
  ChevronRight,
  FileText,
  GraduationCap,
  Heart,
  HeartPulse,
  Home,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Search,
} from "lucide-react";
import { EducationPocketView } from "@/components/EducationPocketView";
import type { CertificateUploadPrefill } from "@/components/CertificateUploadModal";
import type { DocType, FamilyProfile, VaultDocument } from "@/types/vault";
import { parseExpiryDate } from "@/lib/expiry-date";
import { getCardStyle, getCertificateVisual, isPucDoc, isVoterIdDoc } from "@/components/SpatialCardArt";
import { detectBankTheme } from "@/lib/bank-themes";
import { detectInsuranceTheme } from "@/lib/insurance-themes";
import { formatDocDisplayNumber } from "@/lib/doc-parsers";
import {
  findLinkedInsuranceForRc,
  findLinkedPucForRc,
  sortProfilesSelfFirst,
} from "@/lib/vault-db";

function getThumbStyle(
  doc: VaultDocument | undefined,
  fallbackType: DocType,
  fallbackLabel?: string
) {
  if (doc?.type === "bank") {
    const ifsc = doc.fields.find((f) => f.key === "ifsc")?.value || "";
    const bankName =
      doc.fields.find((f) => f.key === "bank_name")?.value || doc.title;
    const t = detectBankTheme(`${ifsc} ${doc.issuer}`, bankName);
    return { bg: t.bg, color: t.color };
  }
  if (!doc && fallbackType === "bank" && fallbackLabel) {
    const t = detectBankTheme(fallbackLabel, fallbackLabel);
    return { bg: t.bg, color: t.color };
  }
  if (doc?.type === "card") {
    const netText = `${doc.badge} ${doc.title} ${doc.issuer} ${doc.fields
      .map((f) => f.value)
      .join(" ")}`;
    return getCardStyle("card", netText);
  }
  if (doc?.type === "insurance") {
    const t = detectInsuranceTheme(doc.issuer, doc.title);
    return { bg: t.bg, color: "#FFFFFF" };
  }
  if (doc && isVoterIdDoc(doc)) {
    return getCardStyle(doc.type, undefined, true);
  }
  if (doc && isPucDoc(doc)) {
    return getCardStyle(doc.type, undefined, false, true);
  }
  return getCardStyle(doc?.type || fallbackType);
}

function getPassBg(bucketId: string): string {
  switch (bucketId) {
    case "identity":
      return "linear-gradient(145deg, #1b2d4f 0%, #10192b 100%)";
    case "vehicles":
      return "linear-gradient(145deg, #12382b 0%, #0b1f18 100%)";
    case "finance":
      return "linear-gradient(145deg, #2c1e4a 0%, #161026 100%)";
    case "education":
      return "linear-gradient(145deg, #13392e 0%, #0a1f19 100%)";
    case "certificates":
      return "linear-gradient(145deg, #2b2344 0%, #161226 100%)";
    default:
      return "linear-gradient(145deg, #103242 0%, #0a1b24 100%)";
  }
}

function getDocTypeRank(doc: VaultDocument): number {
  switch (doc.type) {
    case "aadhaar":
      return 1;
    case "pan":
      return 2;
    case "passport":
      return 3;
    case "other":
      return isPucDoc(doc) ? 4 : isVoterIdDoc(doc) ? 4 : 5;
    case "dl":
      return 1;
    case "rc":
      return 2;
    case "insurance":
      return 3;
    case "card":
      return 1;
    case "bank":
      return 1;
    default:
      return 9;
  }
}

function getMiniCardCode(doc: VaultDocument): string {
  const certVis = getCertificateVisual(doc);
  if (certVis) return certVis.code;
  if (isPucDoc(doc)) return "PUC";
  if (isVoterIdDoc(doc)) return "EPIC";
  switch (doc.type) {
    case "aadhaar":
      return "UID";
    case "pan":
      return "PAN";
    case "passport":
      return "PP";
    case "dl":
      return "DL";
    case "rc":
      return "RC";
    case "insurance":
      return "INS";
    case "bank":
      return "BANK";
    case "card": {
      const netText = `${doc.badge} ${doc.title} ${doc.issuer}`.toLowerCase();
      if (netText.includes("visa")) return "VISA";
      if (netText.includes("master")) return "MC";
      if (netText.includes("rupay")) return "RUPAY";
      if (netText.includes("amex")) return "AMEX";
      return "CARD";
    }
    default:
      return "ID";
  }
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatOrdinalDay(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

function formatReadableExpiry(exp: Date, rawExpiry: string): string {
  const month = SHORT_MONTHS[exp.getMonth()];
  const year = exp.getFullYear();
  if (/^\d{1,2}\s*[/-]\s*\d{2,4}$/.test(rawExpiry.trim())) {
    return `${month} ${year}`;
  }
  return `${formatOrdinalDay(exp.getDate())} ${month} ${year}`;
}

function getStatusBadge(doc: VaultDocument): {
  label: string;
  bg: string;
  color: string;
} | null {
  if (doc.expiryDate) {
    const exp = parseExpiryDate(doc.expiryDate);
    if (exp) {
      const daysLeft = Math.ceil((exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      const dateText = formatReadableExpiry(exp, doc.expiryDate);
      if (daysLeft < 0) {
        return {
          label: `exp on ${dateText}`,
          bg: "rgba(239, 68, 68, 0.14)",
          color: "#DC2626",
        };
      }
      if (daysLeft <= 45) {
        return {
          label: `due ${dateText}`,
          bg: "rgba(245, 158, 11, 0.14)",
          color: "#D97706",
        };
      }
      return {
        label: `till ${dateText}`,
        bg: "rgba(16, 185, 129, 0.14)",
        color: "#059669",
      };
    }
  }
  if (doc.type === "bank") {
    const accType =
      doc.fields.find((f) => f.key === "account_type")?.value || "Savings";
    return {
      label: accType,
      bg: "rgba(59, 130, 246, 0.14)",
      color: "#2563EB",
    };
  }
  if (doc.statusLabel && /check|review|due/i.test(doc.statusLabel)) {
    return {
      label: "Review",
      bg: "rgba(245, 158, 11, 0.14)",
      color: "#D97706",
    };
  }
  return null;
}

interface VaultCategoriesViewProps {
  vaultKey?: CryptoKey | null;
  documents: VaultDocument[];
  profiles: FamilyProfile[];
  activeProfileId: string;
  revealIds: boolean;
  onSelectProfile: (id: string) => void;
  onOpenDoc: (doc: VaultDocument) => void;
  onOpenFamilyManager: () => void;
  onOpenScanner: () => void;
  onOpenCertUpload?: (prefill?: CertificateUploadPrefill) => void;
  onNotify?: (msg: string) => void;
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
  initialOpenEducation?: boolean;
  onEducationOpened?: () => void;
}

interface CategoryBucket {
  id: string;
  title: string;
  matchTypes: DocType[];
  dot: string;
  leatherBg: string;
}

const CATEGORY_BUCKETS: CategoryBucket[] = [
  {
    id: "identity",
    title: "Identity & Tax",
    matchTypes: ["aadhaar", "pan", "passport", "other"],
    dot: "#60A5FA",
    leatherBg: "linear-gradient(155deg, #24354F 0%, #172336 100%)",
  },
  {
    id: "vehicles",
    title: "Vehicles",
    matchTypes: ["dl", "rc", "insurance"],
    dot: "#6EE7B7",
    leatherBg: "linear-gradient(155deg, #233E33 0%, #162921 100%)",
  },
  {
    id: "finance",
    title: "Cards",
    matchTypes: ["card"],
    dot: "#D6D3D1",
    leatherBg: "linear-gradient(155deg, #2B2624 0%, #1B1817 100%)",
  },
  {
    id: "bank",
    title: "Bank Accounts",
    matchTypes: ["bank"],
    dot: "#FDBA74",
    leatherBg: "linear-gradient(155deg, #734429 0%, #522E1A 100%)",
  },
  {
    id: "education",
    title: "Education",
    matchTypes: [],
    dot: "#34D399",
    leatherBg: "linear-gradient(155deg, #163C30 0%, #0D261E 100%)",
  },
  {
    id: "certificates",
    title: "Certificates & Docs",
    matchTypes: [],
    dot: "#C4B5FD",
    leatherBg: "linear-gradient(155deg, #32284D 0%, #1E1830 100%)",
  },
];

function bundleVehicleDocs(
  docs: VaultDocument[],
  allDocuments: VaultDocument[]
): Array<{ doc: VaultDocument; linkedDocs: VaultDocument[] }> {
  const docIds = new Set(docs.map((d) => d.id));
  const hiddenIds = new Set<string>();
  const linkedMap = new Map<string, VaultDocument[]>();

  for (const d of docs) {
    if (d.type !== "rc") continue;
    const ins = findLinkedInsuranceForRc(d, allDocuments);
    const puc = findLinkedPucForRc(d, allDocuments);
    const linked: VaultDocument[] = [];
    if (ins && docIds.has(ins.id)) {
      linked.push(ins);
      hiddenIds.add(ins.id);
    }
    if (puc && docIds.has(puc.id)) {
      linked.push(puc);
      hiddenIds.add(puc.id);
    }
    if (linked.length > 0) {
      linkedMap.set(d.id, linked);
    }
  }

  return docs
    .filter((d) => !hiddenIds.has(d.id))
    .map((doc) => ({ doc, linkedDocs: linkedMap.get(doc.id) || [] }));
}

function docMatchesBucket(bucket: CategoryBucket, doc: VaultDocument): boolean {
  if (bucket.id === "education") return doc.category === "education";
  if (bucket.id === "certificates") return doc.category === "certificate";
  if (bucket.id === "vehicles" && doc.category === "vehicle") return true;
  if (
    bucket.id === "identity" &&
    (doc.category === "vehicle" ||
      doc.category === "education" ||
      doc.category === "certificate")
  ) {
    return false;
  }
  return bucket.matchTypes.includes(doc.type);
}

export function VaultCategoriesView({
  vaultKey = null,
  documents,
  profiles,
  revealIds,
  onSelectProfile,
  onOpenDoc,
  onOpenScanner,
  onOpenCertUpload,
  onNotify,
  onRegisterBackHandler,
  initialOpenEducation = false,
  onEducationOpened,
}: VaultCategoriesViewProps) {
  const defaultMineId = useMemo(
    () =>
      profiles.find((p) => p.relation === "Self")?.id ||
      profiles[0]?.id ||
      "all",
    [profiles]
  );

  // Default to the owner's profile ("Mine") on the Vault tab
  const [vaultProfileId, setVaultProfileId] = useState<string | null>(null);
  const [showAllTable, setShowAllTable] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    initialOpenEducation ? "education" : null
  );
  const [openAddQualOnce, setOpenAddQualOnce] = useState(initialOpenEducation);
  const [copiedDocId, setCopiedDocId] = useState<string | null>(null);
  const [collapsedVehicleIds, setCollapsedVehicleIds] = useState<
    Record<string, boolean>
  >({});

  const toggleVehicleBundle = (rcId: string) => {
    setCollapsedVehicleIds((prev) => ({ ...prev, [rcId]: !prev[rcId] }));
  };

  useEffect(() => {
    setCollapsedVehicleIds({});
  }, [selectedCategoryId, vaultProfileId, showAllTable]);

  useEffect(() => {
    if (initialOpenEducation) {
      setShowAllTable(false);
      setSearchQuery("");
      setSelectedCategoryId("education");
      setOpenAddQualOnce(true);
      onEducationOpened?.();
    }
  }, [initialOpenEducation, onEducationOpened]);

  useEffect(() => {
    if (!onRegisterBackHandler) return;
    onRegisterBackHandler(() => {
      if (showAllTable || selectedCategoryId || searchQuery.trim()) {
        setShowAllTable(false);
        setSelectedCategoryId(null);
        setSearchQuery("");
        return true;
      }
      return false;
    });
    return () => onRegisterBackHandler(null);
  }, [onRegisterBackHandler, showAllTable, selectedCategoryId, searchQuery]);

  const handleCopyDoc = (doc: VaultDocument) => {
    const value = doc.primaryNumber || doc.maskedNumber;
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedDocId(doc.id);
    window.setTimeout(() => {
      setCopiedDocId((cur) => (cur === doc.id ? null : cur));
    }, 1500);
  };

  const effectiveProfileId = vaultProfileId ?? defaultMineId;

  const profileMap = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const profileFilteredDocs = useMemo(() => {
    if (effectiveProfileId === "all") return documents;
    return documents.filter((d) => d.profileId === effectiveProfileId);
  }, [documents, effectiveProfileId]);

  const profileOrderMap = useMemo(() => {
    const ordered = sortProfilesSelfFirst(profiles);
    return new Map(ordered.map((p, idx) => [p.id, idx]));
  }, [profiles]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return profileFilteredDocs
      .filter((doc) => {
        if (selectedCategoryId && !showAllTable && !q) {
          const bucket = CATEGORY_BUCKETS.find(
            (b) => b.id === selectedCategoryId
          );
          if (bucket && !docMatchesBucket(bucket, doc)) return false;
        }
        if (!q) return true;
        const pName = profileMap.get(doc.profileId)?.name || "";
        const fieldText = doc.fields.map((f) => f.value).join(" ");
        return `${doc.title} ${doc.holderName} ${doc.primaryNumber} ${doc.maskedNumber} ${doc.issuer} ${pName} ${fieldText}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        const oa = profileOrderMap.get(a.profileId) ?? 999;
        const ob = profileOrderMap.get(b.profileId) ?? 999;
        if (oa !== ob) return oa - ob;
        const ta = getDocTypeRank(a);
        const tb = getDocTypeRank(b);
        if (ta !== tb) return ta - tb;
        return a.title.localeCompare(b.title);
      });
  }, [
    profileFilteredDocs,
    selectedCategoryId,
    showAllTable,
    searchQuery,
    profileMap,
    profileOrderMap,
  ]);

  const showingGroupedTable = showAllTable || Boolean(searchQuery.trim());
  const selectedBucket = selectedCategoryId
    ? CATEGORY_BUCKETS.find((b) => b.id === selectedCategoryId)
    : undefined;

  const groupedSections = useMemo(() => {
    return CATEGORY_BUCKETS.map((bucket) => ({
      bucket,
      items: filteredDocs.filter((d) => docMatchesBucket(bucket, d)),
    })).filter((g) => g.items.length > 0);
  }, [filteredDocs]);

  const handleSelectVaultProfile = (id: string) => {
    setVaultProfileId(id);
    onSelectProfile(id);
  };

  const renderDocRow = (
    doc: VaultDocument,
    idx: number,
    total: number,
    options?: {
      stagger?: boolean;
      ownerPill?: { name: string; color: string };
      linkedDocs?: VaultDocument[];
    }
  ) => {
    const rawNum = revealIds
      ? doc.primaryNumber || doc.maskedNumber
      : doc.maskedNumber || doc.primaryNumber;
    const shownNum = formatDocDisplayNumber(doc.type, rawNum);
    const certVis = getCertificateVisual(doc);
    const thumbStyle = certVis
      ? { bg: certVis.thumbBg, color: certVis.thumbColor }
      : getThumbStyle(doc, doc.type);
    const isPhotoOrCert = Boolean(certVis);
    const badge = getStatusBadge(doc);
    const miniCode = getMiniCardCode(doc);
    const isCopied = copiedDocId === doc.id;
    const linkedDocs = options?.linkedDocs || [];
    const hasBundle = linkedDocs.length > 0;
    const isExpanded = !collapsedVehicleIds[doc.id];

    return (
      <div
        key={doc.id}
        className={`${options?.stagger ? "vault-row-stagger " : ""}px-4 py-3.5`}
        style={{
          ...(options?.stagger ? { animationDelay: `${Math.min(idx, 6) * 45}ms` } : {}),
          ...(idx < total - 1 ? { borderBottom: "1px solid var(--border-subtle)" } : {}),
        }}
      >
        <div className="flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => onOpenDoc(doc)}
            className="tap-press flex items-center gap-3 min-w-0 text-left flex-1"
          >
            <div
              className="w-12 h-9 rounded-lg shadow-sm shrink-0 relative overflow-hidden flex flex-col justify-between p-1.5"
              style={{
                background: thumbStyle.bg,
                color: thumbStyle.color,
                border: "1px solid var(--border-subtle)",
              }}
            >
              {doc.type === "aadhaar" && (
                <div
                  className="absolute top-0 left-0 right-0 h-[2.5px]"
                  style={{
                    background:
                      "linear-gradient(90deg, #ff9933 33%, #ffffff 33% 66%, #138808 66%)",
                  }}
                />
              )}
              <span className="text-[8px] font-extrabold tracking-wider uppercase leading-none opacity-95 mt-0.5">
                {miniCode}
              </span>
              <div className="w-5 h-[2px] rounded-full bg-current opacity-35" />
            </div>
            <div className="min-w-0 flex-1">
              <div
                className="text-sm font-bold truncate"
                style={{ color: "var(--text-primary)" }}
              >
                {doc.title}
              </div>
              <div
                className="text-[13px] font-mono font-semibold tracking-wide truncate mt-0.5"
                style={{ color: "var(--text-primary)" }}
              >
                {shownNum}
              </div>
            </div>
          </button>

          <div className="flex flex-col items-end gap-1 shrink-0">
            <div className="flex items-center gap-1.5">
              {hasBundle && (
                <button
                  type="button"
                  aria-label={isExpanded ? "Collapse linked documents" : "Expand linked documents"}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleVehicleBundle(doc.id);
                  }}
                  className="tap-press w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: "var(--bg-thumb)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      isExpanded ? "rotate-180" : ""
                    }`}
                  />
                </button>
              )}
              {options?.ownerPill ? (
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 inline-flex items-center gap-1.5"
                  style={{
                    backgroundColor: "var(--bg-thumb)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: options.ownerPill.color }}
                  />
                  <span className="truncate max-w-[76px]">{options.ownerPill.name}</span>
                </span>
              ) : isPhotoOrCert ? (
                <button
                  type="button"
                  onClick={() => onOpenDoc(doc)}
                  className="tap-press px-2.5 py-1 rounded-xl text-[11px] font-semibold shrink-0 flex items-center gap-0.5"
                  style={{
                    backgroundColor: "var(--bg-thumb)",
                    color: "var(--text-primary)",
                  }}
                >
                  <span>View</span>
                  <ChevronRight className="w-3 h-3 opacity-70" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleCopyDoc(doc)}
                  className="tap-press px-2.5 py-1 rounded-xl text-[11px] font-semibold shrink-0"
                  style={{
                    backgroundColor: "var(--bg-thumb)",
                    color: isCopied ? "#059669" : "var(--text-primary)",
                  }}
                >
                  {isCopied ? "Copied" : "Copy"}
                </button>
              )}
            </div>
            {badge && (
              <span
                className="inline-flex items-center gap-1 text-[10px] font-bold leading-none whitespace-nowrap pr-0.5"
                style={{ color: badge.color }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: badge.color }}
                />
                <span>{badge.label}</span>
              </span>
            )}
          </div>
        </div>

        {hasBundle && isExpanded && (
          <div
            className="mt-2.5 ml-5 pl-3.5 space-y-2"
            style={{ borderLeft: "2px solid var(--border-subtle)" }}
          >
            {linkedDocs.map((subDoc) => {
              const subBadge = getStatusBadge(subDoc);
              const isPuc = isPucDoc(subDoc);
              const tagBg =
                subBadge?.color === "#DC2626"
                  ? "#EF4444"
                  : isPuc
                    ? "#0891B2"
                    : "#059669";
              const subTitle =
                subDoc.type === "insurance"
                  ? subDoc.issuer || subDoc.title
                  : subDoc.title;
              return (
                <button
                  key={subDoc.id}
                  type="button"
                  onClick={() => onOpenDoc(subDoc)}
                  className="tap-press w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-left"
                  style={{ backgroundColor: "var(--bg-thumb)" }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="px-1.5 py-0.5 rounded text-[10px] font-extrabold text-white shrink-0"
                      style={{ backgroundColor: tagBg }}
                    >
                      {isPuc ? "PUC" : "INS"}
                    </span>
                    <span
                      className="text-sm font-bold truncate"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {subTitle}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {subBadge && (
                      <span
                        className="text-xs font-bold whitespace-nowrap"
                        style={{ color: subBadge.color }}
                      >
                        {subBadge.label}
                      </span>
                    )}
                    <ChevronRight
                      className="w-3.5 h-3.5"
                      style={{ color: "var(--text-secondary)" }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col px-5 pt-3 pb-28 space-y-4">
      {/* Search + Profile Filter (Default: Mine) + Show All Toggle */}
      <section className="space-y-2.5">
        <div className="relative">
          <Search
            className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: "var(--text-secondary)" }}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Aadhaar, Passport, Bank, IFSC..."
            className="w-full pl-10 pr-4 py-2.5 rounded-2xl text-sm focus:outline-none"
            style={{
              backgroundColor: "var(--bg-card)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {profiles.length > 1 && (
            <button
              type="button"
              onClick={() => handleSelectVaultProfile("all")}
              className="tap-press px-3 py-1 rounded-full text-xs font-semibold transition"
              style={
                effectiveProfileId === "all"
                  ? {
                      backgroundColor: "var(--accent-fab-bg)",
                      color: "var(--accent-fab-icon)",
                      border: "1px solid transparent",
                    }
                  : {
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-secondary)",
                      border: "1px solid var(--border-subtle)",
                    }
              }
            >
              Everyone
            </button>
          )}
          {profiles.map((p) => {
            const on = effectiveProfileId === p.id;
            const initial = (p.name?.trim()[0] || "?").toUpperCase();
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectVaultProfile(p.id)}
                className="tap-press inline-flex items-center gap-1.5 pl-1.5 pr-3 py-1 rounded-full text-xs font-semibold transition"
                style={
                  on
                    ? {
                        backgroundColor: "var(--accent-fab-bg)",
                        color: "var(--accent-fab-icon)",
                        border: "1px solid transparent",
                      }
                    : {
                        backgroundColor: "var(--bg-card)",
                        color: "var(--text-secondary)",
                        border: "1px solid var(--border-subtle)",
                      }
                }
              >
                <span
                  className="w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: p.color || "#6366f1" }}
                >
                  {initial}
                </span>
                <span>{p.name}</span>
              </button>
            );
          })}
        </div>

        {!selectedBucket && (
          <div className="flex items-center justify-between px-0.5 pt-0.5">
            <span
              className="text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-secondary)" }}
            >
              {showAllTable ? "All Cards" : "Pockets"} · {filteredDocs.length}{" "}
              {filteredDocs.length === 1 ? "ID" : "IDs"}
            </span>
            <button
              type="button"
              onClick={() => {
                setShowAllTable((prev) => !prev);
                setSelectedCategoryId(null);
              }}
              className="tap-press px-3 py-1 rounded-full text-xs font-semibold shrink-0 flex items-center gap-1 transition"
              style={
                showAllTable
                  ? {
                      backgroundColor: "var(--accent-fab-bg)",
                      color: "var(--accent-fab-icon)",
                      border: "1px solid transparent",
                    }
                  : {
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-primary)",
                      border: "1px solid var(--border-subtle)",
                    }
              }
            >
              {showAllTable ? (
                <>
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Pockets</span>
                </>
              ) : (
                <>
                  <List className="w-3.5 h-3.5" />
                  <span>Show All</span>
                </>
              )}
            </button>
          </div>
        )}
      </section>

      {showingGroupedTable ? (
        /* Grouped View (Show All / Search) */
        <section key="grouped-table" className="page-enter space-y-3.5">

          {groupedSections.length === 0 ? (
            <div
              className="rounded-[24px] p-6 text-center space-y-3"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <p
                className="text-xs font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                No matching documents
              </p>
              <button
                type="button"
                onClick={onOpenScanner}
                className="tap-press px-4 py-2 rounded-full text-xs font-semibold"
                style={{
                  backgroundColor: "var(--accent-fab-bg)",
                  color: "var(--accent-fab-icon)",
                }}
              >
                + Scan Document
              </button>
            </div>
          ) : (
            <div
              key={`${effectiveProfileId}-grouped`}
              className="space-y-3.5"
            >
              {groupedSections.map(({ bucket, items }, sIdx) => (
                <div
                  key={bucket.id}
                  className="vault-row-stagger rounded-[22px] overflow-hidden"
                  style={{
                    animationDelay: `${Math.min(sIdx, 4) * 45}ms`,
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-subtle)",
                    boxShadow: "0 14px 28px -8px rgba(20, 18, 16, 0.14)",
                  }}
                >
                  {/* Wallet Pass Group Header Bar */}
                  <div
                    className="px-4 py-3 text-white flex items-center justify-between"
                    style={{
                      background: getPassBg(bucket.id),
                      borderBottom: "1px solid rgba(255,255,255,0.08)",
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: bucket.dot }}
                      />
                      <span className="text-xs font-bold tracking-wide uppercase">
                        {bucket.title}
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-white/75">
                      {items.length} card{items.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  {/* Grouped Rows */}
                  <div>
                    {bundleVehicleDocs(items, documents).map(
                      ({ doc, linkedDocs }, idx, bundled) => {
                        const prof = profileMap.get(doc.profileId);
                        return renderDocRow(doc, idx, bundled.length, {
                          linkedDocs,
                          ownerPill:
                            effectiveProfileId === "all"
                              ? {
                                  name: prof?.name || doc.holderName,
                                  color: prof?.color || "#6366f1",
                                }
                              : undefined,
                        });
                      }
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : selectedBucket ? (
        /* Single Pocket Drill-Down View (Option B: Hero Morph + Staggered Rows) */
        <section key={selectedBucket.id} className="space-y-3">
          <div
            className="vault-hero-in rounded-[22px] px-4 py-3.5 text-white flex items-center justify-between"
            style={{
              background: getPassBg(selectedBucket.id),
              border: "1px solid rgba(255,255,255,0.14)",
              boxShadow: "0 12px 28px rgba(0, 0, 0, 0.35)",
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: selectedBucket.dot }}
              />
              <span className="text-[15px] font-bold truncate">
                {selectedBucket.title}
              </span>
              <span className="text-xs text-white/75 shrink-0">
                ({filteredDocs.length})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCategoryId(null)}
              className="tap-press text-xs font-semibold text-white/95 bg-white/15 px-3 py-1 rounded-full shrink-0"
            >
              ← Pockets
            </button>
          </div>

          {selectedBucket.id === "education" ? (
            <EducationPocketView
              vaultKey={vaultKey}
              profileId={effectiveProfileId}
              documents={profileFilteredDocs}
              initialOpenAdd={openAddQualOnce}
              onInitialOpenAddHandled={() => setOpenAddQualOnce(false)}
              onOpenDoc={onOpenDoc}
              onOpenCertUpload={(prefill) => onOpenCertUpload?.(prefill)}
              onNotify={(msg) => onNotify?.(msg)}
            />
          ) : selectedBucket.id === "certificates" && filteredDocs.length > 0 ? (
            (() => {
              const groups: Array<{ title: string; docs: VaultDocument[] }> = [
                { title: "Personal Records", docs: [] },
                { title: "Medical Records", docs: [] },
                { title: "Work & Passes", docs: [] },
                { title: "Property", docs: [] },
                { title: "Photos & Other Documents", docs: [] },
              ];
              for (const doc of filteredDocs) {
                const text = `${doc.title} ${doc.badge} ${doc.certCategory || ""}`.toLowerCase();
                if (doc.certCategory === "personal" || /birth|marriage|wedding/.test(text)) {
                  groups[0].docs.push(doc);
                } else if (doc.certCategory === "medical" || /medical|health|vaccine|report|hospital/.test(text)) {
                  groups[1].docs.push(doc);
                } else if (doc.certCategory === "employment" || /\bep\b|work\s*pass|visa|offer|salary|employment|experience/.test(text)) {
                  groups[2].docs.push(doc);
                } else if (doc.certCategory === "property" || /property|deed|land|house|lease|rent/.test(text)) {
                  groups[3].docs.push(doc);
                } else {
                  groups[4].docs.push(doc);
                }
              }
              const activeGroups = groups.filter((g) => g.docs.length > 0);
              return (
                <div className="space-y-4">
                  {activeGroups.map((group) => (
                    <div key={group.title} className="space-y-1.5">
                      <div
                        className="text-[10.5px] font-bold uppercase tracking-wider px-1"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {group.title}
                      </div>
                      <div
                        className="rounded-[22px] overflow-hidden"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          border: "1px solid var(--border-subtle)",
                          boxShadow: "0 14px 28px -8px rgba(20, 18, 16, 0.14)",
                        }}
                      >
                        {group.docs.map((doc, idx) => {
                          const vis = getCertificateVisual(doc);
                          const ownerName =
                            effectiveProfileId === "all"
                              ? profiles.find((p) => p.id === doc.profileId)?.name
                              : undefined;
                          const fileLabel = doc.hasPdfAttachment ? "PDF" : "Photo";
                          return (
                            <button
                              key={doc.id}
                              type="button"
                              onClick={() => onOpenDoc(doc)}
                              className="tap-press w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left"
                              style={
                                idx < group.docs.length - 1
                                  ? { borderBottom: "1px solid var(--border-subtle)" }
                                  : undefined
                              }
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <span
                                  className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 shadow-sm"
                                  style={{
                                    background:
                                      vis?.thumbBg ||
                                      "linear-gradient(135deg, #64748B, #334155)",
                                    boxShadow:
                                      "0 4px 10px rgba(0,0,0,0.26), inset 0 1px 1px rgba(255,255,255,0.38)",
                                  }}
                                >
                                  {(() => {
                                    switch (vis?.code) {
                                      case "BC":
                                        return <Baby className="w-4 h-4" />;
                                      case "MC":
                                        return <Heart className="w-4 h-4" />;
                                      case "MED":
                                        return <HeartPulse className="w-4 h-4" />;
                                      case "EDU":
                                        return <GraduationCap className="w-4 h-4" />;
                                      case "EP":
                                      case "WK":
                                        return <Briefcase className="w-4 h-4" />;
                                      case "PROP":
                                        return <Home className="w-4 h-4" />;
                                      case "IMG":
                                        return <ImageIcon className="w-4 h-4" />;
                                      default:
                                        return <FileText className="w-4 h-4" />;
                                    }
                                  })()}
                                </span>
                                <div className="min-w-0">
                                  <div
                                    className="text-sm font-bold truncate"
                                    style={{ color: "var(--text-primary)" }}
                                  >
                                    {doc.title}
                                  </div>
                                  <div
                                    className="text-[11px] font-medium truncate mt-0.5"
                                    style={{ color: "var(--text-secondary)" }}
                                  >
                                    {ownerName ? `${fileLabel} • ${ownerName}` : fileLabel}
                                  </div>
                                </div>
                              </div>
                              <ChevronRight
                                className="w-4 h-4 shrink-0 opacity-70"
                                style={{ color: "var(--text-secondary)" }}
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()
          ) : filteredDocs.length === 0 ? (
            <div
              className="rounded-[22px] overflow-hidden p-6 text-center space-y-3"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-subtle)",
                boxShadow: "0 14px 28px -8px rgba(20, 18, 16, 0.14)",
              }}
            >
              <p
                className="text-xs font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                No saved IDs in this pocket
              </p>
              <button
                type="button"
                onClick={onOpenScanner}
                className="tap-press px-4 py-2 rounded-full text-xs font-semibold"
                style={{
                  backgroundColor: "var(--accent-fab-bg)",
                  color: "var(--accent-fab-icon)",
                }}
              >
                + Scan Document
              </button>
            </div>
          ) : (() => {
            const avatarPalette = [
              "#326AFD",
              "#7C3AED",
              "#059669",
              "#EA580C",
              "#0891B2",
              "#DB2777",
              "#334155",
            ];
            const renderPocketRow = (
              doc: VaultDocument,
              idx: number,
              total: number,
              linkedDocs?: VaultDocument[]
            ) => renderDocRow(doc, idx, total, { stagger: true, linkedDocs });

            if (effectiveProfileId !== "all") {
              const bundled = bundleVehicleDocs(filteredDocs, documents);
              return (
                <div
                  className="rounded-[22px] overflow-hidden"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-subtle)",
                    boxShadow: "0 14px 28px -8px rgba(20, 18, 16, 0.14)",
                  }}
                >
                  {bundled.map(({ doc, linkedDocs }, idx) =>
                    renderPocketRow(doc, idx, bundled.length, linkedDocs)
                  )}
                </div>
              );
            }

            // Option C: Separate rounded card per family member when filtered by Everyone
            const groups: Array<{
              key: string;
              name: string;
              relation: string;
              color: string;
              docs: VaultDocument[];
            }> = [];

            profiles.forEach((p, idx) => {
              const memberDocs = filteredDocs.filter((d) => d.profileId === p.id);
              if (memberDocs.length > 0) {
                groups.push({
                  key: p.id,
                  name: p.name,
                  relation: p.note ? `${p.relation} • ${p.note}` : p.relation,
                  color: p.color || avatarPalette[idx % avatarPalette.length],
                  docs: memberDocs,
                });
              }
            });

            const knownIds = new Set(profiles.map((p) => p.id));
            const unassignedDocs = filteredDocs.filter((d) => !knownIds.has(d.profileId));
            if (unassignedDocs.length > 0) {
              groups.push({
                key: "__other__",
                name: "Other",
                relation: "Unassigned",
                color: "#64748B",
                docs: unassignedDocs,
              });
            }

            return (
              <div className="space-y-4">
                {groups.map((g) => (
                  <div key={g.key} className="space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-5.5 h-5.5 rounded-full text-white text-[10px] font-bold flex items-center justify-center shrink-0"
                          style={{ backgroundColor: g.color }}
                        >
                          {(g.name.trim()[0] || "?").toUpperCase()}
                        </span>
                        <span
                          className="text-xs font-bold truncate"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {g.name}
                        </span>
                      </div>
                      <span
                        className="text-[11px] font-semibold shrink-0"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {g.relation} · {g.docs.length} ID{g.docs.length === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div
                      className="rounded-[22px] overflow-hidden"
                      style={{
                        backgroundColor: "var(--bg-card)",
                        border: "1px solid var(--border-subtle)",
                        boxShadow: "0 14px 28px -8px rgba(20, 18, 16, 0.14)",
                      }}
                    >
                      {bundleVehicleDocs(g.docs, documents).map(
                        ({ doc, linkedDocs }, idx, bundled) =>
                          renderPocketRow(doc, idx, bundled.length, linkedDocs)
                      )}
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </section>
      ) : (
        /* Option D: Overlapping Full-Width Wallet Passes */
        <section
          key={`pockets-grid-${effectiveProfileId}`}
          className="flex flex-col"
        >
          {CATEGORY_BUCKETS.map((bucket, idx) => {
            const bucketDocs = profileFilteredDocs.filter((d) =>
              docMatchesBucket(bucket, d)
            );
            const isLast = idx === CATEGORY_BUCKETS.length - 1;
            const visibleDocs = bucketDocs.slice(0, 3);
            const extraCount = bucketDocs.length - visibleDocs.length;

            const passBg = getPassBg(bucket.id);

            return (
              <button
                key={bucket.id}
                type="button"
                onClick={() => setSelectedCategoryId(bucket.id)}
                className={`vault-row-stagger tap-press w-full rounded-[22px] px-4 pt-3.5 text-left text-white transition relative overflow-hidden ${
                  idx > 0 ? "-mt-3.5" : ""
                } ${isLast ? "pb-4" : "pb-6"}`}
                style={{
                  animationDelay: `${idx * 40}ms`,
                  background: passBg,
                  border: "1px solid rgba(255,255,255,0.14)",
                  boxShadow: "0 -8px 22px rgba(0, 0, 0, 0.35)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: bucket.dot }}
                    />
                    <span className="text-[15px] font-bold tracking-tight truncate">
                      {bucket.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs font-semibold text-white/80">
                      {bucketDocs.length} ID{bucketDocs.length === 1 ? "" : "s"}
                    </span>
                    <ChevronRight className="w-4 h-4 text-white/60" />
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap mt-2.5">
                  {visibleDocs.length > 0 ? (
                    <>
                      {visibleDocs.map((d) => (
                        <span
                          key={d.id}
                          className="px-2 py-0.5 rounded-lg text-[10.5px] font-semibold bg-white/10 text-white/90 truncate max-w-[140px]"
                        >
                          {d.title}
                        </span>
                      ))}
                      {extraCount > 0 && (
                        <span className="px-2 py-0.5 rounded-lg text-[10.5px] font-bold bg-white/15 text-white">
                          +{extraCount}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-[11px] text-white/55">
                      No documents yet
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </section>
      )}
    </div>
  );
}

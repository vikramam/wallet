"use client";

import React, { useMemo, useState } from "react";
import { Search, ShieldCheck, Users } from "lucide-react";
import type { DocType, FamilyProfile, VaultDocument } from "@/types/vault";
import { getCardStyle } from "@/components/SpatialCardArt";

interface VaultCategoriesViewProps {
  documents: VaultDocument[];
  profiles: FamilyProfile[];
  activeProfileId: string;
  revealIds: boolean;
  onSelectProfile: (id: string) => void;
  onOpenDoc: (doc: VaultDocument) => void;
  onOpenFamilyManager: () => void;
  onOpenScanner: () => void;
}

interface CategoryBucket {
  id: string;
  title: string;
  matchTypes: DocType[];
  fallbackLabels: [string, string, string];
  fallbackTypes: [DocType, DocType, DocType];
}

const CATEGORY_BUCKETS: CategoryBucket[] = [
  {
    id: "identity",
    title: "Identity & Tax",
    matchTypes: ["aadhaar", "pan", "other"],
    fallbackLabels: ["Aadhaar", "PAN Card", "ID"],
    fallbackTypes: ["aadhaar", "pan", "other"],
  },
  {
    id: "travel",
    title: "Travel",
    matchTypes: ["passport"],
    fallbackLabels: ["Passport", "Visa", "Ticket"],
    fallbackTypes: ["passport", "passport", "other"],
  },
  {
    id: "vehicles",
    title: "Vehicles",
    matchTypes: ["dl", "rc"],
    fallbackLabels: ["Driving Lic.", "Vehicle RC", "Insurance"],
    fallbackTypes: ["dl", "rc", "dl"],
  },
  {
    id: "finance",
    title: "Financial & Cards",
    matchTypes: ["card"],
    fallbackLabels: ["Credit Card", "Debit Card", "Bank"],
    fallbackTypes: ["card", "card", "other"],
  },
];

export function VaultCategoriesView({
  documents,
  profiles,
  activeProfileId,
  revealIds,
  onSelectProfile,
  onOpenDoc,
  onOpenFamilyManager,
  onOpenScanner,
}: VaultCategoriesViewProps) {
  const [showAll, setShowAll] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);

  const profileMap = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const profileFilteredDocs = useMemo(() => {
    if (activeProfileId === "all") return documents;
    return documents.filter((d) => d.profileId === activeProfileId);
  }, [documents, activeProfileId]);

  const listDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return profileFilteredDocs.filter((doc) => {
      if (selectedCategoryId) {
        const bucket = CATEGORY_BUCKETS.find((b) => b.id === selectedCategoryId);
        if (bucket && !bucket.matchTypes.includes(doc.type)) return false;
      }
      if (!q) return true;
      const pName = profileMap.get(doc.profileId)?.name || "";
      return `${doc.title} ${doc.holderName} ${doc.primaryNumber} ${doc.maskedNumber} ${pName}`
        .toLowerCase()
        .includes(q);
    });
  }, [profileFilteredDocs, selectedCategoryId, searchQuery, profileMap]);

  const showingList = showAll || Boolean(searchQuery.trim()) || Boolean(selectedCategoryId);

  return (
    <div className="flex-1 flex flex-col pt-2 pb-28 space-y-4">
      {/* Header Block */}
      <section className="px-6 space-y-2">
        <h1 className="text-[32px] leading-[1.12] tracking-[-0.02em]">
          <span className="font-light" style={{ color: "var(--text-secondary)" }}>
            Your{" "}
          </span>
          <span className="font-bold" style={{ color: "var(--text-primary)" }}>
            Vault
          </span>
        </h1>

        <div className="flex items-center justify-between gap-2">
          <div
            className="inline-flex items-center gap-1.5 text-sm font-medium"
            style={{ color: "var(--text-secondary)" }}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>
              {profileFilteredDocs.length} saved doc
              {profileFilteredDocs.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              className="tap-press px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1"
              style={{
                backgroundColor: "var(--bg-card)",
                color: "var(--text-primary)",
              }}
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search</span>
            </button>
            <button
              type="button"
              onClick={onOpenFamilyManager}
              className="tap-press px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1"
              style={{
                backgroundColor: "var(--bg-card)",
                color: "var(--text-primary)",
              }}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Family</span>
            </button>
          </div>
        </div>

        {/* Profile Filter Pills */}
        {profiles.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
            <button
              type="button"
              onClick={() => onSelectProfile("all")}
              className="px-3 py-1 rounded-full text-xs font-semibold shrink-0"
              style={
                activeProfileId === "all"
                  ? {
                      backgroundColor: "var(--accent-fab-bg)",
                      color: "var(--accent-fab-icon)",
                    }
                  : {
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-secondary)",
                    }
              }
            >
              Everyone
            </button>
            {profiles.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectProfile(p.id)}
                className="px-3 py-1 rounded-full text-xs font-semibold shrink-0"
                style={
                  activeProfileId === p.id
                    ? {
                        backgroundColor: "var(--accent-fab-bg)",
                        color: "var(--accent-fab-icon)",
                      }
                    : {
                        backgroundColor: "var(--bg-card)",
                        color: "var(--text-secondary)",
                      }
                }
              >
                {p.name}
              </button>
            ))}
          </div>
        )}

        {/* Expandable Search Input */}
        {searchOpen && (
          <div className="pt-1">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Passport, Aadhaar, PAN, RC..."
              autoFocus
              className="w-full px-4 py-2.5 rounded-2xl text-base focus:outline-none"
              style={{
                backgroundColor: "var(--bg-card)",
                color: "var(--text-primary)",
                border: "1px solid var(--border-subtle)",
              }}
            />
          </div>
        )}
      </section>

      {/* Elevated Categories Sheet (32px top radius) */}
      <section
        className="flex-1 rounded-t-[32px] pt-6 pb-8 space-y-5 shadow-sm"
        style={{ backgroundColor: "var(--bg-sheet)" }}
      >
        <div className="px-6 flex items-center justify-between">
          <h2
            className="text-[20px] font-bold"
            style={{ color: "var(--text-primary)" }}
          >
            {selectedCategoryId
              ? CATEGORY_BUCKETS.find((b) => b.id === selectedCategoryId)?.title
              : "Categories"}
          </h2>
          <button
            type="button"
            onClick={() => {
              if (showingList) {
                setShowAll(false);
                setSelectedCategoryId(null);
                setSearchQuery("");
              } else {
                setShowAll(true);
              }
            }}
            className="text-sm font-medium hover:opacity-80"
            style={{ color: "var(--text-secondary)" }}
          >
            {showingList ? "Carousel" : "Show all"}
          </button>
        </div>

        {!showingList ? (
          /* Horizontal Scrollable Category Carousel (~72% card width) */
          <div className="flex gap-4 overflow-x-auto px-6 snap-x snap-mandatory no-scrollbar">
            {CATEGORY_BUCKETS.map((bucket) => {
              const bucketDocs = profileFilteredDocs.filter((d) =>
                bucket.matchTypes.includes(d.type)
              );
              const overflowCount = Math.max(0, bucketDocs.length - 2);

              const slot0Doc = bucketDocs[0];
              const slot1Doc = bucketDocs[1];
              const slot2Doc = bucketDocs[2];

              const slot0Style = getCardStyle(
                slot0Doc?.type || bucket.fallbackTypes[0]
              );
              const slot1Style = getCardStyle(
                slot1Doc?.type || bucket.fallbackTypes[1]
              );
              const slot2Style = getCardStyle(
                slot2Doc?.type || bucket.fallbackTypes[2]
              );

              return (
                <div
                  key={bucket.id}
                  onClick={() => setSelectedCategoryId(bucket.id)}
                  className="tap-press snap-start shrink-0 w-[72%] rounded-[28px] p-5 space-y-4 cursor-pointer"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div>
                    <h3
                      className="text-[17px] font-semibold leading-tight"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {bucket.title}
                    </h3>
                    <p
                      className="text-xs mt-0.5"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {bucketDocs.length} saved doc
                      {bucketDocs.length === 1 ? "" : "s"}
                    </p>
                  </div>

                  {/* Top Preview Row: 2 miniature visual card previews */}
                  <div className="grid grid-cols-2 gap-2.5">
                    {[
                      {
                        label: slot0Doc?.title || bucket.fallbackLabels[0],
                        style: slot0Style,
                        empty: !slot0Doc,
                      },
                      {
                        label: slot1Doc?.title || bucket.fallbackLabels[1],
                        style: slot1Style,
                        empty: !slot1Doc,
                      },
                    ].map((item, i) => (
                      <div
                        key={i}
                        className="h-20 rounded-[14px] p-2 flex items-center justify-center"
                        style={{ backgroundColor: "var(--bg-thumb)" }}
                      >
                        <div
                          className={`w-full h-12 rounded-lg p-1.5 flex flex-col justify-between shadow-sm ${
                            item.empty ? "opacity-55" : ""
                          }`}
                          style={{
                            background: item.style.bg,
                            color: item.style.color,
                          }}
                        >
                          <span className="text-xs font-bold leading-none truncate">
                            {item.label}
                          </span>
                          <div className="flex items-center justify-between">
                            <span className="w-6 h-1 rounded-full bg-current opacity-30" />
                            <span className="w-3 h-3 rounded-sm bg-current opacity-25" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Bottom Row: iridescent orb + miniature card + high-contrast +N badge */}
                  <div className="grid grid-cols-3 gap-2">
                    <div
                      className="h-14 rounded-[14px] flex items-center justify-center"
                      style={{ backgroundColor: "var(--bg-thumb)" }}
                    >
                      <span
                        className="w-9 h-9 rounded-full shadow-inner"
                        style={{
                          background:
                            "radial-gradient(circle at 30% 30%, #FFFFFF 0%, #C7D2FE 45%, #FBCFE8 80%, #93C5FD 100%)",
                        }}
                      />
                    </div>
                    <div
                      className="h-14 rounded-[14px] p-1.5 flex items-center justify-center"
                      style={{ backgroundColor: "var(--bg-thumb)" }}
                    >
                      <div
                        className={`w-full h-9 rounded-md p-1 flex flex-col justify-between shadow-sm ${
                          !slot2Doc ? "opacity-55" : ""
                        }`}
                        style={{
                          background: slot2Style.bg,
                          color: slot2Style.color,
                        }}
                      >
                        <span className="text-xs font-bold leading-none truncate">
                          {slot2Doc?.title || bucket.fallbackLabels[2]}
                        </span>
                        <span className="w-5 h-1 rounded-full bg-current opacity-35" />
                      </div>
                    </div>
                    <div
                      className="h-14 rounded-[14px] flex items-center justify-center text-sm font-bold"
                      style={
                        overflowCount > 0
                          ? {
                              backgroundColor: "var(--badge-more-bg)",
                              color: "var(--badge-more-text)",
                            }
                          : {
                              backgroundColor: "var(--bg-thumb)",
                              color: "var(--text-secondary)",
                            }
                      }
                    >
                      {overflowCount > 0 ? `+${overflowCount}` : "•••"}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Expanded List View */
          <div className="px-6 space-y-2.5">
            {listDocs.length === 0 ? (
              <div
                className="rounded-[24px] p-6 text-center space-y-3"
                style={{ backgroundColor: "var(--bg-card)" }}
              >
                <p
                  className="text-sm font-semibold"
                  style={{ color: "var(--text-primary)" }}
                >
                  No documents in this view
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
              listDocs.map((doc) => {
                const profName = profileMap.get(doc.profileId)?.name;
                const shownNum = revealIds
                  ? doc.primaryNumber || doc.maskedNumber
                  : doc.maskedNumber || doc.primaryNumber;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => onOpenDoc(doc)}
                    className="tap-press w-full text-left rounded-[20px] p-4 flex items-center justify-between gap-3"
                    style={{ backgroundColor: "var(--bg-card)" }}
                  >
                    <div className="min-w-0">
                      <div
                        className="text-base font-bold truncate"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {doc.title}
                      </div>
                      <div
                        className="text-sm mt-0.5 truncate"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {profName ? `${profName} • ` : ""}
                        {doc.holderName} •{" "}
                        <span className="font-mono">{shownNum}</span>
                      </div>
                    </div>
                    <span
                      className="px-3 py-1 rounded-full text-xs font-semibold shrink-0"
                      style={{
                        backgroundColor: "var(--bg-thumb)",
                        color: "var(--text-primary)",
                      }}
                    >
                      Open
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </section>
    </div>
  );
}

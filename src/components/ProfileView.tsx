"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  HelpCircle,
  Pencil,
  Send,
  Trash2,
  X,
} from "lucide-react";
import type {
  FamilyProfile,
  PortableBundlePayload,
  ProfileRelation,
  VaultDocument,
} from "@/types/vault";
import {
  exportEncryptedBundle,
  importEncryptedBundle,
  loadDocumentImage,
  previewEncryptedBundle,
} from "@/lib/vault-db";
import { buildSafeSharePdf, shareOrDownloadFile } from "@/lib/pdf-share";

interface ProfileViewProps {
  vaultKey: CryptoKey;
  profiles: FamilyProfile[];
  documents: VaultDocument[];
  biometricEnabled: boolean;
  pendingImportFile?: File | null;
  onClearPendingImport?: () => void;
  onAddProfile: (name: string, relation: ProfileRelation) => Promise<void>;
  onUpdateProfile: (profile: FamilyProfile) => Promise<void>;
  onDeleteProfile: (profileId: string) => Promise<void>;
  onViewProfileInVault: (profileId: string) => void;
  onGoToSettings: () => void;
  onRefreshVault: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const PROFILE_COLORS = [
  "#326AFD",
  "#7C3AED",
  "#059669",
  "#EA580C",
  "#0891B2",
  "#DB2777",
  "#334155",
];
const RELATIONS: ProfileRelation[] = ["Spouse", "Parent", "Child", "Vehicle", "Other"];

function generateTransferCode(): string {
  const words = ["mango", "river", "lotus", "cloud", "amber", "cedar", "tiger", "pearl"];
  const w = words[Math.floor(Math.random() * words.length)];
  const n = Math.floor(1000 + Math.random() * 9000);
  return `${w}-${n}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ME";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function ProfileView({
  vaultKey,
  profiles,
  documents,
  biometricEnabled,
  pendingImportFile,
  onClearPendingImport,
  onAddProfile,
  onUpdateProfile,
  onDeleteProfile,
  onViewProfileInVault,
  onGoToSettings,
  onRefreshVault,
  onNotify,
}: ProfileViewProps) {
  const [sheet, setSheet] = useState<
    "edit-owner" | "edit-member" | "delete-member" | "add" | "export" | "import" | null
  >(null);
  const [deletingMember, setDeletingMember] = useState<FamilyProfile | null>(null);
  const [editingMember, setEditingMember] = useState<FamilyProfile | null>(null);
  const [memberEditName, setMemberEditName] = useState("");
  const [memberEditRelation, setMemberEditRelation] = useState<ProfileRelation>("Spouse");
  const [memberEditColor, setMemberEditColor] = useState(PROFILE_COLORS[0]);
  const [memberEditNote, setMemberEditNote] = useState("");
  const [howGuideOpen, setHowGuideOpen] = useState(false);

  const primaryOwner =
    profiles.find((p) => p.relation === "Self") || profiles[0];
  const [ownerEditName, setOwnerEditName] = useState(primaryOwner?.name || "Me");

  const [newName, setNewName] = useState("");
  const [newRelation, setNewRelation] = useState<ProfileRelation>("Spouse");

  const [exportProfileId, setExportProfileId] = useState<string>(
    primaryOwner?.id || "all"
  );
  const [exportPass, setExportPass] = useState(() => generateTransferCode());
  const [exporting, setExporting] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [expandedExportIds, setExpandedExportIds] = useState<string[]>([]);

  const [importFileBytes, setImportFileBytes] = useState<Uint8Array | null>(null);
  const [importFileName, setImportFileName] = useState("");
  const [importPass, setImportPass] = useState("");
  const [importPreview, setImportPreview] = useState<{
    payload: PortableBundlePayload;
    imageCount: number;
  } | null>(null);
  const [importTargetProfileName, setImportTargetProfileName] = useState("");
  const [importBusy, setImportBusy] = useState(false);
  const [importErr, setImportErr] = useState("");

  useEffect(() => {
    setOwnerEditName(primaryOwner?.name || "Me");
  }, [primaryOwner?.name]);

  useEffect(() => {
    if (pendingImportFile) {
      handleSelectImportFile(pendingImportFile);
      setSheet("import");
      onClearPendingImport?.();
    }
  }, [pendingImportFile, onClearPendingImport]);

  async function handleSelectImportFile(file: File) {
    setImportErr("");
    setImportPreview(null);
    const bytes = new Uint8Array(await file.arrayBuffer());
    setImportFileBytes(bytes);
    setImportFileName(file.name);
  }

  function openEditMemberSheet(profile: FamilyProfile, idx: number) {
    setEditingMember(profile);
    setMemberEditName(profile.name);
    setMemberEditRelation(profile.relation);
    setMemberEditColor(profile.color || PROFILE_COLORS[idx % PROFILE_COLORS.length]);
    setMemberEditNote(profile.note || "");
    setSheet("edit-member");
  }

  async function handleSaveOwnerName(e: React.FormEvent) {
    e.preventDefault();
    if (!primaryOwner || !ownerEditName.trim()) return;
    await onUpdateProfile({
      ...primaryOwner,
      name: ownerEditName.trim(),
    });
    onNotify("Updated profile name");
    setSheet(null);
  }

  async function handleSaveMemberEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMember || !memberEditName.trim()) return;
    await onUpdateProfile({
      ...editingMember,
      name: memberEditName.trim(),
      relation: editingMember.id === primaryOwner?.id ? "Self" : memberEditRelation,
      color: memberEditColor,
      note: memberEditNote.trim() || undefined,
    });
    onNotify(`Updated "${memberEditName.trim()}"`);
    setEditingMember(null);
    setSheet(null);
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    await onAddProfile(newName.trim(), newRelation);
    onNotify(`Added profile "${newName.trim()}"`);
    setNewName("");
    setSheet(null);
  }

  function openExportSheet() {
    setSelectedDocIds(documents.map((d) => d.id));
    setExpandedExportIds([]);
    setExportPass(generateTransferCode());
    setSheet("export");
  }

  function toggleDocSelection(docId: string) {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  }

  function toggleMemberSelection(memberDocIds: string[]) {
    setSelectedDocIds((prev) => {
      const prevSet = new Set(prev);
      const allSelected = memberDocIds.every((id) => prevSet.has(id));
      if (allSelected) {
        return prev.filter((id) => !memberDocIds.includes(id));
      }
      const next = new Set(prev);
      memberDocIds.forEach((id) => next.add(id));
      return Array.from(next);
    });
  }

  function toggleExpandMember(memberId: string) {
    setExpandedExportIds((prev) =>
      prev.includes(memberId)
        ? prev.filter((id) => id !== memberId)
        : [...prev, memberId]
    );
  }

  async function handleShareSelectedPdf() {
    if (selectedDocIds.length === 0) {
      onNotify("Select at least one ID to share.");
      return;
    }
    setSharingPdf(true);
    try {
      const idSet = new Set(selectedDocIds);
      const chosenDocs = documents.filter((d) => idSet.has(d.id));
      const items = await Promise.all(
        chosenDocs.map(async (doc) => {
          const [frontBlob, backBlob] = await Promise.all([
            doc.hasFrontImage ? loadDocumentImage(vaultKey, doc.id, "front") : Promise.resolve(null),
            doc.hasBackImage ? loadDocumentImage(vaultKey, doc.id, "back") : Promise.resolve(null),
          ]);
          return { doc, frontBlob, backBlob };
        })
      );
      const pdfBlob = await buildSafeSharePdf(items, { maskSensitive: false });
      const filename =
        selectedDocIds.length === documents.length
          ? "All_Family_IDs.pdf"
          : `Selected_${selectedDocIds.length}_IDs.pdf`;
      const outcome = await shareOrDownloadFile(pdfBlob, filename, "DocVault IDs");
      onNotify(
        outcome === "shared"
          ? `Shared ${filename}`
          : `Downloaded ${filename}`
      );
      setSheet(null);
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        onNotify("Could not generate PDF — try again.");
      }
    } finally {
      setSharingPdf(false);
    }
  }

  async function handleExportTransfer() {
    if (selectedDocIds.length === 0) {
      onNotify("Select at least one ID to export.");
      return;
    }
    if (exportPass.trim().length < 4) {
      onNotify("Use at least 4 characters for the transfer password/PIN.");
      return;
    }
    setExporting(true);
    try {
      const isAll = selectedDocIds.length === documents.length;
      const bytes = await exportEncryptedBundle(vaultKey, exportPass.trim(), {
        docIds: isAll ? undefined : selectedDocIds,
        profileId: isAll ? "all" : undefined,
        kind: isAll ? "full_backup" : "family_transfer",
      });
      const idSet = new Set(selectedDocIds);
      const touchedProfileIds = new Set(
        documents.filter((d) => idSet.has(d.id)).map((d) => d.profileId)
      );
      const profLabel = isAll
        ? "All_Family_Vault"
        : touchedProfileIds.size === 1
        ? (
            profiles.find((p) => touchedProfileIds.has(p.id))?.name || "Profile"
          ).replace(/\s+/g, "_")
        : `Selected_${selectedDocIds.length}_IDs`;
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: "application/octet-stream",
      });
      const filename = `${profLabel}.docvault`;
      const outcome = await shareOrDownloadFile(
        blob,
        filename,
        `Encrypted DocVault Transfer (${profLabel})`
      );
      onNotify(
        outcome === "shared"
          ? `Shared ${filename} — share password separately!`
          : `Saved ${filename}`
      );
      setSheet(null);
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        onNotify(err instanceof Error ? err.message : "Could not export file.");
      }
    } finally {
      setExporting(false);
    }
  }

  async function handleDecryptPreview(e: React.FormEvent) {
    e.preventDefault();
    if (!importFileBytes || !importPass.trim()) return;
    setImportErr("");
    setImportBusy(true);
    try {
      const preview = await previewEncryptedBundle(importFileBytes, importPass.trim());
      setImportPreview(preview);
      setImportTargetProfileName(
        preview.payload.profiles.length === 1
          ? preview.payload.profiles[0]?.name || ""
          : ""
      );
    } catch (err) {
      setImportErr(
        err instanceof Error ? err.message : "Could not decrypt this file."
      );
    } finally {
      setImportBusy(false);
    }
  }

  async function handleConfirmImport() {
    if (!importPreview) return;
    setImportBusy(true);
    try {
      const isSingleProfile = importPreview.payload.profiles.length <= 1;
      const res = await importEncryptedBundle(vaultKey, importPreview.payload, {
        targetProfileName: isSingleProfile
          ? importTargetProfileName.trim() || undefined
          : undefined,
      });
      await onRefreshVault();
      onNotify(
        res.importedProfiles > 0
          ? `Imported ${res.importedDocs} IDs across ${importPreview.payload.profiles.length} member${importPreview.payload.profiles.length === 1 ? "" : "s"}`
          : `Imported ${res.importedDocs} encrypted documents`
      );
      setImportFileBytes(null);
      setImportFileName("");
      setImportPass("");
      setImportPreview(null);
      setSheet(null);
    } finally {
      setImportBusy(false);
    }
  }

  return (
    <>
      <main className="flex-1 flex flex-col px-5 pt-4 pb-28 space-y-4">
        {/* Centered Gradient Avatar Ring + Edit Name + Compact 1-Row Security/Backup Pills */}
        <section className="pt-1 pb-1 flex flex-col items-center text-center space-y-2.5">
          <div className="relative">
            <div
              className="w-20 h-20 rounded-full p-1"
              style={{
                background: "linear-gradient(135deg, #326AFD, #06B6D4)",
              }}
            >
              <div className="w-full h-full rounded-full flex items-center justify-center text-xl font-extrabold text-white bg-[#0F172A]">
                {getInitials(primaryOwner?.name || "Me")}
              </div>
            </div>
            {primaryOwner && (
              <button
                type="button"
                onClick={() => setSheet("edit-owner")}
                aria-label="Edit owner name"
                className="tap-press absolute -bottom-0.5 -right-0.5 w-7 h-7 rounded-full flex items-center justify-center shadow-md"
                style={{
                  backgroundColor: "var(--accent-fab-bg)",
                  color: "var(--accent-fab-icon)",
                  border: "2px solid var(--bg-canvas)",
                }}
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div>
            <div className="text-xl font-bold tracking-tight">
              {primaryOwner?.name || "My Wallet"}
            </div>
            <div
              className="text-xs font-medium mt-0.5"
              style={{ color: "var(--text-secondary)" }}
            >
              Primary Owner • {documents.length} ID{documents.length === 1 ? "" : "s"} Encrypted
            </div>
          </div>

          {/* Compact 1-Row Security & Backup Status Strip */}
          <div className="flex items-center justify-center gap-1.5 flex-wrap pt-0.5">
            <button
              type="button"
              onClick={onGoToSettings}
              className="tap-press px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5"
              style={{ backgroundColor: "var(--bg-card)" }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
              <span>AES-256</span>
            </button>
            <button
              type="button"
              onClick={onGoToSettings}
              className="tap-press px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5"
              style={{ backgroundColor: "var(--bg-card)" }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor: biometricEnabled ? "#326AFD" : "#94A3B8",
                }}
              />
              <span>{biometricEnabled ? "Face ID On" : "Face ID Off"}</span>
            </button>
            <button
              type="button"
              onClick={onGoToSettings}
              className="tap-press px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5"
              style={{ backgroundColor: "var(--bg-card)" }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#0891B2]" />
              <span>Drive Sync</span>
            </button>
          </div>
        </section>

        {/* Family Circle Vertical List */}
        <section
          className="rounded-[24px] overflow-hidden"
          style={{
            backgroundColor: "var(--bg-sheet)",
            border: "1px solid var(--border-subtle)",
            boxShadow: "0 10px 28px rgba(15, 23, 42, 0.06)",
          }}
        >
          <div
            className="px-4 py-3 flex items-center justify-between"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            <span
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: "var(--text-secondary)" }}
            >
              Family Circle
            </span>
            <button
              type="button"
              onClick={() => setSheet("add")}
              className="text-xs font-bold text-[#326AFD]"
            >
              + Add
            </button>
          </div>

          {[...profiles]
            .sort((a, b) => {
              const aSelf = a.relation === "Self" || a.id === primaryOwner?.id;
              const bSelf = b.relation === "Self" || b.id === primaryOwner?.id;
              if (aSelf && !bSelf) return -1;
              if (!aSelf && bSelf) return 1;
              return 0;
            })
            .map((p, idx, sortedProfiles) => {
            const color = p.color || PROFILE_COLORS[idx % PROFILE_COLORS.length];
            const count = documents.filter((d) => d.profileId === p.id).length;
            const isLast = idx === sortedProfiles.length - 1;
            const canDelete = sortedProfiles.length > 1 && p.id !== primaryOwner?.id;

            return (
              <div
                key={p.id}
                className="px-4 py-3 flex items-center justify-between gap-2"
                style={
                  !isLast
                    ? { borderBottom: "1px solid var(--border-subtle)" }
                    : undefined
                }
              >
                <button
                  type="button"
                  onClick={() => onViewProfileInVault(p.id)}
                  className="flex items-center gap-3 text-left flex-1 min-w-0"
                >
                  <span
                    className="w-9 h-9 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                    style={{ backgroundColor: color }}
                  >
                    {getInitials(p.name)}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{p.name}</div>
                    <div
                      className="text-xs truncate"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {p.relation}
                      {p.note ? ` • ${p.note}` : ""}
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onViewProfileInVault(p.id)}
                    className="text-xs font-semibold"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {count} ID{count === 1 ? "" : "s"} ›
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditMemberSheet(p, idx)}
                    aria-label={`Edit ${p.name}`}
                    title={`Edit ${p.name}`}
                    className="tap-press p-1.5 rounded-full opacity-75 hover:opacity-100"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeletingMember(p);
                        setSheet("delete-member");
                      }}
                      aria-label={`Remove ${p.name}`}
                      className="text-[#EF4444] p-1 opacity-75 hover:opacity-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </section>

        {/* Encrypted Family Transfer + Instructions */}
        <section className="space-y-2">
          <div className="px-1 flex items-center justify-between">
            <span
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: "var(--text-secondary)" }}
            >
              Encrypted Family Transfer
            </span>
            <button
              type="button"
              onClick={() => setHowGuideOpen((v) => !v)}
              className="text-xs font-semibold text-[#326AFD] flex items-center gap-1"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{howGuideOpen ? "Hide guide" : "How it works"}</span>
            </button>
          </div>

          {howGuideOpen && (
            <div
              className="rounded-[22px] p-4 space-y-2.5"
              style={{
                backgroundColor: "var(--bg-sheet)",
                border: "1px solid var(--border-subtle)",
                boxShadow: "0 10px 28px rgba(15, 23, 42, 0.06)",
              }}
            >
              <div className="text-xs font-bold">
                Share &amp; receive IDs safely without cloud servers
              </div>
              <p
                className="text-[11px] leading-relaxed"
                style={{ color: "var(--text-secondary)" }}
              >
                Export creates a locked <code className="font-mono font-semibold">.docvault</code> file encrypted with a one-time passcode you choose. Send it via AirDrop, WhatsApp, or Email—only someone with your passcode can import it.
              </p>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div
                  className="rounded-xl p-2 text-center"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="text-[10px] font-bold text-[#326AFD]">
                    1. Lock
                  </div>
                  <div
                    className="text-[10px] mt-0.5"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Set a share code
                  </div>
                </div>
                <div
                  className="rounded-xl p-2 text-center"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="text-[10px] font-bold text-[#326AFD]">
                    2. Send
                  </div>
                  <div
                    className="text-[10px] mt-0.5"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    AirDrop / WhatsApp
                  </div>
                </div>
                <div
                  className="rounded-xl p-2 text-center"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="text-[10px] font-bold text-[#326AFD]">
                    3. Import
                  </div>
                  <div
                    className="text-[10px] mt-0.5"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Decrypt on receiver
                  </div>
                </div>
              </div>
            </div>
          )}

          <div
            className="rounded-[24px] overflow-hidden"
            style={{
              backgroundColor: "var(--bg-sheet)",
              border: "1px solid var(--border-subtle)",
              boxShadow: "0 10px 28px rgba(15, 23, 42, 0.06)",
            }}
          >
            <button
              type="button"
              onClick={openExportSheet}
              className="w-full px-4 py-3.5 flex items-center justify-between text-left transition hover:opacity-90"
              style={{ borderBottom: "1px solid var(--border-subtle)" }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#326AFD] text-white flex items-center justify-center shrink-0">
                  <Send className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Share My Documents</div>
                  <div
                    className="text-[11px] leading-snug"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Send a locked copy of your IDs or backups to family / new phone
                  </div>
                </div>
              </div>
              <span
                className="text-base pl-2 shrink-0"
                style={{ color: "var(--text-secondary)" }}
              >
                ›
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSheet("import")}
              className="w-full px-4 py-3.5 flex items-center justify-between text-left transition hover:opacity-90"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#059669] text-white flex items-center justify-center shrink-0">
                  <Download className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Import Family File</div>
                  <div
                    className="text-[11px] leading-snug"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Open a received <code className="font-mono">.docvault</code> /{" "}
                    <code className="font-mono">.bak</code> file &amp; merge into your vault
                  </div>
                </div>
              </div>
              <span
                className="text-base pl-2 shrink-0"
                style={{ color: "var(--text-secondary)" }}
              >
                ›
              </span>
            </button>
          </div>
        </section>
      </main>

      {/* Bottom Sheets (Edit Owner / Add Member / Share / Import) */}
      {sheet && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setSheet(null);
          }}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 modal-backdrop-in"
        >
          <div
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl modal-sheet-in"
            style={{
              backgroundColor: "var(--bg-sheet)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">
                {sheet === "edit-owner"
                  ? "Edit Profile Name"
                  : sheet === "edit-member"
                  ? "Edit Family Member"
                  : sheet === "delete-member"
                  ? "Remove Family Member?"
                  : sheet === "add"
                  ? "Add Family Member"
                  : sheet === "export"
                  ? "Share My Documents (.docvault)"
                  : "Import Family File (.docvault / .bak)"}
              </h2>
              <button
                type="button"
                onClick={() => setSheet(null)}
                aria-label="Close"
                className="tap-press w-8 h-8 rounded-full flex items-center justify-center"
                style={{ backgroundColor: "var(--bg-card)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {sheet === "edit-owner" && (
              <form onSubmit={handleSaveOwnerName} className="space-y-3.5">
                <input
                  type="text"
                  autoFocus
                  required
                  value={ownerEditName}
                  onChange={(e) => setOwnerEditName(e.target.value)}
                  placeholder="Your Name"
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm font-medium focus:outline-none"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                />
                <button
                  type="submit"
                  className="tap-press w-full py-3 rounded-full text-xs font-bold"
                  style={{
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }}
                >
                  Save Name
                </button>
              </form>
            )}

            {sheet === "edit-member" && editingMember && (
              <form onSubmit={handleSaveMemberEdit} className="space-y-3.5">
                <div className="space-y-1.5">
                  <label
                    className="text-[11px] font-semibold"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Name
                  </label>
                  <input
                    type="text"
                    autoFocus
                    required
                    value={memberEditName}
                    onChange={(e) => setMemberEditName(e.target.value)}
                    placeholder="Member name"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm font-medium focus:outline-none"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-primary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  />
                </div>

                {editingMember.id !== primaryOwner?.id && (
                  <div className="space-y-1.5">
                    <label
                      className="text-[11px] font-semibold"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Relation
                    </label>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {RELATIONS.map((rel) => (
                        <button
                          key={rel}
                          type="button"
                          onClick={() => setMemberEditRelation(rel)}
                          className="px-3 py-1.5 rounded-full text-xs font-semibold transition"
                          style={
                            memberEditRelation === rel
                              ? {
                                  backgroundColor: "var(--accent-fab-bg)",
                                  color: "var(--accent-fab-icon)",
                                }
                              : {
                                  backgroundColor: "var(--bg-card)",
                                  color: "var(--text-primary)",
                                  border: "1px solid var(--border-subtle)",
                                }
                          }
                        >
                          {rel}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    className="text-[11px] font-semibold"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Avatar Color
                  </label>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    {PROFILE_COLORS.map((hex) => {
                      const active = memberEditColor === hex;
                      return (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setMemberEditColor(hex)}
                          aria-label={`Select color ${hex}`}
                          className="tap-press w-7 h-7 rounded-full transition"
                          style={{
                            backgroundColor: hex,
                            outline: active ? "2px solid var(--text-primary)" : "none",
                            outlineOffset: 2,
                          }}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    className="text-[11px] font-semibold"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Note (optional)
                  </label>
                  <input
                    type="text"
                    value={memberEditNote}
                    onChange={(e) => setMemberEditNote(e.target.value)}
                    placeholder="e.g., Wife, KA26 Scooter, Dad - Gadag"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm font-medium focus:outline-none"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-primary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  />
                </div>

                <button
                  type="submit"
                  className="tap-press w-full py-3 rounded-full text-xs font-bold"
                  style={{
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }}
                >
                  Save Changes
                </button>
              </form>
            )}

            {sheet === "delete-member" && deletingMember && (() => {
              const memberDocCount = documents.filter(
                (d) => d.profileId === deletingMember.id
              ).length;
              return (
                <div className="space-y-4">
                  <div
                    className="rounded-2xl p-3.5 text-xs leading-relaxed"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      border: "1px solid var(--border-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    Are you sure you want to remove{" "}
                    <strong style={{ color: "var(--text-primary)" }}>
                      {deletingMember.name}
                    </strong>{" "}
                    ({deletingMember.relation}) from your Family Circle?
                    {memberDocCount > 0 ? (
                      <div className="mt-2 font-semibold text-[#EF4444]">
                        {memberDocCount} saved document
                        {memberDocCount === 1 ? "" : "s"} linked to this member
                        will also be removed or unassigned.
                      </div>
                    ) : (
                      <div className="mt-1.5">
                        No documents are currently linked to this member.
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDeletingMember(null);
                        setSheet(null);
                      }}
                      className="tap-press flex-1 py-3 rounded-full text-xs font-bold"
                      style={{
                        backgroundColor: "var(--bg-card)",
                        color: "var(--text-primary)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const targetId = deletingMember.id;
                        setDeletingMember(null);
                        setSheet(null);
                        await onDeleteProfile(targetId);
                      }}
                      className="tap-press flex-1 py-3 rounded-full text-xs font-bold bg-[#EF4444] text-white"
                    >
                      Remove Member
                    </button>
                  </div>
                </div>
              );
            })()}

            {sheet === "add" && (
              <form onSubmit={handleAddMember} className="space-y-3.5">
                <input
                  type="text"
                  autoFocus
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Name (e.g., Ananya)"
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm font-medium focus:outline-none"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                />
                <div className="flex items-center gap-1.5 flex-wrap">
                  {RELATIONS.map((rel) => (
                    <button
                      key={rel}
                      type="button"
                      onClick={() => setNewRelation(rel)}
                      className="px-3 py-1.5 rounded-full text-xs font-semibold transition"
                      style={
                        newRelation === rel
                          ? {
                              backgroundColor: "var(--accent-fab-bg)",
                              color: "var(--accent-fab-icon)",
                            }
                          : {
                              backgroundColor: "var(--bg-card)",
                              color: "var(--text-primary)",
                            }
                      }
                    >
                      {rel}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  className="tap-press w-full py-3 rounded-full text-xs font-bold"
                  style={{
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }}
                >
                  Save Profile
                </button>
              </form>
            )}

            {sheet === "export" && (() => {
              const allIds = documents.map((d) => d.id);
              const selectedSet = new Set(selectedDocIds);
              const allSelected = allIds.length > 0 && selectedDocIds.length === allIds.length;
              const memberGroups = profiles
                .map((p, idx) => ({
                  profile: p,
                  color: p.color || PROFILE_COLORS[idx % PROFILE_COLORS.length],
                  docs: documents.filter((d) => d.profileId === p.id),
                }))
                .filter((g) => g.docs.length > 0);
              const touchedMembers = memberGroups.filter((g) =>
                g.docs.some((d) => selectedSet.has(d.id))
              ).length;

              return (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span
                      className="text-xs font-semibold"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {selectedDocIds.length} ID{selectedDocIds.length === 1 ? "" : "s"} selected across{" "}
                      {touchedMembers} member{touchedMembers === 1 ? "" : "s"}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedDocIds(allSelected ? [] : allIds)
                      }
                      className="tap-press px-2.5 py-1 rounded-full text-[11px] font-bold"
                      style={{
                        backgroundColor: "var(--bg-card)",
                        color: "var(--text-primary)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      {allSelected ? "Clear All" : "Select All"}
                    </button>
                  </div>

                  {/* Option A: Expandable Member & ID Checklist */}
                  <div className="space-y-2 max-h-[38dvh] overflow-y-auto pr-0.5">
                    {memberGroups.map(({ profile, color, docs: mDocs }) => {
                      const mDocIds = mDocs.map((d) => d.id);
                      const checkedCount = mDocIds.filter((id) =>
                        selectedSet.has(id)
                      ).length;
                      const memberAllOn = checkedCount === mDocIds.length;
                      const expanded = expandedExportIds.includes(profile.id);

                      return (
                        <div
                          key={profile.id}
                          className="rounded-2xl overflow-hidden"
                          style={{
                            backgroundColor: "var(--bg-card)",
                            border: "1px solid var(--border-subtle)",
                          }}
                        >
                          <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => toggleMemberSelection(mDocIds)}
                              className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                            >
                              <span
                                className="w-4.5 h-4.5 rounded-[5px] flex items-center justify-center shrink-0 border"
                                style={
                                  memberAllOn
                                    ? {
                                        backgroundColor: "var(--accent-fab-bg)",
                                        borderColor: "var(--accent-fab-bg)",
                                        color: "var(--accent-fab-icon)",
                                      }
                                    : {
                                        backgroundColor: "transparent",
                                        borderColor: "var(--border-subtle)",
                                      }
                                }
                              >
                                {memberAllOn && <Check className="w-3 h-3" />}
                              </span>
                              <span
                                className="w-7 h-7 rounded-full text-white text-[10px] font-bold flex items-center justify-center shrink-0"
                                style={{ backgroundColor: color }}
                              >
                                {getInitials(profile.name)}
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate">
                                  {profile.name}
                                </div>
                                <div
                                  className="text-[10px] truncate"
                                  style={{ color: "var(--text-secondary)" }}
                                >
                                  {profile.relation} · {checkedCount}/{mDocs.length} IDs
                                </div>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleExpandMember(profile.id)}
                              aria-label={
                                expanded
                                  ? `Collapse ${profile.name}`
                                  : `Expand ${profile.name}`
                              }
                              className="tap-press p-1.5 rounded-full shrink-0"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              {expanded ? (
                                <ChevronDown className="w-4 h-4" />
                              ) : (
                                <ChevronRight className="w-4 h-4" />
                              )}
                            </button>
                          </div>

                          {expanded && (
                            <div
                              style={{
                                borderTop: "1px solid var(--border-subtle)",
                                backgroundColor: "var(--bg-sheet)",
                              }}
                            >
                              {mDocs.map((doc, idx) => {
                                const on = selectedSet.has(doc.id);
                                return (
                                  <button
                                    key={doc.id}
                                    type="button"
                                    onClick={() => toggleDocSelection(doc.id)}
                                    className="w-full px-4 py-2 flex items-center justify-between gap-2 text-left"
                                    style={
                                      idx < mDocs.length - 1
                                        ? {
                                            borderBottom:
                                              "1px solid var(--border-subtle)",
                                          }
                                        : undefined
                                    }
                                  >
                                    <span className="text-xs font-medium truncate pl-6">
                                      {doc.title}
                                    </span>
                                    <span
                                      className="w-4 h-4 rounded-[5px] flex items-center justify-center shrink-0 border"
                                      style={
                                        on
                                          ? {
                                              backgroundColor:
                                                "var(--accent-fab-bg)",
                                              borderColor:
                                                "var(--accent-fab-bg)",
                                              color: "var(--accent-fab-icon)",
                                            }
                                          : {
                                              backgroundColor: "transparent",
                                              borderColor:
                                                "var(--border-subtle)",
                                            }
                                      }
                                    >
                                      {on && <Check className="w-2.5 h-2.5" />}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Transfer PIN for encrypted .docvault export */}
                  <div className="space-y-1">
                    <div
                      className="text-[10px] font-semibold"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Transfer Code (used only for encrypted <code>.docvault</code> file)
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={exportPass}
                        onChange={(e) => setExportPass(e.target.value)}
                        placeholder="Transfer PIN / Code"
                        className="flex-1 px-3.5 py-2 rounded-xl font-mono text-xs font-bold focus:outline-none"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          color: "var(--text-primary)",
                          border: "1px solid var(--border-subtle)",
                        }}
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard
                            .writeText(exportPass)
                            .catch(() => {});
                          onNotify("Copied transfer code");
                        }}
                        className="px-3 py-2 rounded-xl text-xs font-semibold shrink-0"
                        style={{ backgroundColor: "var(--bg-card)" }}
                      >
                        Copy
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={sharingPdf || selectedDocIds.length === 0}
                      onClick={handleShareSelectedPdf}
                      className="tap-press py-3 rounded-full text-xs font-bold disabled:opacity-50"
                      style={{
                        backgroundColor: "var(--bg-card)",
                        color: "var(--text-primary)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      {sharingPdf ? "Building..." : "Share PDF"}
                    </button>
                    <button
                      type="button"
                      disabled={exporting || selectedDocIds.length === 0}
                      onClick={handleExportTransfer}
                      className="tap-press py-3 rounded-full bg-[#326AFD] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>
                        {exporting ? "Sealing..." : "Export .docvault"}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {sheet === "import" && (
              <div className="space-y-3">
                <div
                  className="rounded-2xl p-3.5 space-y-2"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="text-xs font-bold text-[#059669]">
                    What is this used for?
                  </div>
                  <p
                    className="text-xs leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Add IDs shared by a family member or restore a manual{" "}
                    <code className="font-mono">.docvault</code> /{" "}
                    <code className="font-mono">.bak</code> backup onto this device.
                  </p>
                  <ol
                    className="text-[11px] space-y-1 pl-4 list-decimal"
                    style={{ color: "var(--text-primary)" }}
                  >
                    <li>Save or open the encrypted file you received.</li>
                    <li>Choose the file below and enter the sender&apos;s Transfer Code.</li>
                    <li>Preview the cards and merge them into your local vault.</li>
                  </ol>
                </div>
                {!importFileBytes ? (
                  <label
                    className="tap-press cursor-pointer w-full py-3 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-2"
                    style={{
                      backgroundColor: "var(--accent-fab-bg)",
                      color: "var(--accent-fab-icon)",
                    }}
                  >
                    <Download className="w-4 h-4" />
                    <span>Choose .docvault or .bak File</span>
                    <input
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleSelectImportFile(f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                ) : !importPreview ? (
                  <form onSubmit={handleDecryptPreview} className="space-y-2.5">
                    <div className="text-xs font-medium">
                      Selected: <span className="font-mono">{importFileName}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="password"
                        value={importPass}
                        onChange={(e) => setImportPass(e.target.value)}
                        placeholder="Enter sender's PIN / password"
                        autoFocus
                        className="flex-1 px-3.5 py-2.5 rounded-full text-sm font-medium focus:outline-none"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          color: "var(--text-primary)",
                          border: "1px solid var(--border-subtle)",
                        }}
                      />
                      <button
                        type="submit"
                        disabled={importBusy}
                        className="tap-press px-4 py-2.5 rounded-full bg-[#326AFD] text-white text-sm font-semibold"
                      >
                        {importBusy ? "..." : "Decrypt"}
                      </button>
                    </div>
                    {importErr && (
                      <p className="text-xs text-[#EF4444] font-medium">{importErr}</p>
                    )}
                  </form>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    <div className="font-semibold text-[#16A34A]">
                      Decrypted {importPreview.payload.documents.length} documents &amp;{" "}
                      {importPreview.imageCount} images!
                    </div>
                    {importPreview.payload.profiles.length > 1 ? (
                      <div
                        className="rounded-xl p-3 space-y-1.5"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          border: "1px solid var(--border-subtle)",
                        }}
                      >
                        <div className="font-bold text-[11px]">
                          Members will be kept separate:
                        </div>
                        {importPreview.payload.profiles.map((p) => {
                          const cnt = importPreview.payload.documents.filter(
                            (d) => d.profileId === p.id
                          ).length;
                          return (
                            <div
                              key={p.id}
                              className="flex items-center justify-between text-[11px]"
                            >
                              <span className="font-semibold">
                                {p.name}{" "}
                                <span style={{ color: "var(--text-secondary)" }}>
                                  ({p.relation})
                                </span>
                              </span>
                              <span style={{ color: "var(--text-secondary)" }}>
                                {cnt} ID{cnt === 1 ? "" : "s"}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={importTargetProfileName}
                        onChange={(e) => setImportTargetProfileName(e.target.value)}
                        placeholder="Target profile name"
                        className="w-full px-3.5 py-2.5 rounded-xl font-semibold focus:outline-none"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          color: "var(--text-primary)",
                          border: "1px solid var(--border-subtle)",
                        }}
                      />
                    )}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setImportFileBytes(null);
                          setImportPreview(null);
                          setImportPass("");
                        }}
                        className="flex-1 py-2.5 rounded-full font-semibold"
                        style={{ backgroundColor: "var(--bg-card)" }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={importBusy}
                        onClick={handleConfirmImport}
                        className="flex-1 py-2.5 rounded-full font-semibold"
                        style={{
                          backgroundColor: "var(--accent-fab-bg)",
                          color: "var(--accent-fab-icon)",
                        }}
                      >
                        {importBusy ? "Saving..." : "Import Into Vault"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

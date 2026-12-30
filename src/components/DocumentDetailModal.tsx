"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Maximize2,
  Pencil,
  Plus,
  RotateCcw,
  Share2,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { ExtractedField, FamilyProfile, VaultDocument } from "@/types/vault";
import { PdfViewerModal } from "@/components/PdfViewerModal";
import { SpatialCardArt } from "@/components/SpatialCardArt";
import {
  AADHAAR_GENDER_OPTIONS,
  deriveMaskedNumber,
  DL_BLOOD_GROUP_OPTIONS,
  DL_COV_OPTIONS,
  formatDocDisplayNumber,
  INSURANCE_COVERAGE_OPTIONS,
  normalizeBloodGroup,
  normalizeCoverageType,
  normalizeGender,
  parseDlCovTokens,
} from "@/lib/doc-parsers";
import { detectDateFieldMode, SmartDateInput } from "@/components/SmartDateInput";
import { compressImageForVault } from "@/lib/image-preprocess";
import { buildSafeSharePdf, shareOrDownloadFile } from "@/lib/pdf-share";
import {
  findLinkedInsuranceForRc,
  findLinkedPucForRc,
  findLinkedRcForInsurance,
  findLinkedRcForPuc,
} from "@/lib/vault-db";

interface DocumentDetailModalProps {
  doc: VaultDocument;
  allDocuments?: VaultDocument[];
  profiles?: FamilyProfile[];
  profileName?: string;
  initialReveal?: boolean;
  vaultKey: CryptoKey;
  loadImage: (
    key: CryptoKey,
    docId: string,
    side: "front" | "back" | "pdf"
  ) => Promise<Blob | null>;
  onAddBackScan: (doc: VaultDocument, backBlob: Blob) => Promise<void>;
  onUpdateDoc: (updated: VaultDocument) => Promise<void>;
  onSelectDoc?: (doc: VaultDocument) => void;
  onOpenScanner?: () => void;
  onDelete: (docId: string) => Promise<void>;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

function isCvvField(field: ExtractedField): boolean {
  return field.key.toLowerCase() === "cvv" || /\bcvv|cvc\b/i.test(field.label);
}

function buildBankMinimalSlipText(doc: VaultDocument): string {
  const getVal = (key: string) =>
    doc.fields.find((f) => f.key === key)?.value?.trim() || "";
  const bankName = getVal("bank_name") || doc.issuer || doc.title || "Bank Account";
  const holder = doc.holderName?.trim() || getVal("holder_name");
  const accountNo = doc.primaryNumber?.trim() || doc.maskedNumber?.trim();
  const ifsc = getVal("ifsc");
  const accType = getVal("account_type") || "Savings";
  const branch = getVal("branch");

  const lines: string[] = [`🏦 *${bankName}*`, `_Bank Account Details_`, ""];
  if (holder) lines.push(`*Holder:* ${holder}`);
  if (accountNo) lines.push(`*A/C No:* ${accountNo}`);
  if (ifsc) lines.push(`*IFSC:* ${ifsc}`);
  lines.push("");
  if (accType) lines.push(`• *Type:* ${accType}`);
  if (branch) lines.push(`• *Branch:* ${branch}`);
  return lines.join("\n").trim();
}

export function DocumentDetailModal({
  doc,
  allDocuments = [],
  profiles = [],
  profileName,
  initialReveal = false,
  vaultKey,
  loadImage,
  onAddBackScan,
  onUpdateDoc,
  onSelectDoc,
  onOpenScanner,
  onDelete,
  onClose,
  onNotify,
}: DocumentDetailModalProps) {
  const [closing, setClosing] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingDoc, setDeletingDoc] = useState(false);
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [showPucLinkPicker, setShowPucLinkPicker] = useState(false);
  const [pendingLinkConfirm, setPendingLinkConfirm] = useState<{
    candidate: VaultDocument;
    existingPartner?: VaultDocument | null;
    switchedFromRc?: VaultDocument | null;
    kind: "insurance" | "puc" | "rc";
  } | null>(null);
  const isPuc =
    doc.type === "other" &&
    doc.category === "vehicle" &&
    (doc.badge?.toUpperCase() === "PUC" || /\bPUC\b/i.test(doc.title));
  const linkedInsurance =
    doc.type === "rc" ? findLinkedInsuranceForRc(doc, allDocuments) : null;
  const linkedPuc =
    doc.type === "rc" ? findLinkedPucForRc(doc, allDocuments) : null;
  const linkedRc =
    doc.type === "insurance"
      ? findLinkedRcForInsurance(doc, allDocuments)
      : isPuc
      ? findLinkedRcForPuc(doc, allDocuments)
      : null;

  const [frontBlob, setFrontBlob] = useState<Blob | null>(null);
  const [backBlob, setBackBlob] = useState<Blob | null>(null);
  const [viewingPdfBlob, setViewingPdfBlob] = useState<Blob | null>(null);
  const [frontUrl, setFrontUrl] = useState<string | null>(null);
  const [backUrl, setBackUrl] = useState<string | null>(null);

  // Fullscreen zoomable photo viewer state
  const [lightboxSide, setLightboxSide] = useState<"front" | "back" | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const lastTapRef = useRef<number>(0);
  const [gestureActive, setGestureActive] = useState(false);

  // Reveal & CVV specific toggle
  const [revealed, setRevealed] = useState(initialReveal);
  const [cvvRevealed, setCvvRevealed] = useState(false);

  // Share state
  const [sharing, setSharing] = useState(false);

  // Edit mode state
  const [editing, setEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editProfileId, setEditProfileId] = useState(doc.profileId);
  const [editTitle, setEditTitle] = useState(doc.title);
  const [editHolder, setEditHolder] = useState(doc.holderName);
  const [editIssuer, setEditIssuer] = useState(doc.issuer);
  const [editPrimary, setEditPrimary] = useState(doc.primaryNumber);
  const [editExpiry, setEditExpiry] = useState(doc.expiryDate || "");
  const [editBadge, setEditBadge] = useState(doc.badge);
  const [editStatus, setEditStatus] = useState(doc.statusLabel);
  const [editFields, setEditFields] = useState<ExtractedField[]>(doc.fields);

  useEffect(() => {
    setEditProfileId(doc.profileId);
    setEditTitle(doc.title);
    setEditHolder(doc.holderName);
    setEditIssuer(doc.issuer);
    setEditPrimary(doc.primaryNumber);
    setEditExpiry(doc.expiryDate || "");
    setEditBadge(doc.badge);
    setEditStatus(doc.statusLabel);
    setEditFields(doc.fields);
    setCvvRevealed(false);
  }, [doc]);

  useEffect(() => {
    let active = true;
    let fUrl: string | null = null;
    let bUrl: string | null = null;

    async function load() {
      if (doc.hasFrontImage) {
        const fb = await loadImage(vaultKey, doc.id, "front");
        if (active && fb) {
          setFrontBlob(fb);
          fUrl = URL.createObjectURL(fb);
          setFrontUrl(fUrl);
        }
      }
      if (doc.hasBackImage) {
        const bb = await loadImage(vaultKey, doc.id, "back");
        if (active && bb) {
          setBackBlob(bb);
          bUrl = URL.createObjectURL(bb);
          setBackUrl(bUrl);
        }
      }
    }

    load();
    return () => {
      active = false;
      if (fUrl) URL.revokeObjectURL(fUrl);
      if (bUrl) URL.revokeObjectURL(bUrl);
    };
  }, [doc.id, doc.hasFrontImage, doc.hasBackImage, vaultKey, loadImage]);

  function handleSmoothClose() {
    if (closing) return;
    setClosing(true);
    setTimeout(() => {
      onClose();
    }, 180);
  }

  function openLightbox(side: "front" | "back") {
    setLightboxSide(side);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  function adjustZoom(nextZoom: number) {
    const clamped = Math.max(0.75, Math.min(4, Number(nextZoom.toFixed(2))));
    setZoom(clamped);
    if (clamped <= 1) setPan({ x: 0, y: 0 });
  }

  async function copyField(val: string, label: string) {
    try {
      await navigator.clipboard.writeText(val);
      onNotify(`Copied ${label}`);
    } catch {
      onNotify("Copy failed");
    }
  }

  async function handleShareBankText() {
    const text = buildBankMinimalSlipText(doc);
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `${doc.title} — Bank Details`,
          text,
        });
        return;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
      }
    }
    await copyField(text, "Bank details for WhatsApp");
    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");
  }

  async function handleShare(mode: "pdf" | "image" = "pdf") {
    if (doc.type === "bank") {
      await handleShareBankText();
      return;
    }
    setSharing(true);
    try {
      if (mode === "pdf" || (!frontBlob && !backBlob)) {
        if (!frontBlob && !backBlob && doc.hasPdfAttachment) {
          const attached = await loadImage(vaultKey, doc.id, "pdf");
          if (attached) {
            const safeName = `${doc.title.replace(/\s+/g, "_")}.pdf`;
            const res = await shareOrDownloadFile(attached, safeName, doc.title);
            onNotify(res === "shared" ? "Shared PDF" : "Downloaded PDF");
            return;
          }
        }
        const pdfBlob = await buildSafeSharePdf(
          [{ doc, frontBlob, backBlob }],
          { imagesOnly: true }
        );
        const safeName = `${doc.title.replace(/\s+/g, "_")}.pdf`;
        const res = await shareOrDownloadFile(pdfBlob, safeName, doc.title);
        onNotify(res === "shared" ? "Shared PDF" : "Downloaded PDF");
      } else {
        const target =
          lightboxSide === "back"
            ? backBlob || frontBlob
            : frontBlob || backBlob;
        if (!target) return;
        const suffix = lightboxSide ? `_${lightboxSide}` : "";
        const safeName = `${doc.title.replace(/\s+/g, "_")}${suffix}.jpg`;
        const res = await shareOrDownloadFile(target, safeName, doc.title);
        onNotify(res === "shared" ? "Shared image" : "Downloaded image");
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        onNotify("Could not open share sheet — try again.");
      }
    } finally {
      setSharing(false);
    }
  }

  async function handleAttachBack(file: File) {
    const compressed = await compressImageForVault(file, 1600, 0.85);
    await onAddBackScan(doc, compressed);
    setBackBlob(compressed);
    if (backUrl) URL.revokeObjectURL(backUrl);
    setBackUrl(URL.createObjectURL(compressed));
    onNotify("Saved encrypted Back scan");
  }

  function appendPresetField(preset: {
    key: string;
    label: string;
    sensitive?: boolean;
    maskedValue?: string;
  }) {
    const exists = editFields.some(
      (f) => f.key.toLowerCase() === preset.key.toLowerCase()
    );
    if (exists) {
      onNotify(`${preset.label} is already listed`);
      return;
    }
    setEditFields([
      ...editFields,
      {
        key: preset.key,
        label: preset.label,
        value: "",
        maskedValue: preset.maskedValue,
        sensitive: preset.sensitive,
        confidence: "checksum_ok",
      },
    ]);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    setSavingEdit(true);
    try {
      const cleanPrimary = formatDocDisplayNumber(doc.type, editPrimary).trim();
      const masked = deriveMaskedNumber(doc.type, cleanPrimary) || cleanPrimary;

      let nextFields = editFields
        .map((f) => {
          const cvv = isCvvField(f);
          return {
            ...f,
            label: f.label.trim(),
            value: f.value.trim(),
            sensitive: f.sensitive || cvv,
            maskedValue: cvv ? "•••" : f.maskedValue,
          };
        })
        .filter((f) => f.label);

      // Keep expiry field synced if edited
      if (editExpiry.trim()) {
        const expIdx = nextFields.findIndex((f) =>
          ["expiry", "valid_till"].includes(f.key)
        );
        if (expIdx >= 0) {
          nextFields[expIdx] = {
            ...nextFields[expIdx],
            value: editExpiry.trim(),
          };
        }
      }

      // Sync primary number field if present
      if (cleanPrimary && nextFields.length > 0 && nextFields[0].sensitive && !isCvvField(nextFields[0])) {
        nextFields[0] = {
          ...nextFields[0],
          value: cleanPrimary,
          maskedValue: masked,
        };
      }

      const updated: VaultDocument = {
        ...doc,
        profileId: editProfileId,
        title: editTitle.trim() || doc.title,
        holderName: editHolder.trim() || doc.holderName,
        issuer: editIssuer.trim() || doc.issuer,
        primaryNumber: cleanPrimary,
        maskedNumber: masked,
        expiryDate: editExpiry.trim() || undefined,
        badge: editBadge.trim() || doc.badge,
        statusLabel: editStatus.trim() || doc.statusLabel,
        fields: nextFields,
        updatedAt: Date.now(),
      };

      await onUpdateDoc(updated);
      setEditing(false);
      onNotify(`Updated ${updated.title}`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not save changes"
      );
    } finally {
      setSavingEdit(false);
    }
  }

  const lightboxUrl =
    lightboxSide === "front" ? frontUrl : lightboxSide === "back" ? backUrl : null;

  return (
    <>
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) handleSmoothClose();
        }}
        className={`fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 ${
          closing ? "modal-backdrop-out" : "modal-backdrop-in"
        }`}
      >
        <div
          className={`w-full max-w-md rounded-t-[32px] sm:rounded-[32px] max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl ${
            closing ? "modal-sheet-out" : "modal-sheet-in"
          }`}
          style={{
            backgroundColor: "var(--bg-sheet)",
            color: "var(--text-primary)",
          }}
        >
          {/* Sheet Header */}
          <div
            className="px-5 pt-5 pb-3 flex items-center justify-between gap-2"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            <div className="min-w-0">
              <h2 className="text-lg font-bold leading-tight truncate">
                {editing ? `Edit ${doc.title}` : doc.title}
              </h2>
              <p
                className="text-xs mt-0.5 truncate"
                style={{ color: "var(--text-secondary)" }}
              >
                {profileName ? `${profileName} • ` : ""}
                {doc.badge} • {doc.statusLabel}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                aria-label={editing ? "Cancel edit" : "Edit document"}
                title={editing ? "Cancel edit" : "Edit details"}
                className="tap-press w-9 h-9 rounded-full flex items-center justify-center transition"
                style={
                  editing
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
                <Pencil className="w-4 h-4" />
              </button>
              {!editing && (
                <button
                  type="button"
                  onClick={() => void handleShare("pdf")}
                  disabled={sharing}
                  aria-label="Share"
                  className="tap-press w-9 h-9 rounded-full flex items-center justify-center"
                  style={{
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }}
                >
                  <Share2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={handleSmoothClose}
                aria-label="Close"
                className="tap-press w-9 h-9 rounded-full flex items-center justify-center"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {editing ? (
            /* INLINE EDIT MODE */
            <form onSubmit={handleSaveEdit} className="flex-1 flex flex-col overflow-hidden">
              <div className="p-5 overflow-y-auto overflow-x-hidden space-y-3.5">
                {profiles.length > 1 && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold block" style={{ color: "var(--text-secondary)" }}>
                      Assigned Member / Transfer to
                    </label>
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      {profiles.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setEditProfileId(p.id)}
                          className="px-3 py-1.5 rounded-full text-xs font-semibold shrink-0"
                          style={
                            editProfileId === p.id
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
                          {p.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-semibold block mb-1" style={{ color: "var(--text-secondary)" }}>
                      {doc.type === "rc" ? "Vehicle / Model Name" : "Title"}
                    </label>
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl text-sm font-semibold"
                      style={{ backgroundColor: "var(--bg-card)", color: "var(--text-primary)" }}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold block mb-1" style={{ color: "var(--text-secondary)" }}>
                      {doc.type === "rc" ? "Owner Name" : "Holder Name"}
                    </label>
                    <input
                      type="text"
                      value={editHolder}
                      onChange={(e) => setEditHolder(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl text-sm font-semibold"
                      style={{ backgroundColor: "var(--bg-card)", color: "var(--text-primary)" }}
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold block mb-1" style={{ color: "var(--text-secondary)" }}>
                    Primary Number
                  </label>
                  <input
                    type="text"
                    value={editPrimary}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditPrimary(val);
                      if (
                        editFields.length > 0 &&
                        editFields[0].sensitive &&
                        !isCvvField(editFields[0])
                      ) {
                        const next = [...editFields];
                        next[0] = { ...next[0], value: val };
                        setEditFields(next);
                      }
                    }}
                    className="w-full px-3 py-2.5 rounded-xl font-mono text-base font-bold"
                    style={{ backgroundColor: "var(--bg-card)", color: "var(--text-primary)" }}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-xs font-semibold block mb-1" style={{ color: "var(--text-secondary)" }}>
                      Expiry
                    </label>
                    <SmartDateInput
                      mode={doc.type === "card" ? "mmyy" : "full"}
                      value={editExpiry}
                      onChange={setEditExpiry}
                      className="w-full px-2.5 py-2 rounded-xl text-xs font-semibold focus:outline-none"
                      style={{ backgroundColor: "var(--bg-card)", color: "var(--text-primary)" }}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold block mb-1" style={{ color: "var(--text-secondary)" }}>
                      Badge
                    </label>
                    <input
                      type="text"
                      value={editBadge}
                      onChange={(e) => setEditBadge(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-xl text-xs font-semibold"
                      style={{ backgroundColor: "var(--bg-card)", color: "var(--text-primary)" }}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold block mb-1" style={{ color: "var(--text-secondary)" }}>
                      Status
                    </label>
                    <input
                      type="text"
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-xl text-xs font-semibold"
                      style={{ backgroundColor: "var(--bg-card)", color: "var(--text-primary)" }}
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold block mb-1" style={{ color: "var(--text-secondary)" }}>
                    Issuer
                  </label>
                  <input
                    type="text"
                    value={editIssuer}
                    onChange={(e) => setEditIssuer(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl text-xs font-medium"
                    style={{ backgroundColor: "var(--bg-card)", color: "var(--text-primary)" }}
                  />
                </div>

                {/* Editable Fields */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
                      Fields
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {doc.type === "card" && (
                        <button
                          type="button"
                          onClick={() =>
                            appendPresetField({
                              key: "cvv",
                              label: "CVV",
                              sensitive: true,
                              maskedValue: "•••",
                            })
                          }
                          className="px-2.5 py-1 rounded-full text-xs font-semibold"
                          style={{ backgroundColor: "var(--bg-card)" }}
                        >
                          + CVV
                        </button>
                      )}
                      {doc.type === "bank" && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              appendPresetField({
                                key: "ifsc",
                                label: "IFSC Code",
                              })
                            }
                            className="px-2.5 py-1 rounded-full text-xs font-semibold"
                            style={{ backgroundColor: "var(--bg-card)" }}
                          >
                            + IFSC
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              appendPresetField({
                                key: "branch",
                                label: "Branch",
                              })
                            }
                            className="px-2.5 py-1 rounded-full text-xs font-semibold"
                            style={{ backgroundColor: "var(--bg-card)" }}
                          >
                            + Branch
                          </button>
                        </>
                      )}
                      {doc.type === "passport" && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              appendPresetField({
                                key: "issue_date",
                                label: "Date of Issue",
                              })
                            }
                            className="px-2.5 py-1 rounded-full text-xs font-semibold"
                            style={{ backgroundColor: "var(--bg-card)" }}
                          >
                            + Issue Date
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              appendPresetField({
                                key: "dob",
                                label: "Date of Birth",
                              })
                            }
                            className="px-2.5 py-1 rounded-full text-xs font-semibold"
                            style={{ backgroundColor: "var(--bg-card)" }}
                          >
                            + DOB
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setEditFields([
                            ...editFields,
                            {
                              key: `custom_${Date.now()}`,
                              label: "Custom Field",
                              value: "",
                            },
                          ])
                        }
                        className="px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1"
                        style={{ backgroundColor: "var(--bg-card)" }}
                      >
                        <Plus className="w-3 h-3" /> Field
                      </button>
                    </div>
                  </div>

                  {editFields.map((field, idx) => (
                    <div
                      key={`${field.key}-${idx}`}
                      className="rounded-2xl p-2.5 space-y-1.5"
                      style={{ backgroundColor: "var(--bg-card)" }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          value={field.label}
                          onChange={(e) => {
                            const next = [...editFields];
                            next[idx] = { ...field, label: e.target.value };
                            setEditFields(next);
                          }}
                          className="text-xs font-semibold bg-transparent outline-none flex-1"
                          style={{ color: "var(--text-secondary)" }}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setEditFields(editFields.filter((_, i) => i !== idx))
                          }
                          className="text-xs font-semibold text-[#DC2626] px-1.5"
                        >
                          Remove
                        </button>
                      </div>
                      {(() => {
                        const dateMode = detectDateFieldMode(
                          field.key,
                          field.label,
                          doc.type
                        );
                        const handleFieldChange = (val: string) => {
                          const next = [...editFields];
                          next[idx] = { ...field, value: val };
                          setEditFields(next);
                          if (
                            idx === 0 &&
                            field.sensitive &&
                            !isCvvField(field)
                          ) {
                            setEditPrimary(val);
                          }
                          if (
                            field.key === "expiry" ||
                            field.key === "valid_till" ||
                            field.key === "valid_upto"
                          ) {
                            setEditExpiry(val);
                          }
                        };
                        return doc.type === "dl" && field.key === "cov" ? (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {DL_COV_OPTIONS.map((covOpt) => {
                              const selectedList = parseDlCovTokens(field.value);
                              const active = selectedList.includes(covOpt);
                              return (
                                <button
                                  key={covOpt}
                                  type="button"
                                  onClick={() => {
                                    const nextList = active
                                      ? selectedList.filter((s) => s !== covOpt)
                                      : [...selectedList, covOpt];
                                    const joined = nextList.join(" / ");
                                    handleFieldChange(joined);
                                    setEditBadge(joined || "DL");
                                  }}
                                  className="tap-press px-3 py-1.5 rounded-xl text-xs font-bold transition"
                                  style={
                                    active
                                      ? { backgroundColor: "#326AFD", color: "#FFFFFF" }
                                      : {
                                          backgroundColor: "var(--bg-sheet)",
                                          color: "var(--text-primary)",
                                          border: "1px solid var(--border-subtle)",
                                        }
                                  }
                                >
                                  {covOpt}
                                </button>
                              );
                            })}
                          </div>
                        ) : doc.type === "dl" && field.key === "blood_group" ? (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {DL_BLOOD_GROUP_OPTIONS.map((bgOpt) => {
                              const active =
                                normalizeBloodGroup(field.value) === bgOpt;
                              return (
                                <button
                                  key={bgOpt}
                                  type="button"
                                  onClick={() =>
                                    handleFieldChange(active ? "" : bgOpt)
                                  }
                                  className="tap-press px-2.5 py-1.5 rounded-xl text-xs font-bold transition"
                                  style={
                                    active
                                      ? { backgroundColor: "#326AFD", color: "#FFFFFF" }
                                      : {
                                          backgroundColor: "var(--bg-sheet)",
                                          color: "var(--text-primary)",
                                          border: "1px solid var(--border-subtle)",
                                        }
                                  }
                                >
                                  {bgOpt}
                                </button>
                              );
                            })}
                          </div>
                        ) : doc.type === "aadhaar" && field.key === "gender" ? (
                          <div className="grid grid-cols-3 gap-2 pt-0.5">
                            {AADHAAR_GENDER_OPTIONS.map((gOpt) => {
                              const active =
                                normalizeGender(field.value).toLowerCase() ===
                                gOpt.toLowerCase();
                              return (
                                <button
                                  key={gOpt}
                                  type="button"
                                  onClick={() => handleFieldChange(gOpt)}
                                  className="tap-press py-2 rounded-xl text-xs font-bold transition"
                                  style={
                                    active
                                      ? { backgroundColor: "#326AFD", color: "#FFFFFF" }
                                      : {
                                          backgroundColor: "var(--bg-sheet)",
                                          color: "var(--text-primary)",
                                          border: "1px solid var(--border-subtle)",
                                        }
                                  }
                                >
                                  {gOpt}
                                </button>
                              );
                            })}
                          </div>
                        ) : doc.type === "insurance" &&
                          field.key === "coverage_type" ? (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {INSURANCE_COVERAGE_OPTIONS.map((covOpt) => {
                              const active =
                                normalizeCoverageType(field.value).toLowerCase() ===
                                covOpt.toLowerCase();
                              return (
                                <button
                                  key={covOpt}
                                  type="button"
                                  onClick={() => {
                                    handleFieldChange(covOpt);
                                    setEditBadge(covOpt);
                                  }}
                                  className="tap-press px-3 py-1.5 rounded-xl text-xs font-bold transition"
                                  style={
                                    active
                                      ? { backgroundColor: "#059669", color: "#FFFFFF" }
                                      : {
                                          backgroundColor: "var(--bg-sheet)",
                                          color: "var(--text-primary)",
                                          border: "1px solid var(--border-subtle)",
                                        }
                                  }
                                >
                                  {covOpt}
                                </button>
                              );
                            })}
                          </div>
                        ) : dateMode ? (
                          <SmartDateInput
                            mode={dateMode}
                            value={field.value}
                            onChange={handleFieldChange}
                            className="w-full px-2.5 py-2 rounded-xl text-sm font-medium focus:outline-none"
                            style={{
                              backgroundColor: "var(--bg-sheet)",
                              color: "var(--text-primary)",
                            }}
                          />
                        ) : (
                          <input
                            type="text"
                            placeholder={`Enter ${field.label}`}
                            value={field.value}
                            onChange={(e) => handleFieldChange(e.target.value)}
                            className="w-full px-2.5 py-2 rounded-xl text-sm font-medium"
                            style={{
                              backgroundColor: "var(--bg-sheet)",
                              color: "var(--text-primary)",
                            }}
                          />
                        );
                      })()}
                    </div>
                  ))}
                </div>
              </div>

              <div
                className="px-5 py-4 grid grid-cols-2 gap-2.5"
                style={{ borderTop: "1px solid var(--border-subtle)" }}
              >
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="tap-press py-3 rounded-full text-sm font-semibold"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    color: "var(--text-primary)",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="tap-press py-3 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                  style={{
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }}
                >
                  <Check className="w-4 h-4" />
                  <span>{savingEdit ? "Saving..." : "Save Changes"}</span>
                </button>
              </div>
            </form>
          ) : (
            /* VIEW MODE */
            <>
              <div className="p-5 overflow-y-auto overflow-x-hidden space-y-4">
                {/* Card Hero */}
                <div className="flex justify-center">
                  <div
                    key={revealed ? "card-rev" : "card-mask"}
                    className="w-full max-w-[332px] h-[192px] rounded-[20px] vault-blur-reveal"
                    style={{ boxShadow: "var(--card-shadow)" }}
                  >
                    <SpatialCardArt
                      doc={doc}
                      revealed={revealed}
                      profileName={profileName}
                      cvvRevealed={cvvRevealed}
                      onToggleCvv={() => setCvvRevealed((v) => !v)}
                      linkedInsurance={linkedInsurance}
                      linkedPuc={linkedPuc}
                    />
                  </div>
                </div>

                {/* Linked Vehicle RC <-> Insurance / PUC Card + Manual Link Picker */}
                {(doc.type === "rc" || doc.type === "insurance" || isPuc) && (() => {
                  const partner = doc.type === "rc" ? linkedInsurance : linkedRc;
                  const targetType = doc.type === "rc" ? "insurance" : "rc";
                  const candidates = allDocuments.filter((d) => d.type === targetType);
                  const partnerLabel =
                    doc.type === "rc" ? "Linked Insurance" : "Linked Vehicle RC";
                  const emptyLabel =
                    doc.type === "rc"
                      ? "No Insurance linked to this RC"
                      : "No Vehicle RC linked yet";

                  const applyManualLink = async (
                    cand: VaultDocument,
                    replaceOldDoc?: VaultDocument
                  ) => {
                    if (doc.type === "rc") {
                      await onUpdateDoc({
                        ...cand,
                        linkedDocId: doc.id,
                        updatedAt: Date.now(),
                      });
                    } else {
                      await onUpdateDoc({
                        ...doc,
                        linkedDocId: cand.id,
                        updatedAt: Date.now(),
                      });
                    }
                    if (replaceOldDoc) {
                      await onDelete(replaceOldDoc.id);
                    }
                    setPendingLinkConfirm(null);
                    setShowLinkPicker(false);
                    setShowPucLinkPicker(false);
                    onNotify(
                      replaceOldDoc
                        ? `Linked to ${cand.title} & replaced old ${isPuc ? "PUC" : "Insurance"}`
                        : `Linked to ${cand.title}`
                    );
                  };

                  return (
                    <div className="space-y-2">
                      <div
                        className="rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2"
                        style={
                          partner
                            ? {
                                backgroundColor: "rgba(16, 185, 129, 0.10)",
                                border: "1px solid rgba(16, 185, 129, 0.30)",
                              }
                            : {
                                backgroundColor: "var(--bg-card)",
                                border: "1px dashed var(--border-subtle)",
                              }
                        }
                      >
                        <button
                          type="button"
                          disabled={!partner || !onSelectDoc}
                          onClick={() => partner && onSelectDoc?.(partner)}
                          className="min-w-0 text-left flex-1 disabled:cursor-default"
                        >
                          {doc.type === "rc" && partner ? (
                            <>
                              <div
                                className="text-[11px] font-bold truncate"
                                style={{ color: "#10B981" }}
                              >
                                {partner.fields.find((f) => f.key === "insurer")?.value ||
                                  partner.issuer ||
                                  "Linked Insurance"}
                              </div>
                              <div className="text-xs font-semibold truncate mt-0.5">
                                Valid till: {partner.expiryDate || "Check"}
                              </div>
                            </>
                          ) : (
                            <>
                              <div
                                className="text-[11px] font-bold"
                                style={{
                                  color: partner ? "#10B981" : "var(--text-secondary)",
                                }}
                              >
                                {partner ? partnerLabel : emptyLabel}
                              </div>
                              <div className="text-xs font-semibold truncate mt-0.5">
                                {partner
                                  ? `${partner.title} • ${partner.expiryDate || partner.primaryNumber}`
                                  : candidates.length > 0
                                  ? `Tap Link to connect an existing ${targetType === "rc" ? "RC" : "policy"}`
                                  : `No ${targetType === "rc" ? "Vehicle RC" : "Insurance"} in Vault — scan to link`}
                              </div>
                            </>
                          )}
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {partner && onSelectDoc && (
                            <button
                              type="button"
                              onClick={() => onSelectDoc(partner)}
                              className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold"
                            >
                              Open →
                            </button>
                          )}
                          {candidates.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => setShowLinkPicker((s) => !s)}
                              className="px-2.5 py-1 rounded-full text-[11px] font-semibold"
                              style={{
                                backgroundColor: "var(--bg-thumb)",
                                color: "var(--text-primary)",
                                border: "1px solid var(--border-subtle)",
                              }}
                            >
                              {partner ? "Change" : targetType === "rc" ? "Link RC" : "Link Policy"}
                            </button>
                          ) : (
                            onOpenScanner && (
                              <button
                                type="button"
                                onClick={onOpenScanner}
                                className="px-2.5 py-1 rounded-full text-[11px] font-bold"
                                style={{
                                  backgroundColor: "var(--accent-fab-bg)",
                                  color: "var(--accent-fab-icon)",
                                }}
                              >
                                {targetType === "rc" ? "Scan RC" : "Scan Insurance"}
                              </button>
                            )
                          )}
                        </div>
                      </div>

                      {showLinkPicker && candidates.length > 0 && (
                        <div
                          className="rounded-2xl p-3 space-y-2"
                          style={{
                            backgroundColor: "var(--bg-card)",
                            border: "1px solid var(--border-subtle)",
                          }}
                        >
                          <div
                            className="text-[11px] font-bold uppercase tracking-wider"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            Select {targetType === "rc" ? "Vehicle RC" : "Insurance Policy"}
                          </div>
                          <div className="flex flex-col gap-1.5">
                            {candidates.map((cand) => {
                              const isLinked = partner?.id === cand.id;
                              const insProvider =
                                cand.fields.find((f) => f.key === "insurer")?.value ||
                                cand.issuer ||
                                cand.title;
                              return (
                                <button
                                  key={cand.id}
                                  type="button"
                                  onClick={() => {
                                    let existingPartner: VaultDocument | null = null;
                                    let switchedFromRc: VaultDocument | null = null;
                                    if (doc.type === "insurance") {
                                      existingPartner = findLinkedInsuranceForRc(
                                        cand,
                                        allDocuments
                                      );
                                    } else if (isPuc) {
                                      existingPartner = findLinkedPucForRc(
                                        cand,
                                        allDocuments
                                      );
                                    } else if (doc.type === "rc") {
                                      existingPartner = linkedInsurance;
                                      const prevRc = findLinkedRcForInsurance(
                                        cand,
                                        allDocuments
                                      );
                                      if (prevRc && prevRc.id !== doc.id) {
                                        switchedFromRc = prevRc;
                                      }
                                    }

                                    setPendingLinkConfirm({
                                      candidate: cand,
                                      existingPartner:
                                        existingPartner && existingPartner.id !== doc.id
                                          ? existingPartner
                                          : null,
                                      switchedFromRc,
                                      kind: targetType === "rc" ? "rc" : "insurance",
                                    });
                                  }}
                                  className="px-3 py-2 rounded-xl flex items-center justify-between text-xs font-semibold text-left"
                                  style={
                                    isLinked
                                      ? {
                                          backgroundColor: "rgba(16,185,129,0.16)",
                                          border: "1px solid rgba(16,185,129,0.4)",
                                          color: "#10B981",
                                        }
                                      : {
                                          backgroundColor: "var(--bg-sheet)",
                                          border: "1px solid var(--border-subtle)",
                                        }
                                  }
                                >
                                  <span className="truncate">
                                    {targetType === "insurance" ? insProvider : cand.title}
                                  </span>
                                  <span className="font-mono text-[11px] opacity-80 shrink-0 ml-2">
                                    {targetType === "insurance"
                                      ? cand.expiryDate
                                        ? `Exp: ${cand.expiryDate}`
                                        : "No expiry"
                                      : cand.primaryNumber || cand.expiryDate || ""}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      {doc.type === "rc" && (() => {
                        const pucCandidates = allDocuments.filter(
                          (d) =>
                            d.type === "other" &&
                            d.category === "vehicle" &&
                            (d.badge?.toUpperCase() === "PUC" || /\bPUC\b/i.test(d.title))
                        );
                        return (
                          <>
                            <div
                              className="rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2"
                              style={
                                linkedPuc
                                  ? {
                                      backgroundColor: "rgba(16, 185, 129, 0.10)",
                                      border: "1px solid rgba(16, 185, 129, 0.30)",
                                    }
                                  : {
                                      backgroundColor: "var(--bg-card)",
                                      border: "1px dashed var(--border-subtle)",
                                    }
                              }
                            >
                              <button
                                type="button"
                                disabled={!linkedPuc || !onSelectDoc}
                                onClick={() => linkedPuc && onSelectDoc?.(linkedPuc)}
                                className="min-w-0 text-left flex-1 disabled:cursor-default"
                              >
                                <div
                                  className="text-[11px] font-bold"
                                  style={{
                                    color: linkedPuc ? "#10B981" : "var(--text-secondary)",
                                  }}
                                >
                                  {linkedPuc ? "Linked PUC" : "No PUC linked to this RC"}
                                </div>
                                <div className="text-xs font-semibold truncate mt-0.5">
                                  {linkedPuc
                                    ? `Valid upto: ${linkedPuc.expiryDate || "Check"}`
                                    : pucCandidates.length > 0
                                    ? "Tap Link PUC to connect an existing PUC"
                                    : "No PUC found in Vault — scan to link"}
                                </div>
                              </button>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {linkedPuc && onSelectDoc && (
                                  <button
                                    type="button"
                                    onClick={() => onSelectDoc(linkedPuc)}
                                    className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold"
                                  >
                                    Open →
                                  </button>
                                )}
                                {pucCandidates.length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => setShowPucLinkPicker((s) => !s)}
                                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold"
                                    style={{
                                      backgroundColor: "var(--bg-thumb)",
                                      color: "var(--text-primary)",
                                      border: "1px solid var(--border-subtle)",
                                    }}
                                  >
                                    {linkedPuc ? "Change" : "Link PUC"}
                                  </button>
                                ) : (
                                  onOpenScanner && (
                                    <button
                                      type="button"
                                      onClick={onOpenScanner}
                                      className="px-2.5 py-1 rounded-full text-[11px] font-bold"
                                      style={{
                                        backgroundColor: "var(--accent-fab-bg)",
                                        color: "var(--accent-fab-icon)",
                                      }}
                                    >
                                      Scan PUC
                                    </button>
                                  )
                                )}
                              </div>
                            </div>

                            {showPucLinkPicker && pucCandidates.length > 0 && (
                              <div
                                className="rounded-2xl p-3 space-y-2"
                                style={{
                                  backgroundColor: "var(--bg-card)",
                                  border: "1px solid var(--border-subtle)",
                                }}
                              >
                                <div
                                  className="text-[11px] font-bold uppercase tracking-wider"
                                  style={{ color: "var(--text-secondary)" }}
                                >
                                  Select PUC Certificate
                                </div>
                                <div className="flex flex-col gap-1.5">
                                  {pucCandidates.map((cand) => {
                                    const isLinked = linkedPuc?.id === cand.id;
                                    const pucVeh =
                                      cand.fields.find((f) => f.key === "reg_no")?.value ||
                                      cand.maskedNumber ||
                                      cand.title;
                                    return (
                                      <button
                                        key={cand.id}
                                        type="button"
                                        onClick={() => {
                                          const prevRc = findLinkedRcForPuc(
                                            cand,
                                            allDocuments
                                          );
                                          const switchedFromRc =
                                            prevRc && prevRc.id !== doc.id ? prevRc : null;
                                          setPendingLinkConfirm({
                                            candidate: cand,
                                            existingPartner:
                                              linkedPuc && linkedPuc.id !== cand.id
                                                ? linkedPuc
                                                : null,
                                            switchedFromRc,
                                            kind: "puc",
                                          });
                                        }}
                                        className="px-3 py-2 rounded-xl flex items-center justify-between text-xs font-semibold text-left"
                                        style={
                                          isLinked
                                            ? {
                                                backgroundColor: "rgba(16,185,129,0.16)",
                                                border: "1px solid rgba(16,185,129,0.4)",
                                                color: "#10B981",
                                              }
                                            : {
                                                backgroundColor: "var(--bg-sheet)",
                                                border: "1px solid var(--border-subtle)",
                                              }
                                        }
                                      >
                                        <span className="truncate">{pucVeh}</span>
                                        <span className="font-mono text-[11px] opacity-80 shrink-0 ml-2">
                                          {cand.expiryDate
                                            ? `Exp: ${cand.expiryDate}`
                                            : cand.primaryNumber || ""}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </>
                        );
                      })()}
                      {pendingLinkConfirm && (
                        <div
                          onClick={(e) => {
                            if (e.target === e.currentTarget) setPendingLinkConfirm(null);
                          }}
                          className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4 modal-backdrop-in"
                        >
                          <div
                            className="w-full max-w-sm rounded-[26px] p-5 space-y-4 shadow-2xl modal-sheet-in"
                            style={{
                              backgroundColor: "var(--bg-sheet)",
                              color: "var(--text-primary)",
                              border: "1px solid var(--border-subtle)",
                            }}
                          >
                            <div className="space-y-1.5">
                              <h3 className="text-base font-bold">
                                {pendingLinkConfirm.switchedFromRc
                                  ? `Switch ${
                                      pendingLinkConfirm.kind === "puc" ? "PUC" : "Insurance"
                                    } to This RC?`
                                  : pendingLinkConfirm.existingPartner
                                  ? `Replace Existing ${
                                      pendingLinkConfirm.kind === "puc" ? "PUC" : "Insurance"
                                    }?`
                                  : `Confirm Link`}
                              </h3>
                              <p
                                className="text-xs leading-relaxed"
                                style={{ color: "var(--text-secondary)" }}
                              >
                                {pendingLinkConfirm.switchedFromRc ? (
                                  <>
                                    This{" "}
                                    {pendingLinkConfirm.kind === "puc" ? "PUC" : "Insurance"}{" "}
                                    is already linked to{" "}
                                    <span
                                      className="font-bold"
                                      style={{ color: "var(--text-primary)" }}
                                    >
                                      {pendingLinkConfirm.switchedFromRc.title}
                                      {pendingLinkConfirm.switchedFromRc.primaryNumber
                                        ? ` (${pendingLinkConfirm.switchedFromRc.primaryNumber})`
                                        : ""}
                                    </span>
                                    . Are you sure you want to switch it to{" "}
                                    <span
                                      className="font-bold"
                                      style={{ color: "var(--text-primary)" }}
                                    >
                                      {doc.title}
                                    </span>
                                    ?
                                  </>
                                ) : pendingLinkConfirm.existingPartner ? (
                                  <>
                                    <span
                                      className="font-bold"
                                      style={{ color: "var(--text-primary)" }}
                                    >
                                      {doc.title}
                                    </span>{" "}
                                    already has{" "}
                                    <span
                                      className="font-bold"
                                      style={{ color: "var(--text-primary)" }}
                                    >
                                      {pendingLinkConfirm.existingPartner.title}
                                    </span>{" "}
                                    (
                                    {pendingLinkConfirm.existingPartner.expiryDate ||
                                      pendingLinkConfirm.existingPartner.primaryNumber ||
                                      "Saved"}
                                    ). Replace the old one with this document?
                                  </>
                                ) : (
                                  <>
                                    Link{" "}
                                    <span
                                      className="font-bold"
                                      style={{ color: "var(--text-primary)" }}
                                    >
                                      {pendingLinkConfirm.candidate.title}
                                    </span>{" "}
                                    to{" "}
                                    <span
                                      className="font-bold"
                                      style={{ color: "var(--text-primary)" }}
                                    >
                                      {doc.title}
                                    </span>
                                    ?
                                  </>
                                )}
                              </p>
                            </div>

                            <div className="space-y-2">
                              {pendingLinkConfirm.existingPartner ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void applyManualLink(
                                        pendingLinkConfirm.candidate,
                                        pendingLinkConfirm.existingPartner!
                                      )
                                    }
                                    className="tap-press w-full py-2.5 rounded-full bg-emerald-600 text-white text-xs font-bold"
                                  >
                                    Replace Old &amp; Save
                                  </button>
                                  <div className="grid grid-cols-2 gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void applyManualLink(pendingLinkConfirm.candidate)
                                      }
                                      className="tap-press py-2.5 rounded-full text-xs font-semibold"
                                      style={{
                                        backgroundColor: "var(--bg-card)",
                                        color: "var(--text-primary)",
                                        border: "1px solid var(--border-subtle)",
                                      }}
                                    >
                                      Keep Both
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setPendingLinkConfirm(null)}
                                      className="tap-press py-2.5 rounded-full text-xs font-semibold"
                                      style={{
                                        backgroundColor: "var(--bg-card)",
                                        color: "var(--text-secondary)",
                                        border: "1px solid var(--border-subtle)",
                                      }}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </>
                              ) : (
                                <div className="grid grid-cols-2 gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setPendingLinkConfirm(null)}
                                    className="tap-press py-2.5 rounded-full text-xs font-semibold"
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
                                    onClick={() =>
                                      void applyManualLink(pendingLinkConfirm.candidate)
                                    }
                                    className="tap-press py-2.5 rounded-full bg-emerald-600 text-white text-xs font-bold"
                                  >
                                    {pendingLinkConfirm.switchedFromRc
                                      ? "Switch & Save"
                                      : "Confirm & Save"}
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {doc.hasPdfAttachment && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const pdfBlob = await loadImage(vaultKey, doc.id, "pdf");
                        if (!pdfBlob) {
                          onNotify("Original PDF not found on this device.");
                          return;
                        }
                        setViewingPdfBlob(pdfBlob);
                      } catch {
                        onNotify("Could not open PDF attachment.");
                      }
                    }}
                    className="tap-press w-full py-2.5 px-4 rounded-2xl text-xs font-bold flex items-center justify-center gap-2"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-primary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <FileText className="w-3.5 h-3.5 text-[#326AFD]" />
                    <span>Open Original PDF</span>
                  </button>
                )}

                {/* Extracted Fields */}
                <div
                  className="rounded-[20px] p-4 space-y-2.5"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="text-xs font-semibold uppercase tracking-wide"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Extracted Details
                    </span>
                    {doc.category !== "certificate" &&
                      doc.category !== "education" &&
                      (doc.type !== "other" || doc.fields.some((f) => f.sensitive)) && (
                      <button
                        type="button"
                        onClick={() => setRevealed((r) => !r)}
                        className="tap-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold transition"
                        style={{
                          backgroundColor: "var(--bg-thumb)",
                          color: "var(--text-primary)",
                          border: "1px solid var(--border-subtle)",
                        }}
                      >
                        {revealed ? (
                          <>
                            <EyeOff className="w-3 h-3" />
                            <span>Hide</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3 h-3" />
                            <span>Show</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {doc.fields.map((field, idx) => {
                      const cvv = isCvvField(field);
                      if (cvv) {
                        return (
                          <div
                            key={`${field.key}-${idx}`}
                            className="flex items-center justify-between gap-2 text-sm"
                          >
                            <span
                              className="shrink-0"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              {field.label}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setCvvRevealed((v) => !v)}
                                className="px-2.5 py-0.5 rounded-full font-mono text-xs font-bold transition"
                                style={{
                                  backgroundColor: cvvRevealed
                                    ? "var(--accent-fab-bg)"
                                    : "var(--bg-thumb)",
                                  color: cvvRevealed
                                    ? "var(--accent-fab-icon)"
                                    : "var(--text-primary)",
                                }}
                              >
                                {cvvRevealed
                                  ? field.value || "Not set"
                                  : "••• (Tap to show)"}
                              </button>
                              {cvvRevealed && field.value && (
                                <button
                                  type="button"
                                  onClick={() => copyField(field.value, "CVV")}
                                  className="text-xs font-semibold underline"
                                >
                                  Copy
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      }

                      const rawShown =
                        !revealed && field.sensitive && field.maskedValue
                          ? field.maskedValue
                          : field.value;
                      const shown =
                        field.key === "aadhaar_no" || field.key === "reg_no"
                          ? formatDocDisplayNumber(doc.type, rawShown)
                          : rawShown;
                      return (
                        <div
                          key={`${field.key}-${idx}`}
                          className="flex items-center justify-between gap-2 text-sm"
                        >
                          <span
                            className="shrink-0"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            {field.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyField(field.value, field.label)}
                            className={`font-semibold text-right break-all hover:opacity-80 ${
                              field.sensitive ? "vault-blur-reveal" : ""
                            }`}
                            key={
                              field.sensitive
                                ? `${field.key}-${revealed ? "rev" : "mask"}`
                                : undefined
                            }
                          >
                            {shown || "—"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Scanned Photos (Tap to open Full Screen & Zoom) */}
                <div
                  className="rounded-[20px] p-4 space-y-3"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">Scanned Photos</span>
                    <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                      Tap image for full screen &amp; zoom
                    </span>
                  </div>

                  {(frontUrl || backUrl) && (
                    <div className="grid grid-cols-2 gap-2.5">
                      {frontUrl && (
                        <button
                          type="button"
                          onClick={() => openLightbox("front")}
                          className="group relative rounded-2xl overflow-hidden bg-black text-left"
                        >
                          <img
                            src={frontUrl}
                            alt="Front scan"
                            className="w-full h-28 object-cover opacity-95 group-hover:opacity-100 transition"
                          />
                          <div className="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-between text-xs text-white font-semibold">
                            <span>Front</span>
                            <Maximize2 className="w-3.5 h-3.5" />
                          </div>
                        </button>
                      )}
                      {backUrl && (
                        <button
                          type="button"
                          onClick={() => openLightbox("back")}
                          className="group relative rounded-2xl overflow-hidden bg-black text-left"
                        >
                          <img
                            src={backUrl}
                            alt="Back scan"
                            className="w-full h-28 object-cover opacity-95 group-hover:opacity-100 transition"
                          />
                          <div className="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-between text-xs text-white font-semibold">
                            <span>Back</span>
                            <Maximize2 className="w-3.5 h-3.5" />
                          </div>
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2 flex-wrap">
                    <label
                      className="tap-press cursor-pointer px-3 py-1.5 rounded-full text-xs font-semibold"
                      style={{
                        backgroundColor: "var(--accent-fab-bg)",
                        color: "var(--accent-fab-icon)",
                      }}
                    >
                      + {backUrl ? "Replace Back" : "Add Back Scan"}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleAttachBack(f);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                </div>

                {profiles.length > 1 && (
                  <div
                    className="rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <span
                      className="text-xs font-semibold shrink-0"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Move to member
                    </span>
                    <select
                      value={doc.profileId}
                      onChange={async (e) => {
                        const nextProfileId = e.target.value;
                        if (nextProfileId === doc.profileId) return;
                        const targetMember = profiles.find((p) => p.id === nextProfileId);
                        await onUpdateDoc({
                          ...doc,
                          profileId: nextProfileId,
                          updatedAt: Date.now(),
                        });
                        onNotify(
                          `Moved ${doc.title} to ${targetMember?.name || "member"}`
                        );
                      }}
                      className="text-xs font-bold bg-transparent focus:outline-none text-right max-w-[55%]"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.relation})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="tap-press w-full py-2.5 rounded-full text-xs font-semibold text-[#DC2626] bg-[#EF4444]/10 flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Document from Device
                </button>
              </div>

              {doc.type === "bank" ? (
                <div
                  className="px-5 py-4 grid grid-cols-2 gap-2.5"
                  style={{ borderTop: "1px solid var(--border-subtle)" }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      copyField(buildBankMinimalSlipText(doc), "Bank details")
                    }
                    className="tap-press py-3 rounded-full text-sm font-semibold"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-primary)",
                    }}
                  >
                    Copy Details
                  </button>
                  <button
                    type="button"
                    disabled={sharing}
                    onClick={() => void handleShare("pdf")}
                    className="tap-press py-3 rounded-full text-sm font-semibold disabled:opacity-60"
                    style={{
                      backgroundColor: "var(--accent-fab-bg)",
                      color: "var(--accent-fab-icon)",
                    }}
                  >
                    Share Text
                  </button>
                </div>
              ) : (
                <div
                  className="px-5 py-3.5 grid grid-cols-3 gap-2"
                  style={{ borderTop: "1px solid var(--border-subtle)" }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      copyField(doc.primaryNumber || doc.maskedNumber, doc.title)
                    }
                    className="tap-press py-2.5 px-2 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-primary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <Copy className="w-3.5 h-3.5 opacity-80" />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    disabled={sharing}
                    onClick={() => void handleShare("pdf")}
                    className="tap-press py-2.5 px-2 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-60 transition"
                    style={{
                      backgroundColor: "#10B981",
                      color: "#052E16",
                    }}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{sharing ? "..." : "Share PDF"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={sharing || (!frontBlob && !backBlob)}
                    onClick={() => void handleShare("image")}
                    className="tap-press py-2.5 px-2 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 transition"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-primary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <ImageIcon className="w-3.5 h-3.5 opacity-80" />
                    <span>{sharing ? "..." : "Share Image"}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* FULL-SCREEN SCANNED PHOTO LIGHTBOX WITH ZOOM IN / ZOOM OUT / PAN / PINCH */}
      {lightboxSide && lightboxUrl && (
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex flex-col select-none modal-backdrop-in"
          role="dialog"
          aria-label="Full screen document photo"
        >
          {/* Top Controls */}
          <div className="px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between gap-2 text-white border-b border-white/10">
            <div className="flex items-center gap-1.5">
              {frontUrl && (
                <button
                  type="button"
                  onClick={() => openLightbox("front")}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                    lightboxSide === "front"
                      ? "bg-white text-black"
                      : "bg-white/10 text-white"
                  }`}
                >
                  Front
                </button>
              )}
              {backUrl && (
                <button
                  type="button"
                  onClick={() => openLightbox("back")}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                    lightboxSide === "back"
                      ? "bg-white text-black"
                      : "bg-white/10 text-white"
                  }`}
                >
                  Back
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => adjustZoom(zoom - 0.5)}
                aria-label="Zoom out"
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => adjustZoom(1)}
                title="Reset zoom"
                className="px-2.5 h-9 rounded-full bg-white/10 text-xs font-mono font-bold flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{Math.round(zoom * 100)}%</span>
              </button>
              <button
                type="button"
                onClick={() => adjustZoom(zoom + 0.5)}
                aria-label="Zoom in"
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={sharing}
                onClick={() => void handleShare("image")}
                aria-label="Share image"
                title="Share image"
                className="w-9 h-9 rounded-full bg-[#10B981] text-[#052E16] flex items-center justify-center disabled:opacity-50"
              >
                <Share2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxSide(null)}
                aria-label="Close full screen photo"
                className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center ml-0.5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Zoomable & Pannable Image Viewport */}
          <div
            className="flex-1 overflow-hidden flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
            onWheel={(e) => {
              e.preventDefault();
              adjustZoom(zoom - e.deltaY * 0.002);
            }}
            onPointerDown={(e) => {
              if (e.pointerType === "touch") return;
              const now = Date.now();
              if (now - lastTapRef.current < 280) {
                adjustZoom(zoom > 1.2 ? 1 : 2.2);
                lastTapRef.current = 0;
                return;
              }
              lastTapRef.current = now;
              setGestureActive(true);
              dragRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                origX: pan.x,
                origY: pan.y,
              };
              e.currentTarget.setPointerCapture?.(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (e.pointerType === "touch") return;
              if (!dragRef.current.active || zoom <= 1) return;
              setPan({
                x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
                y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
              });
            }}
            onPointerUp={(e) => {
              if (e.pointerType === "touch") return;
              dragRef.current.active = false;
              setGestureActive(false);
            }}
            onPointerCancel={(e) => {
              if (e.pointerType === "touch") return;
              dragRef.current.active = false;
              setGestureActive(false);
            }}
            onTouchStart={(e) => {
              if (e.touches.length === 2) {
                setGestureActive(true);
                dragRef.current.active = false;
                const dx = e.touches[0].clientX - e.touches[1].clientX;
                const dy = e.touches[0].clientY - e.touches[1].clientY;
                pinchRef.current = { dist: Math.hypot(dx, dy), startZoom: zoom };
              } else if (e.touches.length === 1) {
                const now = Date.now();
                if (now - lastTapRef.current < 280) {
                  adjustZoom(zoom > 1.2 ? 1 : 2.2);
                  lastTapRef.current = 0;
                  return;
                }
                lastTapRef.current = now;
                if (zoom > 1) {
                  setGestureActive(true);
                  dragRef.current = {
                    active: true,
                    startX: e.touches[0].clientX,
                    startY: e.touches[0].clientY,
                    origX: pan.x,
                    origY: pan.y,
                  };
                }
              }
            }}
            onTouchMove={(e) => {
              if (e.touches.length === 2 && pinchRef.current) {
                const dx = e.touches[0].clientX - e.touches[1].clientX;
                const dy = e.touches[0].clientY - e.touches[1].clientY;
                const ratio = Math.hypot(dx, dy) / Math.max(1, pinchRef.current.dist);
                adjustZoom(pinchRef.current.startZoom * ratio);
              } else if (e.touches.length === 1 && dragRef.current.active && zoom > 1) {
                setPan({
                  x: dragRef.current.origX + (e.touches[0].clientX - dragRef.current.startX),
                  y: dragRef.current.origY + (e.touches[0].clientY - dragRef.current.startY),
                });
              }
            }}
            onTouchEnd={(e) => {
              if (e.touches.length < 2) pinchRef.current = null;
              if (e.touches.length === 0) {
                dragRef.current.active = false;
                setGestureActive(false);
              }
            }}
          >
            <img
              src={lightboxUrl}
              alt={`${lightboxSide} scan full screen`}
              draggable={false}
              className={`max-w-full max-h-full object-contain will-change-transform ${
                gestureActive ? "" : "transition-transform duration-150 ease-out"
              }`}
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              }}
            />
          </div>

          <div className="py-3 text-center text-xs text-white/60 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            Double-tap or pinch to zoom • Drag to pan
          </div>
        </div>
      )}

      {/* Delete Confirmation Bottom Action Sheet (Option B) */}
      {confirmDeleteOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingDoc) {
              setConfirmDeleteOpen(false);
            }
          }}
          className="fixed inset-0 z-[75] bg-black/55 backdrop-blur-sm flex items-end justify-center modal-backdrop-in"
        >
          <div
            className="w-full max-w-md rounded-t-[26px] px-5 pt-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl modal-sheet-in"
            style={{
              backgroundColor: "var(--bg-sheet)",
              color: "var(--text-primary)",
              borderTop: "1px solid var(--border-subtle)",
            }}
          >
            <div
              className="w-9 h-1 rounded-full mx-auto opacity-25"
              style={{ backgroundColor: "var(--text-primary)" }}
            />
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#EF4444]/15 text-[#DC2626] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-bold truncate">
                  Delete {doc.title}?
                </div>
                <div
                  className="text-xs leading-snug mt-0.5"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Permanently removes this ID and its encrypted files from your device.
                </div>
              </div>
            </div>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={deletingDoc}
                onClick={async () => {
                  setDeletingDoc(true);
                  try {
                    await onDelete(doc.id);
                    setConfirmDeleteOpen(false);
                    handleSmoothClose();
                  } finally {
                    setDeletingDoc(false);
                  }
                }}
                className="tap-press w-full py-3 rounded-2xl bg-[#DC2626] text-white text-sm font-bold disabled:opacity-60"
              >
                {deletingDoc ? "Deleting..." : "Delete Document Permanently"}
              </button>
              <button
                type="button"
                disabled={deletingDoc}
                onClick={() => setConfirmDeleteOpen(false)}
                className="tap-press w-full py-3 rounded-2xl text-sm font-semibold"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {viewingPdfBlob && (
        <PdfViewerModal
          blob={viewingPdfBlob}
          title={doc.title}
          onClose={() => setViewingPdfBlob(null)}
          onShare={async () => {
            const safeName = `${doc.title.replace(/[^a-z0-9]+/gi, "_")}.pdf`;
            await shareOrDownloadFile(viewingPdfBlob, safeName, doc.title);
          }}
        />
      )}
    </>
  );
}

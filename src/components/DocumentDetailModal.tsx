"use client";

import React, { useEffect, useState } from "react";
import { Share2, Trash2, X } from "lucide-react";
import type { VaultDocument } from "@/types/vault";
import { SpatialCardArt } from "@/components/SpatialCardArt";
import { compressImageForVault } from "@/lib/image-preprocess";
import { buildSafeSharePdf, shareOrDownloadFile } from "@/lib/pdf-share";

interface DocumentDetailModalProps {
  doc: VaultDocument;
  profileName?: string;
  initialReveal?: boolean;
  vaultKey: CryptoKey;
  loadImage: (
    key: CryptoKey,
    docId: string,
    side: "front" | "back"
  ) => Promise<Blob | null>;
  onAddBackScan: (doc: VaultDocument, backBlob: Blob) => Promise<void>;
  onDelete: (docId: string) => Promise<void>;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function DocumentDetailModal({
  doc,
  profileName,
  initialReveal = false,
  vaultKey,
  loadImage,
  onAddBackScan,
  onDelete,
  onClose,
  onNotify,
}: DocumentDetailModalProps) {
  const [frontBlob, setFrontBlob] = useState<Blob | null>(null);
  const [backBlob, setBackBlob] = useState<Blob | null>(null);
  const [frontUrl, setFrontUrl] = useState<string | null>(null);
  const [backUrl, setBackUrl] = useState<string | null>(null);
  const [viewingSide, setViewingSide] = useState<"front" | "back" | null>(null);

  const [revealed, setRevealed] = useState(initialReveal);
  const [maskSensitive, setMaskSensitive] = useState(true);
  const [combinePdf, setCombinePdf] = useState(true);
  const [addWatermark, setAddWatermark] = useState(false);
  const [watermarkText, setWatermarkText] = useState(
    "For KYC Only • " + new Date().toLocaleDateString("en-IN")
  );
  const [sharing, setSharing] = useState(false);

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

  async function copyField(val: string, label: string) {
    try {
      await navigator.clipboard.writeText(val);
      onNotify(`Copied ${label}`);
    } catch {
      onNotify("Copy failed");
    }
  }

  async function handleShare() {
    setSharing(true);
    try {
      const wm = addWatermark ? watermarkText : undefined;
      if (combinePdf || (!frontBlob && !backBlob)) {
        const pdfBlob = await buildSafeSharePdf(
          [{ doc, frontBlob, backBlob }],
          { maskSensitive, watermark: wm }
        );
        const safeName = `${doc.title.replace(/\s+/g, "_")}.pdf`;
        const res = await shareOrDownloadFile(pdfBlob, safeName, doc.title);
        onNotify(res === "shared" ? "Shared Safe PDF" : "Downloaded Safe PDF");
      } else {
        const target = frontBlob || backBlob;
        if (!target) return;
        const { renderSafeImageBlob } = await import("@/lib/pdf-share");
        const finalImg = wm ? await renderSafeImageBlob(target, wm) : target;
        const safeName = `${doc.title.replace(/\s+/g, "_")}.jpg`;
        const res = await shareOrDownloadFile(finalImg, safeName, doc.title);
        onNotify(res === "shared" ? "Shared image" : "Downloaded image");
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        onNotify("Could not open share sheet — try PDF download.");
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

  return (
    <div className="fixed inset-0 z-40 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="w-full max-w-md rounded-t-[32px] sm:rounded-[32px] max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        style={{
          backgroundColor: "var(--bg-sheet)",
          color: "var(--text-primary)",
        }}
      >
        <div
          className="px-5 pt-5 pb-3 flex items-center justify-between"
          style={{ borderBottom: "1px solid var(--border-subtle)" }}
        >
          <div>
            <h2 className="text-lg font-bold leading-tight">{doc.title}</h2>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
              {profileName ? `${profileName} • ` : ""}
              {doc.badge} • {doc.statusLabel}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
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
            <button
              type="button"
              onClick={onClose}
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

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Card Hero */}
          <div className="flex justify-center">
            <div
              className="w-full max-w-[320px] h-[184px] rounded-[20px]"
              style={{ boxShadow: "var(--card-shadow)" }}
            >
              <SpatialCardArt
                doc={doc}
                revealed={revealed}
                profileName={profileName}
              />
            </div>
          </div>

          {viewingSide && (viewingSide === "front" ? frontUrl : backUrl) && (
            <div className="rounded-[20px] bg-[#0B0D12] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs text-white">
                <span className="font-semibold uppercase">
                  {viewingSide} Scan (Decrypted in RAM)
                </span>
                <button
                  type="button"
                  onClick={() => setViewingSide(null)}
                  className="px-2.5 py-0.5 rounded-full bg-white/15"
                >
                  Hide
                </button>
              </div>
              <img
                src={(viewingSide === "front" ? frontUrl : backUrl)!}
                alt={`${viewingSide} scan`}
                className="w-full max-h-60 object-contain rounded-xl bg-black"
              />
            </div>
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
              <button
                type="button"
                onClick={() => setRevealed((r) => !r)}
                className="text-xs font-semibold underline"
              >
                {revealed ? "Mask #" : "Reveal #"}
              </button>
            </div>

            <div className="space-y-2">
              {doc.fields.map((field, idx) => {
                const shown =
                  !revealed && field.sensitive && field.maskedValue
                    ? field.maskedValue
                    : field.value;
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
                      className="font-semibold text-right break-all hover:opacity-80"
                    >
                      {shown}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Scans & Attachments */}
          <div
            className="rounded-[20px] p-4 space-y-2.5"
            style={{ backgroundColor: "var(--bg-card)" }}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Encrypted Scans</span>
              <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                JPEG in IndexedDB
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {frontUrl && (
                <button
                  type="button"
                  onClick={() =>
                    setViewingSide(viewingSide === "front" ? null : "front")
                  }
                  className="tap-press px-3 py-1.5 rounded-full text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--bg-thumb)",
                    color: "var(--text-primary)",
                  }}
                >
                  Front_Scan.jpg
                </button>
              )}
              {backUrl && (
                <button
                  type="button"
                  onClick={() =>
                    setViewingSide(viewingSide === "back" ? null : "back")
                  }
                  className="tap-press px-3 py-1.5 rounded-full text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--bg-thumb)",
                    color: "var(--text-primary)",
                  }}
                >
                  Back_Scan.jpg
                </button>
              )}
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

          {/* Safe Share Toggles */}
          <div className="space-y-2 text-sm">
            <label className="flex items-center justify-between py-1 cursor-pointer">
              <span>Mask sensitive digits when sharing</span>
              <input
                type="checkbox"
                checked={maskSensitive}
                onChange={(e) => setMaskSensitive(e.target.checked)}
                className="w-4 h-4 accent-[#0F1115]"
              />
            </label>
            <label className="flex items-center justify-between py-1 cursor-pointer">
              <span>Combine Front + Back into 1 PDF</span>
              <input
                type="checkbox"
                checked={combinePdf}
                onChange={(e) => setCombinePdf(e.target.checked)}
                className="w-4 h-4 accent-[#0F1115]"
              />
            </label>
            <label className="flex items-center justify-between py-1 cursor-pointer">
              <span>Stamp purpose watermark</span>
              <input
                type="checkbox"
                checked={addWatermark}
                onChange={(e) => setAddWatermark(e.target.checked)}
                className="w-4 h-4 accent-[#0F1115]"
              />
            </label>
            {addWatermark && (
              <input
                type="text"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-full text-base"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                }}
              />
            )}
          </div>

          <button
            type="button"
            onClick={async () => {
              await onDelete(doc.id);
              onClose();
            }}
            className="w-full py-2.5 rounded-full text-xs font-semibold text-[#DC2626] bg-[#EF4444]/10 flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete Document from Device
          </button>
        </div>

        <div
          className="px-5 py-4 grid grid-cols-2 gap-2.5"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <button
            type="button"
            onClick={() => copyField(doc.primaryNumber || doc.maskedNumber, doc.title)}
            className="tap-press py-3 rounded-full text-sm font-semibold"
            style={{
              backgroundColor: "var(--bg-card)",
              color: "var(--text-primary)",
            }}
          >
            Copy Number
          </button>
          <button
            type="button"
            disabled={sharing}
            onClick={handleShare}
            className="tap-press py-3 rounded-full text-sm font-semibold disabled:opacity-60"
            style={{
              backgroundColor: "var(--accent-fab-bg)",
              color: "var(--accent-fab-icon)",
            }}
          >
            {sharing ? "Preparing..." : combinePdf ? "Share Safe PDF" : "Share Image"}
          </button>
        </div>
      </div>
    </div>
  );
}

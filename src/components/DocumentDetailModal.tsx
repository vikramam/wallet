"use client";

import React, { useEffect, useState } from "react";
import { Share2, Trash2, X } from "lucide-react";
import type { VaultDocument } from "@/types/vault";
import { CardVisual } from "@/components/CardVisual";
import { compressImageForVault } from "@/lib/image-preprocess";
import { buildSafeSharePdf, shareOrDownloadFile } from "@/lib/pdf-share";

interface DocumentDetailModalProps {
  doc: VaultDocument;
  profileName?: string;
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

  const [maskSensitive, setMaskSensitive] = useState(true);
  const [combinePdf, setCombinePdf] = useState(true);
  const [addWatermark, setAddWatermark] = useState(false);
  const [watermarkText, setWatermarkText] = useState(
    "For KYC Only • " + new Date().toLocaleDateString("en-IN")
  );
  const [sharing, setSharing] = useState(false);

  // Pre-decrypt images in RAM on open so iOS navigator.share() triggers immediately on tap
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
    <div className="fixed inset-0 z-40 bg-[#0C1419]/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md bg-[#FFFFFF] rounded-t-[28px] sm:rounded-[28px] max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Top Header */}
        <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight leading-tight text-[#0C1419]">
              {doc.title}
            </h2>
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              <span className="px-3 py-1 rounded-full bg-[#F3F5FA] text-xs font-medium">
                {doc.badge}
              </span>
              <span className="px-3 py-1 rounded-full bg-[#F3F5FA] text-xs font-medium">
                {doc.statusLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="tap-press w-9 h-9 rounded-full bg-[#F3F5FA] text-[#0C1419] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleShare}
              disabled={sharing}
              aria-label="Share"
              className="tap-press w-9 h-9 rounded-full bg-[#326AFD] text-[#FFFFFF] flex items-center justify-center"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 pb-4 overflow-y-auto space-y-3.5">
          {/* Realistic Card Preview */}
          <CardVisual
            doc={doc}
            profileName={profileName}
            isOpen={false}
            revealNumber={true}
            interactive={false}
          />

          {/* Image Lightbox Toggle */}
          {viewingSide && (viewingSide === "front" ? frontUrl : backUrl) && (
            <div className="rounded-[22px] bg-[#0C1419] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#FFFFFF]">
                <span className="font-semibold uppercase">
                  {viewingSide} Scan (Decrypted in RAM)
                </span>
                <button
                  type="button"
                  onClick={() => setViewingSide(null)}
                  className="px-2.5 py-0.5 rounded-full bg-[#FFFFFF]/15"
                >
                  Hide
                </button>
              </div>
              <img
                src={(viewingSide === "front" ? frontUrl : backUrl)!}
                alt={`${viewingSide} scan`}
                className="w-full max-h-60 object-contain rounded-xl bg-[#000000]"
              />
            </div>
          )}

          {/* Extracted Fields */}
          <div className="rounded-[22px] bg-[#F3F5FA] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Extracted Fields</h3>
              <button
                type="button"
                onClick={() => copyField(doc.primaryNumber, doc.title)}
                className="text-xs font-semibold text-[#326AFD]"
              >
                Copy Number
              </button>
            </div>

            <div className="space-y-2.5">
              {doc.fields.map((field, idx) => (
                <div
                  key={`${field.key}-${idx}`}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span className="text-[#6B7482] shrink-0">{field.label}</span>
                  <button
                    type="button"
                    onClick={() => copyField(field.value, field.label)}
                    className="font-semibold text-[#0C1419] hover:text-[#326AFD] text-right break-all"
                  >
                    {field.value}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Electric Blue Scans & Attachments Card */}
          <div className="rounded-[22px] bg-[#326AFD] text-[#FFFFFF] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Scans &amp; Attachments</h3>
              <span className="text-xs text-white/80">Encrypted JPEG</span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {frontUrl && (
                <button
                  type="button"
                  onClick={() =>
                    setViewingSide(viewingSide === "front" ? null : "front")
                  }
                  className="tap-press px-3 py-1.5 rounded-full bg-[#FFFFFF] text-[#0C1419] text-xs font-medium"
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
                  className="tap-press px-3 py-1.5 rounded-full bg-[#FFFFFF] text-[#0C1419] text-xs font-medium"
                >
                  Back_Scan.jpg
                </button>
              )}
              <label className="tap-press cursor-pointer px-3 py-1.5 rounded-full bg-[#FFFFFF]/25 text-[#FFFFFF] text-xs font-semibold">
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

          {/* Safe Share Options */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold">Safe Share Options</h3>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={maskSensitive}
                onChange={(e) => setMaskSensitive(e.target.checked)}
                className="accent-[#326AFD] w-4 h-4"
              />
              <span>Mask sensitive digits when sharing</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={combinePdf}
                onChange={(e) => setCombinePdf(e.target.checked)}
                className="accent-[#326AFD] w-4 h-4"
              />
              <span>Combine Front + Back into 1 PDF</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={addWatermark}
                onChange={(e) => setAddWatermark(e.target.checked)}
                className="accent-[#326AFD] w-4 h-4"
              />
              <span>Stamp purpose watermark</span>
            </label>
            {addWatermark && (
              <input
                type="text"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-full bg-[#F3F5FA] text-base font-medium"
                placeholder="e.g., For Hotel Check-in"
              />
            )}
          </div>

          <button
            type="button"
            onClick={async () => {
              await onDelete(doc.id);
              onClose();
            }}
            className="w-full py-2.5 rounded-full text-xs font-semibold text-[#B91C1C] bg-[#FEF2F2] flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete Document from Device
          </button>
        </div>

        {/* Bottom Primary CTA */}
        <div className="px-5 py-4 border-t border-[#E6EAF2]">
          <button
            type="button"
            disabled={sharing}
            onClick={handleShare}
            className="tap-press w-full py-3.5 rounded-full bg-[#0C1419] text-[#FFFFFF] text-sm font-semibold disabled:opacity-60"
          >
            {sharing
              ? "Generating Safe File..."
              : combinePdf
              ? "Share Safe PDF Copy"
              : "Share Image Copy"}
          </button>
        </div>
      </div>
    </div>
  );
}

"use client";

import React, { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, RotateCcw, Sparkles, X } from "lucide-react";
import type { DocType, FamilyProfile, VaultDocument } from "@/types/vault";
import {
  classifyAndExtractDocument,
  deriveMaskedNumber,
  formatAadhaarGroups,
  type ParsedDocumentDraft,
} from "@/lib/doc-parsers";
import { compressImageForVault } from "@/lib/image-preprocess";
import { runLocalDocumentScan } from "@/lib/ocr-client";

interface ScannerModalProps {
  profiles: FamilyProfile[];
  defaultProfileId: string;
  nextOrderIndex: number;
  onClose: () => void;
  onSave: (
    doc: VaultDocument,
    frontBlob: Blob | null,
    backBlob: Blob | null
  ) => Promise<void>;
}

const DOC_TYPE_OPTIONS: Array<{ type: DocType; label: string }> = [
  { type: "aadhaar", label: "Aadhaar" },
  { type: "passport", label: "Passport" },
  { type: "pan", label: "PAN" },
  { type: "dl", label: "Driving Lic." },
  { type: "rc", label: "Vehicle RC" },
  { type: "card", label: "Bank Card" },
  { type: "other", label: "Other" },
];

export function ScannerModal({
  profiles,
  defaultProfileId,
  nextOrderIndex,
  onClose,
  onSave,
}: ScannerModalProps) {
  const [step, setStep] = useState<"capture" | "review">("capture");
  const [preferredType, setPreferredType] = useState<DocType | undefined>(undefined);
  const [profileId, setProfileId] = useState<string>(defaultProfileId);

  const [frontBlob, setFrontBlob] = useState<Blob | null>(null);
  const [backBlob, setBackBlob] = useState<Blob | null>(null);
  const [frontPreviewUrl, setFrontPreviewUrl] = useState<string | null>(null);
  const [backPreviewUrl, setBackPreviewUrl] = useState<string | null>(null);

  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState("");
  const [scanError, setScanError] = useState("");
  const [rawOcrLines, setRawOcrLines] = useState<string[]>([]);
  const [showRawOcr, setShowRawOcr] = useState(false);
  const [draft, setDraft] = useState<ParsedDocumentDraft | null>(null);
  const [saving, setSaving] = useState(false);

  // Live camera state
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    return () => {
      stopCamera();
      if (frontPreviewUrl) URL.revokeObjectURL(frontPreviewUrl);
      if (backPreviewUrl) URL.revokeObjectURL(backPreviewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }

  async function startLiveCamera() {
    setScanError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError("Live camera unavailable here. Use Native Camera or Gallery below.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setScanError("Camera permission denied. Use Gallery Upload or Native Camera.");
    }
  }

  async function captureFrameFromLiveCamera() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((r) =>
      canvas.toBlob(r, "image/jpeg", 0.9)
    );
    stopCamera();
    if (blob) {
      await processCapturedBlob(blob, "front");
    }
  }

  async function processCapturedBlob(blob: Blob, side: "front" | "back") {
    setScanError("");
    const compressed = await compressImageForVault(blob, 1600, 0.85);
    const url = URL.createObjectURL(compressed);

    if (side === "back") {
      if (backPreviewUrl) URL.revokeObjectURL(backPreviewUrl);
      setBackBlob(compressed);
      setBackPreviewUrl(url);
      return;
    }

    if (frontPreviewUrl) URL.revokeObjectURL(frontPreviewUrl);
    setFrontBlob(compressed);
    setFrontPreviewUrl(url);

    setScanning(true);
    setScanStatus("Running local QR & PP-OCR...");
    setRawOcrLines([]);
    try {
      const result = await runLocalDocumentScan(compressed, (stage) =>
        setScanStatus(stage)
      );
      setRawOcrLines(result.lines);
      const parsed = classifyAndExtractDocument(
        result.lines,
        result.qrText,
        preferredType
      );
      setDraft(parsed);

      // Suggest profile if holder name matches a family member
      const holderLower = parsed.holderName.toLowerCase();
      const matchedProfile = profiles.find((p) =>
        holderLower.includes(p.name.toLowerCase())
      );
      if (matchedProfile) {
        setProfileId(matchedProfile.id);
      }

      setStep("review");
    } catch (err) {
      setScanError(
        err instanceof Error
          ? `${err.message} You can still enter fields manually.`
          : "Could not auto-extract text."
      );
      setDraft(classifyAndExtractDocument([], null, preferredType));
      setStep("review");
    } finally {
      setScanning(false);
      setScanStatus("");
    }
  }

  function startManualEntry() {
    setDraft(classifyAndExtractDocument([], null, preferredType || "aadhaar"));
    setStep("review");
  }

  async function handleSaveDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    try {
      const now = Date.now();
      const primaryField = draft.fields[0]?.value || draft.primaryNumber;
      const doc: VaultDocument = {
        id: `doc-${crypto.randomUUID().slice(0, 8)}`,
        profileId,
        type: draft.type,
        category: draft.category,
        title: draft.title.trim() || "Document",
        issuer: draft.issuer,
        holderName: draft.holderName.trim() || "Holder",
        primaryNumber: draft.primaryNumber || primaryField,
        maskedNumber:
          draft.maskedNumber || draft.primaryNumber || primaryField || "Saved",
        expiryDate: draft.expiryDate,
        badge: draft.badge,
        statusLabel: draft.statusLabel,
        fields: draft.fields.filter((f) => f.label.trim()),
        hasFrontImage: Boolean(frontBlob),
        hasBackImage: Boolean(backBlob),
        ocrSource: draft.ocrSource,
        createdAt: now,
        updatedAt: now,
        orderIndex: nextOrderIndex,
      };
      await onSave(doc, frontBlob, backBlob);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 bg-[#0C1419]/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md bg-[#FFFFFF] rounded-t-[28px] sm:rounded-[28px] max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 pt-5 pb-3 flex items-center justify-between border-b border-[#E6EAF2]">
          <div>
            <h2 className="text-lg font-bold text-[#0C1419]">
              {step === "capture" ? "Scan Document Locally" : "Verify Extracted Data"}
            </h2>
            <p className="text-xs text-[#6B7482]">
              100% on-device QR + PP-OCR — zero cloud upload
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="tap-press w-9 h-9 rounded-full bg-[#F3F5FA] text-[#0C1419] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {step === "capture" ? (
            <>
              {/* Optional Doc Type Hint */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-[#4B5563]">
                  Document Type (Optional — auto-detected)
                </span>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setPreferredType(undefined)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 ${
                      !preferredType
                        ? "bg-[#0C1419] text-[#FFFFFF]"
                        : "bg-[#F3F5FA] text-[#0C1419]"
                    }`}
                  >
                    Auto
                  </button>
                  {DOC_TYPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.type}
                      type="button"
                      onClick={() => setPreferredType(opt.type)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium shrink-0 ${
                        preferredType === opt.type
                          ? "bg-[#326AFD] text-[#FFFFFF]"
                          : "bg-[#F3F5FA] text-[#0C1419]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Camera Preview or Viewfinder */}
              {cameraOpen ? (
                <div className="relative rounded-[22px] overflow-hidden bg-[#0C1419] aspect-[1.58/1]">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-4 border-2 border-dashed border-[#92EC47] rounded-2xl pointer-events-none" />
                  <div className="absolute bottom-3 inset-x-3 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="px-3.5 py-2 rounded-full bg-[#0C1419]/80 text-[#FFFFFF] text-xs font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={captureFrameFromLiveCamera}
                      className="px-5 py-2 rounded-full bg-[#92EC47] text-[#0C1419] text-xs font-bold shadow"
                    >
                      Capture Card
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-[22px] border-2 border-dashed border-[#326AFD]/40 bg-[#F3F5FA] p-5 text-center space-y-2.5">
                  <div className="w-11 h-11 rounded-full bg-[#326AFD] text-[#FFFFFF] flex items-center justify-center mx-auto">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div className="text-sm font-semibold">
                    {scanning ? scanStatus : "Scan Front Side or QR Code"}
                  </div>
                  <p className="text-xs text-[#6B7482]">
                    Works in Airplane Mode. Aadhaar Secure QR &amp; Passport MRZ auto-validate.
                  </p>
                </div>
              )}

              {scanError && (
                <div className="rounded-2xl bg-[#FEF2F2] text-[#B91C1C] px-3.5 py-2.5 text-xs font-medium">
                  {scanError}
                </div>
              )}

              {/* Capture Actions */}
              <div className="grid grid-cols-2 gap-2.5">
                <label className="tap-press cursor-pointer py-3.5 px-3 rounded-full bg-[#326AFD] text-[#FFFFFF] text-sm font-semibold flex items-center justify-center gap-2">
                  <Camera className="w-4 h-4" />
                  <span>Native Camera</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    disabled={scanning}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) processCapturedBlob(f, "front");
                      e.target.value = "";
                    }}
                  />
                </label>

                <label className="tap-press cursor-pointer py-3.5 px-3 rounded-full bg-[#0C1419] text-[#FFFFFF] text-sm font-semibold flex items-center justify-center gap-2">
                  <ImagePlus className="w-4 h-4" />
                  <span>Gallery / File</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={scanning}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) processCapturedBlob(f, "front");
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={startLiveCamera}
                  disabled={scanning}
                  className="text-xs font-semibold text-[#326AFD] hover:underline"
                >
                  Use Live Viewfinder Frame
                </button>
                <button
                  type="button"
                  onClick={startManualEntry}
                  className="text-xs font-semibold text-[#6B7482] hover:text-[#0C1419]"
                >
                  Enter Manually →
                </button>
              </div>
            </>
          ) : (
            draft && (
              <form onSubmit={handleSaveDocument} className="space-y-4">
                {scanError && (
                  <div className="rounded-2xl bg-[#FEF2F2] text-[#B91C1C] px-3.5 py-2.5 text-xs font-medium">
                    {scanError}
                  </div>
                )}
                {/* Profile Assign */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#4B5563]">
                    Assign to Family Member / Asset
                  </label>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                    {profiles.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setProfileId(p.id)}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 ${
                          profileId === p.id
                            ? "bg-[#0C1419] text-[#FFFFFF]"
                            : "bg-[#F3F5FA] text-[#0C1419]"
                        }`}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Front + Back Thumbnail Chips */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-2xl bg-[#F3F5FA] p-2.5 text-xs space-y-1.5">
                    <div className="font-semibold">Front Image</div>
                    {frontPreviewUrl ? (
                      <img
                        src={frontPreviewUrl}
                        alt="Front preview"
                        className="w-full h-20 object-cover rounded-xl"
                      />
                    ) : (
                      <label className="cursor-pointer block py-4 text-center rounded-xl border border-dashed border-[#CBD5E1] text-[#6B7482]">
                        + Add Front
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) processCapturedBlob(f, "front");
                            e.target.value = "";
                          }}
                        />
                      </label>
                    )}
                  </div>

                  <div className="rounded-2xl bg-[#F3F5FA] p-2.5 text-xs space-y-1.5">
                    <div className="font-semibold">Back Image (Optional)</div>
                    {backPreviewUrl ? (
                      <img
                        src={backPreviewUrl}
                        alt="Back preview"
                        className="w-full h-20 object-cover rounded-xl"
                      />
                    ) : (
                      <label className="cursor-pointer block py-4 text-center rounded-xl border border-dashed border-[#CBD5E1] text-[#6B7482]">
                        + Add Back
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) processCapturedBlob(f, "back");
                            e.target.value = "";
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>

                {/* Editable Core Info */}
                <div className="rounded-[22px] bg-[#F3F5FA] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-[#4B5563]">
                      {draft.ocrSource === "qr" ? "QR Decoded" : "OCR Extracted"} •{" "}
                      {draft.statusLabel}
                    </span>
                    <div className="flex items-center gap-3">
                      {rawOcrLines.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowRawOcr((v) => !v)}
                          className="text-xs font-semibold text-[#6B7482]"
                        >
                          {showRawOcr ? "Hide OCR" : `OCR (${rawOcrLines.length})`}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setStep("capture")}
                        className="text-xs font-semibold text-[#326AFD] flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" /> Rescan
                      </button>
                    </div>
                  </div>

                  {showRawOcr && rawOcrLines.length > 0 && (
                    <pre className="rounded-xl bg-[#FFFFFF] p-2.5 text-xs font-mono text-[#4B5563] whitespace-pre-wrap max-h-32 overflow-y-auto">
                      {rawOcrLines.join("\n")}
                    </pre>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs text-[#6B7482] block mb-1">
                        Title
                      </label>
                      <input
                        type="text"
                        value={draft.title}
                        onChange={(e) =>
                          setDraft({ ...draft, title: e.target.value })
                        }
                        className="w-full px-3 py-2.5 rounded-xl bg-[#FFFFFF] text-sm font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-[#6B7482] block mb-1">
                        Holder Name
                      </label>
                      <input
                        type="text"
                        value={draft.holderName}
                        onChange={(e) =>
                          setDraft({ ...draft, holderName: e.target.value })
                        }
                        className="w-full px-3 py-2.5 rounded-xl bg-[#FFFFFF] text-sm font-semibold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-[#6B7482] block mb-1">
                      Primary Document Number
                    </label>
                    <input
                      type="text"
                      value={draft.primaryNumber}
                      onChange={(e) => {
                        const rawVal = e.target.value;
                        const formatted =
                          draft.type === "aadhaar"
                            ? formatAadhaarGroups(rawVal)
                            : rawVal;
                        setDraft({
                          ...draft,
                          primaryNumber: formatted,
                          maskedNumber: deriveMaskedNumber(
                            draft.type,
                            formatted
                          ),
                        });
                      }}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#FFFFFF] font-mono text-base font-bold"
                    />
                  </div>

                  {draft.fields.map((field, idx) => (
                    <div key={`${field.key}-${idx}`}>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs text-[#6B7482]">
                          {field.label}
                        </label>
                        {field.confidence && (
                          <span
                            className={`text-xs font-medium ${
                              field.confidence === "review"
                                ? "text-[#D97706]"
                                : "text-[#15803D]"
                            }`}
                          >
                            {field.confidence === "review" ? "Check" : "Verified"}
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        value={field.value}
                        onChange={(e) => {
                          const next = [...draft.fields];
                          next[idx] = { ...field, value: e.target.value };
                          setDraft({ ...draft, fields: next });
                        }}
                        className="w-full px-3 py-2.5 rounded-xl bg-[#FFFFFF] text-sm font-medium"
                      />
                    </div>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="tap-press w-full py-3.5 rounded-full bg-[#0C1419] text-[#FFFFFF] text-sm font-semibold disabled:opacity-60"
                >
                  {saving ? "Encrypting & Saving..." : "Save to Encrypted Vault"}
                </button>
              </form>
            )
          )}
        </div>
      </div>
    </div>
  );
}

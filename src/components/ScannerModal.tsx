"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  ChevronLeft,
  ImagePlus,
  Landmark,
  Pencil,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { DocType, FamilyProfile, VaultDocument } from "@/types/vault";
import {
  AADHAAR_GENDER_OPTIONS,
  classifyAndExtractDocument,
  deriveMaskedNumber,
  detectCardNetwork,
  DL_BLOOD_GROUP_OPTIONS,
  DL_COV_OPTIONS,
  formatDocDisplayNumber,
  INSURANCE_COVERAGE_OPTIONS,
  normalizeBloodGroup,
  normalizeCoverageType,
  normalizeGender,
  parseDlCovTokens,
  type ParsedDocumentDraft,
} from "@/lib/doc-parsers";
import {
  BANK_ACCOUNT_TYPES,
  detectBankTheme,
  maskAccountNumber,
} from "@/lib/bank-themes";
import { compressImageForVault } from "@/lib/image-preprocess";
import { extractPdfForScan } from "@/lib/pdf-reader";
import { runLocalDocumentScan } from "@/lib/ocr-client";
import { DocVaultNative, isNativeAndroid } from "@/lib/docvault-native";
import { ImageCropModal } from "@/components/ImageCropModal";
import { detectDateFieldMode, SmartDateInput } from "@/components/SmartDateInput";
import { normalizeVehicleReg } from "@/lib/vault-db";

interface ScannerModalProps {
  profiles: FamilyProfile[];
  defaultProfileId: string;
  nextOrderIndex: number;
  existingDocuments?: VaultDocument[];
  initialFile?: File | Blob | null;
  onClose: () => void;
  onOpenCertificateModal?: () => void;
  onSave: (
    doc: VaultDocument,
    frontBlob: Blob | null,
    backBlob: Blob | null,
    isUpdate?: boolean,
    pdfBlob?: Blob | null
  ) => Promise<void>;
}

function normalizeDocMatchKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function isMatchableDocKey(type: DocType, key: string): boolean {
  if (!key || key.length < 4) return false;
  // Avoid falsely merging two different masked Aadhaar cards that share only last 4 digits
  if (type === "aadhaar") {
    const unmasked = key.replace(/X/g, "");
    if (key.startsWith("XXXX") || unmasked.length < 12) return false;
  }
  return true;
}

function findExistingMatchingDoc(
  existingDocs: VaultDocument[],
  type: DocType,
  rawNumber: string,
  profileId: string
): VaultDocument | null {
  const targetKey = normalizeDocMatchKey(rawNumber);
  if (!isMatchableDocKey(type, targetKey)) return null;

  const matches = existingDocs.filter((d) => {
    if (d.type !== type) return false;
    const candidateRaw = d.primaryNumber || d.fields[0]?.value || "";
    const candidateKey = normalizeDocMatchKey(candidateRaw);
    return isMatchableDocKey(type, candidateKey) && candidateKey === targetKey;
  });

  if (matches.length === 0) return null;
  return matches.find((d) => d.profileId === profileId) || matches[0];
}

const DOC_TYPE_OPTIONS: Array<{
  type: DocType;
  preset?: "puc";
  label: string;
  hint: string;
}> = [
  { type: "aadhaar", label: "Aadhaar", hint: "UID, DOB, Address" },
  { type: "pan", label: "PAN Card", hint: "PAN, Father, DOB" },
  { type: "passport", label: "Passport", hint: "No., Expiry, Place" },
  { type: "dl", label: "Driving Lic.", hint: "DL No., Class, Blood" },
  { type: "rc", label: "Vehicle RC", hint: "Reg No., Fuel, Valid" },
  { type: "insurance", label: "Insurance", hint: "Policy, Expiry, RC" },
  { type: "other", preset: "puc", label: "PUC", hint: "Reg No., Valid Upto" },
  { type: "card", label: "Debit / Credit Card", hint: "Card No., Expiry, CVV" },
  { type: "bank", label: "Bank Account", hint: "A/C No., IFSC, Branch" },
  { type: "other", label: "Other ID", hint: "Custom ID fields" },
];

export function ScannerModal({
  profiles,
  defaultProfileId,
  nextOrderIndex,
  existingDocuments = [],
  initialFile = null,
  onClose,
  onOpenCertificateModal,
  onSave,
}: ScannerModalProps) {
  const [step, setStep] = useState<"quick" | "capture" | "review">("quick");
  const [preferredType, setPreferredType] = useState<DocType | undefined>(undefined);
  const [preferredPreset, setPreferredPreset] = useState<"puc" | undefined>(undefined);
  const orderedProfiles = useMemo(() => {
    const isSelf = (p: FamilyProfile) =>
      p.relation === "Self" || p.id === "profile-self";
    return [...profiles].sort((a, b) => {
      const aSelf = isSelf(a) ? 0 : 1;
      const bSelf = isSelf(b) ? 0 : 1;
      return aSelf - bSelf;
    });
  }, [profiles]);

  const [typeSwitcherOpen, setTypeSwitcherOpen] = useState(false);
  const [profileId, setProfileId] = useState<string>(defaultProfileId);

  const [frontBlob, setFrontBlob] = useState<Blob | null>(null);
  const [originalFrontBlob, setOriginalFrontBlob] = useState<Blob | null>(null);
  const [backBlob, setBackBlob] = useState<Blob | null>(null);
  const [pendingPdfBlob, setPendingPdfBlob] = useState<Blob | null>(null);
  const [lastExtractedLines, setLastExtractedLines] = useState<string[]>([]);
  const [linkedRcId, setLinkedRcId] = useState<string>("");
  const [frontPreviewUrl, setFrontPreviewUrl] = useState<string | null>(null);
  const [backPreviewUrl, setBackPreviewUrl] = useState<string | null>(null);

  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState("");
  const [scanError, setScanError] = useState("");
  const [draft, setDraft] = useState<ParsedDocumentDraft | null>(null);
  const [confirmAccountNumber, setConfirmAccountNumber] = useState("");
  const [saving, setSaving] = useState(false);
  const [previewSide, setPreviewSide] = useState<"front" | "back" | null>(null);
  const [closingPreview, setClosingPreview] = useState(false);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [cropPendingBlob, setCropPendingBlob] = useState<Blob | null>(null);
  const [showBackSourcePicker, setShowBackSourcePicker] = useState(false);
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);

  function closePreviewLightbox() {
    if (closingPreview) return;
    setClosingPreview(true);
    window.setTimeout(() => {
      setPreviewSide(null);
      setClosingPreview(false);
    }, 180);
  }

  // Live camera state
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (initialFile) {
      void processCapturedBlob(initialFile, "front");
    }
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
      setOriginalFrontBlob(blob);
      await processCapturedBlob(blob, "front");
    }
  }

  async function handleSmartDocumentScan() {
    setScanError("");
    try {
      const res = await DocVaultNative.scanDocument();
      const raw = atob(res.base64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const blob = new Blob([bytes], { type: "image/jpeg" });
      await processCapturedBlob(blob, "front");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (!/cancel/i.test(msg)) {
        setScanError(msg || "Smart scanner unavailable — use Camera or Upload.");
      }
    }
  }

  async function processCapturedBlob(
    blob: Blob,
    side: "front" | "back",
    scanOnly = false
  ) {
    setScanError("");
    const isPdf =
      blob.type === "application/pdf" ||
      (blob instanceof File && blob.name.toLowerCase().endsWith(".pdf"));

    if (isPdf && blob.size > 10 * 1024 * 1024) {
      setScanError(
        "PDF is larger than 10 MB. Please upload a smaller/compressed PDF or a screenshot."
      );
      return;
    }

    let scanTargetBlob = blob;
    let pdfTextLines: string[] | null = null;
    let pdfResPages: Awaited<ReturnType<typeof extractPdfForScan>>["pages"] | undefined;

    setScanning(true);
    try {
      if (isPdf && side === "front") {
        setPendingPdfBlob(blob);
        const pdfRes = await extractPdfForScan(blob, setScanStatus);
        scanTargetBlob = pdfRes.previewBlob;
        if (pdfRes.isDigitalText) {
          pdfTextLines = pdfRes.lines;
          pdfResPages = pdfRes.pages;
        }
      } else if (side === "front") {
        setPendingPdfBlob(null);
      }

      if (!scanOnly) {
        const compressed = await compressImageForVault(scanTargetBlob, 1600, 0.85);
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
      }

      let parsed: ParsedDocumentDraft;
      if (pdfTextLines) {
        setLastExtractedLines(pdfTextLines);
        setScanStatus("Extracting policy fields from PDF...");
        parsed = classifyAndExtractDocument(
          pdfTextLines,
          null,
          preferredType,
          pdfResPages
        );
        parsed = { ...parsed, ocrSource: "pdf" };
      } else {
        setScanStatus("Running local QR & PP-OCR...");
        const result = await runLocalDocumentScan(scanTargetBlob, (stage) =>
          setScanStatus(stage)
        );
        setLastExtractedLines(result.lines);
        parsed =
          preferredPreset === "puc"
            ? classifyAndExtractDocument(["POLLUTION", ...result.lines], result.qrText)
            : classifyAndExtractDocument(
                result.lines,
                result.qrText,
                preferredType
              );
      }

      if (parsed.unidentified && !preferredType) {
        setScanError(
          "Unable to identify document automatically. Please choose the document type below."
        );
        setDraft(parsed);
        setTypeSwitcherOpen(true);
        setStep("review");
        return;
      }

      // Auto-match Vehicle Insurance / PUC -> existing RC by normalized registration number
      const isPucParsed =
        parsed.type === "other" &&
        parsed.category === "vehicle" &&
        (parsed.badge?.toUpperCase() === "PUC" || /\bPUC\b/i.test(parsed.title));
      if (parsed.type === "insurance" || isPucParsed) {
        const vehNo =
          parsed.fields.find((f) => f.key === "vehicle_number" || f.key === "reg_no")?.value || "";
        const normVeh = normalizeVehicleReg(vehNo);
        const matchedRc = normVeh
          ? existingDocuments.find(
              (d) =>
                d.type === "rc" && normalizeVehicleReg(d.primaryNumber) === normVeh
            )
          : undefined;
        if (matchedRc) {
          setLinkedRcId(matchedRc.id);
          setProfileId(matchedRc.profileId);
          const rcBase = matchedRc.title.replace(/\s*RC$/i, "").trim();
          if (rcBase && parsed.type === "insurance") {
            parsed = { ...parsed, title: `${rcBase} Insurance` };
          }
        } else {
          setLinkedRcId("");
        }
      } else {
        setLinkedRcId("");
      }

      setDraft(parsed);
      setTypeSwitcherOpen(false);
      setConfirmAccountNumber("");

      // Suggest profile if holder name matches a family member (unless matched RC already set it)
      if (parsed.type !== "insurance") {
        const holderLower = parsed.holderName.toLowerCase();
        const matchedProfile = profiles.find((p) =>
          holderLower.includes(p.name.toLowerCase())
        );
        if (matchedProfile) {
          setProfileId(matchedProfile.id);
        }
      }

      setStep("review");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.startsWith("PDF_PASSWORD_PROTECTED:")) {
        setPendingPdfBlob(null);
        setFrontBlob(null);
        if (frontPreviewUrl) {
          URL.revokeObjectURL(frontPreviewUrl);
          setFrontPreviewUrl(null);
        }
        setScanError(msg.replace("PDF_PASSWORD_PROTECTED:", "").trim());
        return;
      }
      setScanError(
        err instanceof Error
          ? `${err.message} You can still enter fields manually.`
          : "Could not auto-extract text."
      );
      setDraft(classifyAndExtractDocument([], null, preferredType));
      setConfirmAccountNumber("");
      setStep("review");
    } finally {
      setScanning(false);
      setScanStatus("");
    }
  }

  function applyDocumentTypeSwitch(targetType: DocType, targetPreset?: "puc") {
    setPreferredType(targetType);
    setPreferredPreset(targetPreset);
    setScanError("");
    setConfirmAccountNumber("");

    let nextParsed =
      targetPreset === "puc"
        ? classifyAndExtractDocument(["POLLUTION", ...lastExtractedLines], null)
        : classifyAndExtractDocument(lastExtractedLines, null, targetType);

    const isPucNext =
      nextParsed.type === "other" &&
      nextParsed.category === "vehicle" &&
      (nextParsed.badge?.toUpperCase() === "PUC" || /\bPUC\b/i.test(nextParsed.title));

    if (nextParsed.type === "insurance" || isPucNext) {
      const vehNo =
        nextParsed.fields.find((f) => f.key === "vehicle_number" || f.key === "reg_no")?.value ||
        "";
      const normVeh = normalizeVehicleReg(vehNo);
      const matchedRc = normVeh
        ? existingDocuments.find(
            (d) => d.type === "rc" && normalizeVehicleReg(d.primaryNumber) === normVeh
          )
        : undefined;
      if (matchedRc) {
        setLinkedRcId(matchedRc.id);
        setProfileId(matchedRc.profileId);
        const rcBase = matchedRc.title.replace(/\s*RC$/i, "").trim();
        if (rcBase && nextParsed.type === "insurance") {
          nextParsed = { ...nextParsed, title: `${rcBase} Insurance` };
        }
      } else {
        setLinkedRcId("");
      }
    } else {
      setLinkedRcId("");
    }

    setDraft({
      ...nextParsed,
      ocrSource: pendingPdfBlob ? "pdf" : lastExtractedLines.length > 0 ? "ocr" : "manual",
    });
    setTypeSwitcherOpen(false);
  }

  function startManualEntry(typeOverride?: DocType, presetOverride?: "puc") {
    const targetPreset = presetOverride ?? (typeOverride ? undefined : preferredPreset);
    const targetType = typeOverride || preferredType || "aadhaar";
    applyDocumentTypeSwitch(targetType, targetPreset);
    setStep("review");
  }

  function getBankFieldValue(key: string): string {
    return draft?.fields.find((f) => f.key === key)?.value || "";
  }

  function setBankFieldValue(key: string, value: string) {
    if (!draft) return;
    const nextFields = draft.fields.map((f) =>
      f.key === key
        ? {
            ...f,
            value,
            maskedValue: key === "account_no" ? maskAccountNumber(value) : f.maskedValue,
          }
        : f
    );

    let nextTitle = draft.title;
    let nextBadge = draft.badge;
    let nextIssuer = draft.issuer;
    let nextStatus = draft.statusLabel;

    if (key === "ifsc") {
      const upperIfsc = value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 11);
      const bankIdx = nextFields.findIndex((f) => f.key === "bank_name");
      const ifscIdx = nextFields.findIndex((f) => f.key === "ifsc");
      if (ifscIdx >= 0) nextFields[ifscIdx] = { ...nextFields[ifscIdx], value: upperIfsc };
      const detected = detectBankTheme(upperIfsc);
      if (detected.id !== "generic") {
        if (bankIdx >= 0) nextFields[bankIdx] = { ...nextFields[bankIdx], value: detected.bankName };
        nextTitle = detected.bankName;
      }
      nextStatus = /^[A-Z]{4}0[A-Z0-9]{6}$/.test(upperIfsc)
        ? "IFSC Valid"
        : "Verify IFSC";
    }

    if (key === "bank_name") {
      nextTitle = value.trim() || "Bank Account";
    }

    if (key === "account_type") {
      nextBadge = value || "Savings";
    }

    const bankLabel =
      nextFields.find((f) => f.key === "bank_name")?.value || nextTitle || "Bank";
    const accTypeLabel =
      nextFields.find((f) => f.key === "account_type")?.value || nextBadge || "Savings";
    nextIssuer = `${bankLabel.toUpperCase()} • ${accTypeLabel.toUpperCase()}`;

    setDraft({
      ...draft,
      title: nextTitle,
      badge: nextBadge,
      issuer: nextIssuer,
      statusLabel: nextStatus,
      fields: nextFields,
    });
  }

  const matchingExistingDoc = useMemo(() => {
    if (!draft) return null;
    const rawNum = draft.primaryNumber || draft.fields[0]?.value || "";
    return findExistingMatchingDoc(existingDocuments, draft.type, rawNum, profileId);
  }, [draft, existingDocuments, profileId]);

  const isPucDraft = Boolean(
    draft &&
      draft.type === "other" &&
      draft.category === "vehicle" &&
      (draft.badge?.toUpperCase() === "PUC" || /\bPUC\b/i.test(draft.title))
  );

  // Detect existing Insurance or PUC for the same vehicle (renewal replacement)
  const renewalTargetDoc = useMemo(() => {
    if (!draft || matchingExistingDoc) return null;
    if (draft.type !== "insurance" && !isPucDraft) return null;

    const vehNo =
      draft.fields.find((f) => f.key === "vehicle_number" || f.key === "reg_no")?.value || "";
    const normVeh = normalizeVehicleReg(vehNo);
    const linkedRc = linkedRcId
      ? existingDocuments.find((d) => d.id === linkedRcId && d.type === "rc")
      : undefined;
    const rcNorm = linkedRc ? normalizeVehicleReg(linkedRc.primaryNumber) : "";
    const targetVeh = normVeh || rcNorm;

    const pool = existingDocuments.filter((d) => {
      if (draft.type === "insurance") return d.type === "insurance";
      return (
        d.type === "other" &&
        d.category === "vehicle" &&
        (d.badge?.toUpperCase() === "PUC" || /\bPUC\b/i.test(d.title))
      );
    });

    const matches = pool.filter((d) => {
      if (linkedRcId && d.linkedDocId === linkedRcId) return true;
      if (!targetVeh) return false;
      const dVeh =
        d.fields.find((f) => f.key === "vehicle_number" || f.key === "reg_no")?.value ||
        d.maskedNumber ||
        "";
      return normalizeVehicleReg(dVeh) === targetVeh;
    });

    return matches[0] || null;
  }, [draft, matchingExistingDoc, isPucDraft, existingDocuments, linkedRcId]);

  async function handleSaveDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;

    const allowWithoutFrontImage =
      draft.type === "bank" ||
      (draft.type === "card" && draft.ocrSource === "manual");
    if (!allowWithoutFrontImage && !frontBlob && !matchingExistingDoc?.hasFrontImage) {
      setScanError("Please add a Front Image.");
      return;
    }

    if (draft.type === "card") {
      const cardDigits = (
        draft.fields.find((f) => f.key === "card_no")?.value ||
        draft.primaryNumber ||
        ""
      ).replace(/\D/g, "");
      const expiryVal = (
        draft.fields.find((f) => f.key === "expiry")?.value ||
        draft.expiryDate ||
        ""
      ).trim();
      const networkVal = (
        draft.fields.find((f) => f.key === "network")?.value || ""
      ).trim();

      if (!draft.title.trim()) {
        setScanError("Please enter a Title (e.g. Axis Flipkart Credit Card).");
        return;
      }
      if (!draft.holderName.trim()) {
        setScanError("Please enter the Holder Name as on the card.");
        return;
      }
      if (cardDigits.length < 13 || cardDigits.length > 16) {
        setScanError("Please enter a valid Card Number (13–16 digits).");
        return;
      }
      if (!expiryVal) {
        setScanError("Please enter the Card Expiry (MM/YY).");
        return;
      }
      if (!networkVal) {
        setScanError("Please enter the Card Network (e.g. Visa, RuPay).");
        return;
      }
    }

    if (draft.type === "aadhaar") {
      const uidDigits = (
        draft.fields.find((f) => f.key === "aadhaar_no")?.value ||
        draft.primaryNumber ||
        ""
      ).replace(/\D/g, "");
      const dobVal = (
        draft.fields.find((f) => f.key === "dob")?.value || ""
      ).trim();
      const genderVal = (
        draft.fields.find((f) => f.key === "gender")?.value || ""
      ).trim();

      if (!draft.holderName.trim()) {
        setScanError("Please enter Holder Name as on Aadhaar.");
        return;
      }
      if (uidDigits.length !== 12 && !/XXXX/i.test(draft.primaryNumber)) {
        setScanError("Please enter a valid 12-digit Aadhaar Number.");
        return;
      }
      if (!dobVal) {
        setScanError("Please enter Date of Birth (DOB).");
        return;
      }
      if (!genderVal) {
        setScanError("Please select Gender.");
        return;
      }
    }

    if (draft.type === "pan") {
      const panVal = (
        draft.fields.find((f) => f.key === "pan_no")?.value ||
        draft.primaryNumber ||
        ""
      )
        .trim()
        .toUpperCase();
      const fatherVal = (
        draft.fields.find((f) => f.key === "father_name")?.value || ""
      ).trim();
      const dobVal = (
        draft.fields.find((f) => f.key === "dob")?.value || ""
      ).trim();

      if (!draft.holderName.trim()) {
        setScanError("Please enter Holder Name as on PAN.");
        return;
      }
      if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panVal)) {
        setScanError("Please enter a valid 10-character PAN (e.g. ABCDE1234F).");
        return;
      }
      if (!fatherVal) {
        setScanError("Please enter Father's Name.");
        return;
      }
      if (!dobVal) {
        setScanError("Please enter Date of Birth.");
        return;
      }
    }

    if (draft.type === "passport") {
      const ppVal = (
        draft.fields.find((f) => f.key === "passport_no")?.value ||
        draft.primaryNumber ||
        ""
      )
        .trim()
        .toUpperCase();
      const dobVal = (
        draft.fields.find((f) => f.key === "dob")?.value || ""
      ).trim();
      const expVal = (
        draft.fields.find((f) => f.key === "expiry")?.value ||
        draft.expiryDate ||
        ""
      ).trim();
      const natVal = (
        draft.fields.find((f) => f.key === "nationality")?.value || ""
      ).trim();

      if (!draft.holderName.trim()) {
        setScanError("Please enter Holder Name as on Passport.");
        return;
      }
      if (!/^([A-Z]{2}\d{6}|[A-Z][1-9]\d{6})$/.test(ppVal)) {
        setScanError("Please enter a valid 8-character Passport Number (e.g. Z1234567).");
        return;
      }
      if (!dobVal) {
        setScanError("Please enter Date of Birth.");
        return;
      }
      if (!expVal) {
        setScanError("Please enter Date of Expiry.");
        return;
      }
      if (!natVal) {
        setScanError("Please enter Nationality.");
        return;
      }
    }

    if (draft.type === "dl") {
      const dlVal = (
        draft.fields.find((f) => f.key === "dl_no")?.value ||
        draft.primaryNumber ||
        ""
      ).trim();
      const validTillVal = (
        draft.fields.find((f) => f.key === "valid_till")?.value ||
        draft.expiryDate ||
        ""
      ).trim();
      const covVal = (
        draft.fields.find((f) => f.key === "cov")?.value || ""
      ).trim();

      if (!draft.holderName.trim()) {
        setScanError("Please enter Holder Name as on Driving Licence.");
        return;
      }
      if (!dlVal || dlVal.length < 5) {
        setScanError("Please enter a valid DL Number.");
        return;
      }
      if (!validTillVal) {
        setScanError("Please enter Valid Till date.");
        return;
      }
      if (!covVal) {
        setScanError("Please select at least one Vehicle Class.");
        return;
      }
    }

    if (draft.type === "rc") {
      const regVal = (
        draft.fields.find((f) => f.key === "reg_no")?.value ||
        draft.primaryNumber ||
        ""
      ).trim();
      const validUptoVal = (
        draft.fields.find((f) => f.key === "valid_upto")?.value ||
        draft.expiryDate ||
        ""
      ).trim();

      if (!draft.title.trim()) {
        setScanError("Please enter Vehicle / Model Name.");
        return;
      }
      if (!draft.holderName.trim()) {
        setScanError("Please enter Owner Name as on RC.");
        return;
      }
      if (regVal.replace(/\s+/g, "").length < 6) {
        setScanError("Please enter a valid Registration Number (e.g. KA 05 MM 4262).");
        return;
      }
      if (!validUptoVal) {
        setScanError("Please enter Validity date.");
        return;
      }
    }

    if (draft.type === "insurance") {
      const policyVal = (
        draft.fields.find((f) => f.key === "policy_no")?.value ||
        draft.primaryNumber ||
        ""
      ).trim();
      const endDateVal = (
        draft.fields.find((f) => f.key === "end_date")?.value ||
        draft.expiryDate ||
        ""
      ).trim();
      const vehVal = (
        draft.fields.find((f) => f.key === "vehicle_number")?.value || ""
      ).trim();
      const insurerVal = (
        draft.fields.find((f) => f.key === "insurer")?.value || ""
      ).trim();

      if (!draft.title.trim()) {
        setScanError("Please enter a Title (e.g. Swift Insurance / Tata AIG).");
        return;
      }
      if (!draft.holderName.trim()) {
        setScanError("Please enter the Policy Holder Name.");
        return;
      }
      if (policyVal.length < 5) {
        setScanError("Please enter a valid Policy Number.");
        return;
      }
      if (!endDateVal) {
        setScanError("Please enter the Policy End Date.");
        return;
      }
      if (vehVal.replace(/\s+/g, "").length < 6) {
        setScanError("Please enter a valid Vehicle Number (e.g. KA 05 MM 4262).");
        return;
      }
      if (!insurerVal) {
        setScanError("Please enter the Insurer name.");
        return;
      }
    }

    if (isPucDraft) {
      const regVal = (
        draft.fields.find((f) => f.key === "reg_no")?.value || ""
      ).trim();
      const validUptoVal = (
        draft.fields.find((f) => f.key === "valid_upto")?.value ||
        draft.expiryDate ||
        ""
      ).trim();

      if (!draft.holderName.trim()) {
        setScanError("Please enter Owner Name.");
        return;
      }
      if (regVal.replace(/\s+/g, "").length < 6) {
        setScanError("Please enter a valid Vehicle Reg No (e.g. KA 05 MM 4262).");
        return;
      }
      if (!validUptoVal) {
        setScanError("Please enter Valid Upto date.");
        return;
      }
    }

    if (draft.type === "bank") {
      const cleanAcc = draft.primaryNumber.replace(/\s+/g, "");
      const cleanConfirm = confirmAccountNumber.replace(/\s+/g, "");
      const bankNameVal = (
        draft.fields.find((f) => f.key === "bank_name")?.value || ""
      ).trim();
      const ifscVal = (
        draft.fields.find((f) => f.key === "ifsc")?.value || ""
      )
        .trim()
        .toUpperCase();
      if (!bankNameVal && !ifscVal) {
        setScanError("Please enter the Bank Name.");
        return;
      }
      if (!draft.holderName.trim()) {
        setScanError("Please enter the Account Holder Name.");
        return;
      }
      if (!cleanAcc) {
        setScanError("Please enter the Account Number.");
        return;
      }
      if (cleanAcc !== cleanConfirm) {
        setScanError("Account Number and Confirm Account Number must match.");
        return;
      }
      if (ifscVal && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscVal)) {
        setScanError("Please enter a valid 11-character IFSC Code (e.g. HDFC0001234).");
        return;
      }
    }

    setScanError("");
    setShowSaveConfirm(true);
  }

  async function executeSaveDocument(replaceRenewal = true) {
    if (!draft) return;
    setShowSaveConfirm(false);
    setSaving(true);
    try {
      const now = Date.now();
      const primaryField = draft.fields[0]?.value || draft.primaryNumber;
      const existing = matchingExistingDoc || (replaceRenewal ? renewalTargetDoc : null);
      const endDateField =
        draft.type === "insurance"
          ? draft.fields.find((f) => f.key === "end_date")?.value?.trim()
          : undefined;
      const resolvedExpiry = endDateField || draft.expiryDate;
      const doc: VaultDocument = {
        id: existing ? existing.id : `doc-${crypto.randomUUID().slice(0, 8)}`,
        profileId,
        type: draft.type,
        category: draft.category,
        title: draft.title.trim() || "Document",
        issuer: draft.issuer,
        holderName: draft.holderName.trim() || "Holder",
        primaryNumber: draft.primaryNumber || primaryField,
        maskedNumber:
          draft.maskedNumber || draft.primaryNumber || primaryField || "Saved",
        expiryDate: resolvedExpiry,
        badge: draft.badge,
        statusLabel: draft.statusLabel,
        fields: draft.fields.filter((f) => f.label.trim()),
        hasFrontImage: Boolean(frontBlob) || Boolean(matchingExistingDoc?.hasFrontImage),
        hasBackImage: Boolean(backBlob) || Boolean(matchingExistingDoc?.hasBackImage),
        hasPdfAttachment: Boolean(pendingPdfBlob) || Boolean(matchingExistingDoc?.hasPdfAttachment),
        linkedDocId:
          draft.type === "insurance" || isPucDraft
            ? linkedRcId || existing?.linkedDocId
            : existing?.linkedDocId,
        ocrSource: draft.ocrSource,
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now,
        orderIndex: existing ? existing.orderIndex : nextOrderIndex,
      };
      await onSave(doc, frontBlob, backBlob, Boolean(existing), pendingPdfBlob);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose();
        }
      }}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 modal-backdrop-in"
    >
      <div
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl modal-sheet-in"
        style={{
          backgroundColor: "var(--bg-sheet)",
          color: "var(--text-primary)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        {/* Header */}
        <div
          className="px-5 pt-5 pb-3 flex items-center justify-between gap-2"
          style={{ borderBottom: "1px solid var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2 min-w-0">
            {step !== "quick" && (
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setScanError("");
                  if (step === "review") {
                    setStep(
                      draft?.ocrSource === "manual" && draft.type === "bank"
                        ? "quick"
                        : "capture"
                    );
                  } else {
                    setStep("quick");
                  }
                }}
                aria-label="Back"
                className="tap-press w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                }}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-lg font-bold truncate" style={{ color: "var(--text-primary)" }}>
                {step === "quick"
                  ? "Add document"
                  : step === "capture"
                  ? preferredPreset === "puc"
                    ? "Scan PUC Certificate"
                    : preferredType
                      ? `Scan ${
                          DOC_TYPE_OPTIONS.find(
                            (o) => o.type === preferredType && !o.preset
                          )?.label || "Document"
                        }`
                      : "Scan Any Document"
                  : draft?.ocrSource === "manual"
                  ? draft.type === "card"
                    ? "Enter Debit / Credit Card"
                    : draft.type === "rc"
                      ? "Enter Vehicle RC"
                      : draft.type === "insurance"
                        ? "Enter Insurance"
                        : draft.title
                          ? `Enter ${draft.title}`
                          : "Enter Document Details"
                  : "Verify Extracted Data"}
              </h2>
              <p className="text-xs truncate" style={{ color: "var(--text-secondary)" }}>
                {step === "quick"
                  ? "Saved & encrypted only on this phone"
                  : "100% on-device QR + PP-OCR — zero cloud upload"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="tap-press w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{
              backgroundColor: "var(--bg-card)",
              color: "var(--text-primary)",
            }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto overflow-x-hidden space-y-4">
          {step === "quick" ? (
            <>
              {/* Hero Auto-Scan Card */}
              <button
                type="button"
                onClick={() => {
                  setPreferredType(undefined);
                  setPreferredPreset(undefined);
                  setScanError("");
                  setStep("capture");
                }}
                className="tap-press w-full rounded-[20px] p-3.5 text-left flex items-center justify-between gap-3"
                style={{
                  background:
                    "linear-gradient(135deg, rgba(16, 185, 129, 0.16) 0%, rgba(50, 106, 253, 0.12) 100%)",
                  border: "1px solid rgba(110, 231, 183, 0.36)",
                }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-md"
                    style={{
                      background: "linear-gradient(135deg, #6EE7B7 0%, #10B981 100%)",
                      color: "#06281C",
                    }}
                  >
                    <ScanLine className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold leading-tight truncate">
                      Scan or Upload Any ID
                    </div>
                    <div
                      className="text-[11px] truncate mt-0.5"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Camera, Gallery, PDF or QR • Auto-detects
                    </div>
                  </div>
                </div>
                <span className="text-base font-bold text-[#34D399] shrink-0">›</span>
              </button>

              {/* IDENTITY */}
              <div className="space-y-1.5">
                <div
                  className="text-[10.5px] font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Identity
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    {
                      type: "aadhaar" as DocType,
                      label: "Aadhaar",
                      grad: "linear-gradient(135deg, #F97316, #EA580C)",
                      svg: (
                        <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" className="w-4 h-4">
                          <path d="M12 11a3 3 0 0 1 3 3v2" />
                          <path d="M9 14a3 3 0 0 1 3-3" />
                          <path d="M6.5 13a5.5 5.5 0 0 1 11 0v3" />
                          <path d="M12 5a7.5 7.5 0 0 1 7.5 7.5V16" />
                          <path d="M4.5 12.5A7.5 7.5 0 0 1 12 5" />
                        </svg>
                      ),
                    },
                    {
                      type: "pan" as DocType,
                      label: "PAN Card",
                      grad: "linear-gradient(135deg, #3B82F6, #1D4ED8)",
                      svg: (
                        <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                          <rect x="3" y="5" width="18" height="14" rx="3" />
                          <circle cx="8.5" cy="11.5" r="2" />
                          <path d="M13.5 10h4.5M13.5 13.5h3" />
                        </svg>
                      ),
                    },
                    {
                      type: "passport" as DocType,
                      label: "Passport",
                      grad: "linear-gradient(135deg, #6366F1, #4338CA)",
                      svg: (
                        <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                          <rect x="5" y="3" width="14" height="18" rx="2.5" />
                          <circle cx="12" cy="10.5" r="3" />
                          <path d="M9 16.5h6" />
                        </svg>
                      ),
                    },
                    {
                      type: "dl" as DocType,
                      label: "Driving Licence",
                      grad: "linear-gradient(135deg, #F59E0B, #D97706)",
                      svg: (
                        <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                          <circle cx="12" cy="12" r="8" />
                          <circle cx="12" cy="12" r="2" />
                          <path d="M12 14v6M6.5 9.5l4 2M17.5 9.5l-4 2" />
                        </svg>
                      ),
                    },
                  ].map((item) => (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => {
                        setPreferredType(item.type);
                        setPreferredPreset(undefined);
                        setScanError("");
                        setStep("capture");
                      }}
                      className="tap-press rounded-2xl px-3 py-2.5 text-left flex items-center gap-2.5"
                      style={{
                        backgroundColor: "var(--bg-card)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <span
                        className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
                        style={{
                          background: item.grad,
                          boxShadow:
                            "0 4px 10px rgba(0,0,0,0.28), inset 0 1px 1px rgba(255,255,255,0.4)",
                        }}
                      >
                        {item.svg}
                      </span>
                      <span className="text-[13px] font-semibold truncate">
                        {item.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* VEHICLE */}
              <div className="space-y-1.5">
                <div
                  className="text-[10.5px] font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Vehicle
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    {
                      type: "rc" as DocType,
                      preset: undefined,
                      label: "Vehicle RC",
                      grad: "linear-gradient(135deg, #10B981, #047857)",
                      svg: (
                        <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                          <path d="M5 14l1.5-4.5A2 2 0 0 1 8.4 8h7.2a2 2 0 0 1 1.9 1.5L19 14" />
                          <rect x="3" y="13" width="18" height="5" rx="2" />
                        </svg>
                      ),
                    },
                    {
                      type: "insurance" as DocType,
                      preset: undefined,
                      label: "Insurance",
                      grad: "linear-gradient(135deg, #14B8A6, #0F766E)",
                      svg: (
                        <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                          <path d="M12 3l7 3v5c0 4.5-3 8.2-7 9.8C8 19.2 5 15.5 5 11V6l7-3z" />
                          <path d="M9.5 12l1.8 1.8 3.5-3.8" />
                        </svg>
                      ),
                    },
                    {
                      type: "other" as DocType,
                      preset: "puc" as const,
                      label: "PUC",
                      grad: "linear-gradient(135deg, #22C55E, #15803D)",
                      svg: (
                        <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                          <path d="M19 5c-6 0-11 3.5-11 10a4 4 0 0 0 4 4c5.5 0 7-6 7-14z" />
                          <path d="M8 19c1.5-3 4-5.5 7-7" />
                        </svg>
                      ),
                    },
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        setPreferredType(item.type);
                        setPreferredPreset(item.preset);
                        setScanError("");
                        setStep("capture");
                      }}
                      className="tap-press rounded-2xl px-2 py-3 flex flex-col items-center justify-center gap-1.5 text-center"
                      style={{
                        backgroundColor: "var(--bg-card)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <span
                        className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
                        style={{
                          background: item.grad,
                          boxShadow:
                            "0 4px 10px rgba(0,0,0,0.28), inset 0 1px 1px rgba(255,255,255,0.4)",
                        }}
                      >
                        {item.svg}
                      </span>
                      <span className="text-[12.5px] font-semibold truncate w-full">
                        {item.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* MONEY */}
              <div className="space-y-1.5">
                <div
                  className="text-[10.5px] font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Money
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => startManualEntry("bank")}
                    className="tap-press rounded-2xl px-3 py-2.5 text-left flex items-center gap-2.5"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <span
                      className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
                      style={{
                        background: "linear-gradient(135deg, #06B6D4, #0E7490)",
                        boxShadow:
                          "0 4px 10px rgba(0,0,0,0.28), inset 0 1px 1px rgba(255,255,255,0.4)",
                      }}
                    >
                      <Landmark className="w-4 h-4 text-white" />
                    </span>
                    <span className="text-[13px] font-semibold truncate">
                      Bank Account
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPreferredType("card");
                      setPreferredPreset(undefined);
                      setScanError("");
                      setStep("capture");
                    }}
                    className="tap-press rounded-2xl px-3 py-2.5 text-left flex items-center gap-2.5"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <span
                      className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
                      style={{
                        background: "linear-gradient(135deg, #EC4899, #BE185D)",
                        boxShadow:
                          "0 4px 10px rgba(0,0,0,0.28), inset 0 1px 1px rgba(255,255,255,0.4)",
                      }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                        <rect x="3" y="5" width="18" height="14" rx="3" />
                        <path d="M3 10h18" />
                        <path d="M7 15h4" />
                      </svg>
                    </span>
                    <span className="text-[13px] font-semibold truncate">
                      Card
                    </span>
                  </button>
                </div>
              </div>

              {/* OTHER DOCUMENTS */}
              {onOpenCertificateModal && (
                <div className="space-y-1.5">
                  <div
                    className="text-[10.5px] font-bold uppercase tracking-wider"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Other Documents
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenCertificateModal();
                    }}
                    className="tap-press w-full rounded-[20px] px-4 py-3 text-left flex items-center justify-between gap-3"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      border: "1px solid rgba(16, 185, 129, 0.35)",
                    }}
                  >
                    <div className="min-w-0">
                      <div className="text-[13px] font-extrabold text-[#10B981]">
                        Certificate or Paper Document
                      </div>
                      <div
                        className="text-[11px] truncate mt-0.5"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        Birth, Marriage, Markscards, Degree, Property, …
                      </div>
                    </div>
                    <span className="text-xs font-bold text-[#10B981] shrink-0">
                      Upload ›
                    </span>
                  </button>
                </div>
              )}

              {/* 100% On-Device Privacy Trust Bar */}
              <div
                className="rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5"
                style={{
                  backgroundColor: "rgba(16, 185, 129, 0.1)",
                  border: "1px solid rgba(16, 185, 129, 0.24)",
                }}
              >
                <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0" />
                <p className="text-[11px] leading-snug" style={{ color: "var(--text-secondary)" }}>
                  <strong className="text-[#059669]">100% On-Device:</strong> Scanned &amp; encrypted locally. Your documents never leave this phone.
                </p>
              </div>
            </>
          ) : step === "capture" ? (
            <>
              {/* Optional Doc Type Hint */}
              <div className="space-y-2">
                <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                  Document Type (Optional — auto-detected)
                </span>
                <div className="flex flex-wrap items-center gap-1.5 pb-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPreferredType(undefined);
                      setPreferredPreset(undefined);
                    }}
                    className="px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition"
                    style={
                      !preferredType && !preferredPreset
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
                    Auto
                  </button>
                  {DOC_TYPE_OPTIONS.map((opt) => {
                    const isSelected =
                      preferredType === opt.type &&
                      (opt.preset ? preferredPreset === opt.preset : !preferredPreset);
                    return (
                      <button
                        key={`${opt.type}-${opt.preset || opt.label}`}
                        type="button"
                        onClick={() => {
                          setPreferredType(opt.type);
                          setPreferredPreset(opt.preset);
                        }}
                        className="px-3 py-1.5 rounded-full text-xs font-medium shrink-0 transition"
                        style={
                          isSelected
                            ? { backgroundColor: "#326AFD", color: "#FFFFFF" }
                            : {
                                backgroundColor: "var(--bg-card)",
                                color: "var(--text-primary)",
                              }
                        }
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Camera Preview or Viewfinder */}
              {cameraOpen ? (
                <div className="relative rounded-[22px] overflow-hidden bg-[#0B0D12] aspect-[1.58/1]">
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
                      className="px-3.5 py-2 rounded-full bg-black/75 text-white text-xs font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={captureFrameFromLiveCamera}
                      className="px-5 py-2 rounded-full bg-[#92EC47] text-[#0F1115] text-xs font-bold shadow"
                    >
                      Capture Card
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  className="rounded-[22px] border-2 border-dashed border-[#326AFD]/45 p-5 text-center space-y-2.5"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  {scanning ? (
                    <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
                      <span className="scan-orb-ring1 absolute inset-0 rounded-full border-[2.5px] border-transparent border-t-[#38BDF8] border-r-[#326AFD]" />
                      <span className="scan-orb-ring2 absolute inset-[7px] rounded-full border-2 border-transparent border-b-[#10B981] border-l-[#60A5FA]" />
                      <div
                        className="scan-orb-core w-8.5 h-8.5 rounded-full text-white flex items-center justify-center shadow-[0_0_18px_rgba(50,106,253,0.75)]"
                        style={{
                          background: "radial-gradient(circle, #60A5FA, #326AFD)",
                        }}
                      >
                        <Sparkles className="w-4 h-4" />
                      </div>
                    </div>
                  ) : (
                    <div className="w-11 h-11 rounded-full bg-[#326AFD] text-white flex items-center justify-center mx-auto">
                      <Sparkles className="w-5 h-5" />
                    </div>
                  )}
                  <div className="text-sm font-semibold">
                    {scanning ? scanStatus || "Scanning locally..." : "Scan Front Side or QR Code"}
                  </div>
                  {scanning && (
                    <div className="w-3/4 h-1 rounded-full mx-auto overflow-hidden bg-black/10 dark:bg-white/10">
                      <div
                        className="scan-bar-sweep w-5/12 h-full rounded-full"
                        style={{
                          background: "linear-gradient(90deg, #326AFD, #38BDF8, #10B981)",
                        }}
                      />
                    </div>
                  )}
                  <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    Works in Airplane Mode. Aadhaar Secure QR &amp; Passport MRZ auto-validate.
                  </p>
                </div>
              )}

              {scanError && (
                <div
                  className="rounded-2xl px-3.5 py-2.5 text-xs font-medium"
                  style={{ backgroundColor: "rgba(239, 68, 68, 0.14)", color: "#EF4444" }}
                >
                  {scanError}
                </div>
              )}

              {/* Capture Actions */}
              {isNativeAndroid() && (
                <button
                  type="button"
                  disabled={scanning}
                  onClick={handleSmartDocumentScan}
                  className="tap-press w-full py-3.5 px-4 rounded-full bg-[#10B981] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
                >
                  <ScanLine className="w-4 h-4" />
                  <span>Smart Document Scanner (Auto-Crop)</span>
                </button>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <label className="tap-press cursor-pointer py-3.5 px-3 rounded-full bg-[#326AFD] text-white text-sm font-semibold flex items-center justify-center gap-2">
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
                      if (f) {
                        setOriginalFrontBlob(f);
                        void processCapturedBlob(f, "front");
                      }
                      e.target.value = "";
                    }}
                  />
                </label>

                <label
                  className="tap-press cursor-pointer py-3.5 px-3 rounded-full text-sm font-semibold flex items-center justify-center gap-2"
                  style={{
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }}
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>Gallery / PDF</span>
                  <input
                    type="file"
                    accept="image/*,application/pdf,.pdf"
                    className="hidden"
                    disabled={scanning}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        setOriginalFrontBlob(f);
                        void processCapturedBlob(f, "front");
                      }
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
                {preferredType && (
                  <button
                    type="button"
                    onClick={() => startManualEntry(preferredType, preferredPreset)}
                    className="text-xs font-semibold hover:opacity-80"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Enter Manually →
                  </button>
                )}
              </div>
            </>
          ) : (
            draft && (
              <form onSubmit={handleSaveDocument} className="space-y-4">
                {scanError && (
                  <div
                    className="rounded-2xl px-3.5 py-2.5 text-xs font-medium"
                    style={{ backgroundColor: "rgba(239, 68, 68, 0.14)", color: "#EF4444" }}
                  >
                    {scanError}
                  </div>
                )}

                {/* Detected Document Type Banner + Collapsible Switcher */}
                <div
                  className="rounded-2xl p-3.5"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="w-[3px] h-8 rounded-full shrink-0"
                        style={{ backgroundColor: "#10B981" }}
                      />
                      <div className="min-w-0">
                        <div
                          className="text-[10px] font-extrabold uppercase tracking-wider"
                          style={{ color: "#10B981" }}
                        >
                          Detected Document
                        </div>
                        <div className="text-sm font-extrabold truncate mt-0.5">
                          {draft.type === "other" &&
                          draft.category === "vehicle" &&
                          (draft.badge?.toUpperCase() === "PUC" || /\bPUC\b/i.test(draft.title))
                            ? "PUC Certificate"
                            : DOC_TYPE_OPTIONS.find(
                                (o) => o.type === draft.type && !o.preset
                              )?.label || draft.title}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setTypeSwitcherOpen((v) => !v)}
                      className="tap-press px-3 py-1.5 rounded-full text-[11.5px] font-bold shrink-0"
                      style={{
                        backgroundColor: "var(--bg-sheet)",
                        border: "1px solid var(--border-subtle)",
                        color: "var(--text-primary)",
                      }}
                    >
                      {typeSwitcherOpen ? "Change ▴" : "Change ▾"}
                    </button>
                  </div>

                  {typeSwitcherOpen && (
                    <div
                      className="grid grid-cols-3 gap-1.5 mt-3 pt-3"
                      style={{ borderTop: "1px solid var(--border-subtle)" }}
                    >
                      {DOC_TYPE_OPTIONS.map((opt) => {
                        const isPucDraft =
                          draft.type === "other" &&
                          draft.category === "vehicle" &&
                          (draft.badge?.toUpperCase() === "PUC" || /\bPUC\b/i.test(draft.title));
                        const isCurrent = opt.preset === "puc"
                          ? isPucDraft
                          : draft.type === opt.type && !isPucDraft;
                        return (
                          <button
                            key={`${opt.type}-${opt.preset || opt.label}`}
                            type="button"
                            onClick={() => applyDocumentTypeSwitch(opt.type, opt.preset)}
                            className="tap-press px-2 py-2 rounded-[10px] text-[11px] font-bold truncate text-center transition"
                            style={
                              isCurrent
                                ? {
                                    backgroundColor: "#326AFD",
                                    color: "#FFFFFF",
                                    border: "1px solid #326AFD",
                                  }
                                : {
                                    backgroundColor: "var(--bg-sheet)",
                                    color: "var(--text-primary)",
                                    border: "1px solid var(--border-subtle)",
                                  }
                            }
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Profile Assign */}
                <div className="space-y-2">
                  <label
                    className="text-[11px] font-bold uppercase tracking-wider block"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Belongs to
                  </label>
                  <div className="flex flex-wrap items-center gap-2 pb-1">
                    {orderedProfiles.map((p, idx) => {
                      const active = profileId === p.id;
                      const fallbackColors = [
                        "#10B981",
                        "#EC4899",
                        "#3B82F6",
                        "#F59E0B",
                        "#8B5CF6",
                      ];
                      const avatarBg =
                        p.color || fallbackColors[idx % fallbackColors.length];
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setProfileId(p.id)}
                          className="tap-press inline-flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition"
                          style={
                            active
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
                          <span
                            className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                            style={{ backgroundColor: avatarBg }}
                          >
                            {p.name.trim().charAt(0).toUpperCase() || "?"}
                          </span>
                          <span>{p.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Front + Back Thumbnail Chips */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div
                    className="rounded-2xl p-2.5 text-xs space-y-1.5"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div className="font-semibold">
                      Front Image <span className="text-[#EF4444]">*</span>
                    </div>
                    {frontPreviewUrl ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewZoom(1);
                          setPreviewSide("front");
                        }}
                        className="tap-press relative w-full block rounded-xl overflow-hidden group"
                        title="Tap to inspect full image"
                      >
                        <img
                          src={frontPreviewUrl}
                          alt="Front preview"
                          className="w-full h-20 object-cover"
                        />
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-semibold">
                          Zoom
                        </span>
                      </button>
                    ) : (
                      <label
                        className="cursor-pointer block py-4 text-center rounded-xl border border-dashed"
                        style={{
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-secondary)",
                        }}
                      >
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

                  <div
                    className="rounded-2xl p-2.5 text-xs space-y-1.5"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div className="font-semibold">Back Image</div>
                    {backPreviewUrl ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewZoom(1);
                          setPreviewSide("back");
                        }}
                        className="tap-press relative w-full block rounded-xl overflow-hidden group"
                        title="Tap to inspect full image"
                      >
                        <img
                          src={backPreviewUrl}
                          alt="Back preview"
                          className="w-full h-20 object-cover"
                        />
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-semibold">
                          Zoom
                        </span>
                      </button>
                    ) : showBackSourcePicker ? (
                      <div
                        className="rounded-xl border border-dashed p-2 space-y-1.5"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        <div className="grid grid-cols-2 gap-1.5">
                          <label
                            className="tap-press cursor-pointer flex flex-col items-center justify-center gap-1 py-2 rounded-lg text-[11px] font-semibold"
                            style={{
                              backgroundColor: "var(--bg-thumb)",
                              color: "var(--text-primary)",
                            }}
                          >
                            <Camera className="w-4 h-4" />
                            <span>Camera</span>
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                setShowBackSourcePicker(false);
                                if (f) processCapturedBlob(f, "back");
                                e.target.value = "";
                              }}
                            />
                          </label>
                          <label
                            className="tap-press cursor-pointer flex flex-col items-center justify-center gap-1 py-2 rounded-lg text-[11px] font-semibold"
                            style={{
                              backgroundColor: "var(--bg-thumb)",
                              color: "var(--text-primary)",
                            }}
                          >
                            <ImagePlus className="w-4 h-4" />
                            <span>Gallery</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                setShowBackSourcePicker(false);
                                if (f) processCapturedBlob(f, "back");
                                e.target.value = "";
                              }}
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowBackSourcePicker(false)}
                          className="w-full text-[10px] font-medium py-0.5"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowBackSourcePicker(true)}
                        className="tap-press w-full py-4 text-center rounded-xl border border-dashed text-sm font-medium"
                        style={{
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-secondary)",
                        }}
                      >
                        + Add Back
                      </button>
                    )}
                  </div>
                </div>

                {pendingPdfBlob && (
                  <div
                    className="rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                    style={{
                      backgroundColor: "rgba(50, 106, 253, 0.10)",
                      border: "1px solid rgba(50, 106, 253, 0.28)",
                    }}
                  >
                    <span className="font-semibold text-[#326AFD]">
                      Full PDF Attached (Page 1 preview shown above)
                    </span>
                    <span
                      className="text-[11px] font-mono shrink-0"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {Math.max(1, Math.round(pendingPdfBlob.size / 1024))} KB
                    </span>
                  </div>
                )}

                {/* Editable Core Info */}
                <div
                  className="rounded-[22px] p-4 space-y-3"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  {!(draft.ocrSource === "manual" && !originalFrontBlob) && (
                  <div
                    className="rounded-2xl p-3 space-y-2.5"
                    style={{
                      backgroundColor: "rgba(50, 106, 253, 0.08)",
                      border: "1px solid rgba(50, 106, 253, 0.18)",
                    }}
                  >
                    <div className="flex items-start gap-2">
                      <span className="w-6 h-6 rounded-lg bg-[#326AFD] text-white flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold">
                        i
                      </span>
                      <p
                        className="text-[11px] leading-snug"
                        style={{ color: "var(--text-primary)" }}
                      >
                        Review the fields below. If anything looks wrong, crop just the card for better reading — your full photo stays saved.
                      </p>
                    </div>
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setStep("capture")}
                        className="tap-press px-3 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1"
                        style={{
                          backgroundColor: "var(--bg-sheet)",
                          color: "var(--text-primary)",
                          border: "1px solid var(--border-subtle)",
                        }}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Rescan</span>
                      </button>
                      {originalFrontBlob && (
                        <button
                          type="button"
                          onClick={() => setCropPendingBlob(originalFrontBlob)}
                          className="tap-press px-3 py-1 rounded-full bg-[#326AFD] text-white text-[11px] font-semibold"
                        >
                          Crop &amp; Re-read
                        </button>
                      )}
                    </div>
                  </div>
                  )}

                  {draft.type === "bank" ? (
                    (() => {
                      const accNo = draft.primaryNumber.replace(/\s+/g, "");
                      const confirmAcc = confirmAccountNumber.replace(/\s+/g, "");
                      const accMatch = Boolean(accNo) && accNo === confirmAcc;
                      const accMismatch = Boolean(confirmAcc) && accNo !== confirmAcc;
                      const ifscVal = getBankFieldValue("ifsc");
                      const bankNameVal = getBankFieldValue("bank_name");
                      const accTypeVal =
                        getBankFieldValue("account_type") || "Savings";
                      const branchVal = getBankFieldValue("branch");
                      const bankPreview = detectBankTheme(ifscVal, bankNameVal);
                      const inputStyle: React.CSSProperties = {
                        backgroundColor: "var(--bg-sheet)",
                        color: "var(--text-primary)",
                        border: "1px solid var(--border-subtle)",
                      };

                      return (
                        <div className="space-y-3">
                          {/* Live Respective Bank Theme Preview Pill */}
                          <div
                            className="rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2"
                            style={{
                              background: bankPreview.bg,
                              color: bankPreview.color,
                              border: `1px solid ${bankPreview.borderColor}`,
                            }}
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] uppercase tracking-wider opacity-75">
                                Detected Bank Theme
                              </div>
                              <div className="text-sm font-bold truncate">
                                {bankNameVal || bankPreview.bankName}
                              </div>
                            </div>
                            <span
                              className="px-2.5 py-0.5 rounded-full text-xs font-bold shrink-0"
                              style={{
                                backgroundColor: bankPreview.badgeBg,
                                color: bankPreview.badgeColor,
                              }}
                            >
                              {accTypeVal}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="text-xs block mb-1" style={{ color: "var(--text-secondary)" }}>
                                Bank Name *
                              </label>
                              <input
                                type="text"
                                placeholder="e.g. HDFC Bank"
                                value={bankNameVal}
                                onChange={(e) =>
                                  setBankFieldValue("bank_name", e.target.value)
                                }
                                className="w-full px-3 py-2.5 rounded-xl text-sm font-semibold focus:outline-none"
                                style={inputStyle}
                              />
                            </div>
                            <div>
                              <label className="text-xs block mb-1" style={{ color: "var(--text-secondary)" }}>
                                Account Holder Name *
                              </label>
                              <input
                                type="text"
                                required
                                placeholder="Full Name"
                                value={draft.holderName}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    holderName: e.target.value,
                                  })
                                }
                                className="w-full px-3 py-2.5 rounded-xl text-sm font-semibold focus:outline-none"
                                style={inputStyle}
                              />
                            </div>
                          </div>

                          <div>
                            <label className="text-xs block mb-1" style={{ color: "var(--text-secondary)" }}>
                              Account Number *
                            </label>
                            <input
                              type="text"
                              required
                              inputMode="numeric"
                              maxLength={20}
                              placeholder="Enter account number"
                              value={draft.primaryNumber}
                              onChange={(e) => {
                                const clean = e.target.value
                                  .replace(/[^0-9A-Za-z]/g, "")
                                  .slice(0, 20);
                                const nextFields = draft.fields.map((f) =>
                                  f.key === "account_no"
                                    ? {
                                        ...f,
                                        value: clean,
                                        maskedValue: maskAccountNumber(clean),
                                      }
                                    : f
                                );
                                setDraft({
                                  ...draft,
                                  primaryNumber: clean,
                                  maskedNumber: clean
                                    ? maskAccountNumber(clean)
                                    : "•••• •••• ••••",
                                  fields: nextFields,
                                });
                              }}
                              className="w-full px-3 py-2.5 rounded-xl font-mono text-base font-bold tracking-wider focus:outline-none"
                              style={inputStyle}
                            />
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                Confirm Account Number *
                              </label>
                              {accMatch && (
                                <span className="text-xs font-semibold text-[#16A34A]">
                                  ✓ Numbers match
                                </span>
                              )}
                              {accMismatch && (
                                <span className="text-xs font-semibold text-[#EF4444]">
                                  Does not match
                                </span>
                              )}
                            </div>
                            <input
                              type="text"
                              required
                              inputMode="numeric"
                              maxLength={20}
                              placeholder="Re-enter account number"
                              value={confirmAccountNumber}
                              onChange={(e) =>
                                setConfirmAccountNumber(
                                  e.target.value
                                    .replace(/[^0-9A-Za-z]/g, "")
                                    .slice(0, 20)
                                )
                              }
                              className="w-full px-3 py-2.5 rounded-xl font-mono text-base font-bold tracking-wider focus:outline-none"
                              style={{
                                backgroundColor: "var(--bg-sheet)",
                                color: "var(--text-primary)",
                                border: accMismatch
                                  ? "1.5px solid #EF4444"
                                  : accMatch
                                  ? "1.5px solid #16A34A"
                                  : "1px solid var(--border-subtle)",
                              }}
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="text-xs block mb-1" style={{ color: "var(--text-secondary)" }}>
                                IFSC Code
                              </label>
                              <input
                                type="text"
                                maxLength={11}
                                placeholder="e.g. HDFC0001234"
                                value={ifscVal}
                                onChange={(e) =>
                                  setBankFieldValue("ifsc", e.target.value)
                                }
                                className="w-full px-3 py-2.5 rounded-xl font-mono text-sm font-bold uppercase focus:outline-none"
                                style={inputStyle}
                              />
                            </div>
                            <div>
                              <label className="text-xs block mb-1" style={{ color: "var(--text-secondary)" }}>
                                Branch
                              </label>
                              <input
                                type="text"
                                placeholder="e.g. Indiranagar"
                                value={branchVal}
                                onChange={(e) =>
                                  setBankFieldValue("branch", e.target.value)
                                }
                                className="w-full px-3 py-2.5 rounded-xl text-sm font-semibold focus:outline-none"
                                style={inputStyle}
                              />
                            </div>
                          </div>

                          <div>
                            <label className="text-xs block mb-1.5" style={{ color: "var(--text-secondary)" }}>
                              Account Type
                            </label>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {BANK_ACCOUNT_TYPES.map((typeOption) => {
                                const selected = accTypeVal === typeOption;
                                return (
                                  <button
                                    key={typeOption}
                                    type="button"
                                    onClick={() =>
                                      setBankFieldValue("account_type", typeOption)
                                    }
                                    className="px-3 py-1.5 rounded-full text-xs font-semibold transition"
                                    style={
                                      selected
                                        ? {
                                            backgroundColor: "var(--accent-fab-bg)",
                                            color: "var(--accent-fab-icon)",
                                          }
                                        : {
                                            backgroundColor: "var(--bg-sheet)",
                                            color: "var(--text-primary)",
                                            border: "1px solid var(--border-subtle)",
                                          }
                                    }
                                  >
                                    {typeOption}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <>
                      {(draft.type === "insurance" || isPucDraft) && (() => {
                        const rcDocs = existingDocuments.filter((d) => d.type === "rc");
                        if (rcDocs.length === 0) return null;
                        const selectedRc = rcDocs.find((r) => r.id === linkedRcId);
                        return (
                          <div
                            className="rounded-2xl p-3 space-y-2"
                            style={{
                              backgroundColor: selectedRc
                                ? "rgba(16,185,129,0.10)"
                                : "rgba(245,158,11,0.10)",
                              border: selectedRc
                                ? "1px solid rgba(16,185,129,0.35)"
                                : "1px solid rgba(245,158,11,0.32)",
                            }}
                          >
                            <div className="text-xs font-bold">
                              {selectedRc
                                ? `Linked to ${selectedRc.title} (${selectedRc.primaryNumber})`
                                : "Link to Existing Vehicle RC"}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {rcDocs.map((rc) => {
                                const active = linkedRcId === rc.id;
                                return (
                                  <button
                                    key={rc.id}
                                    type="button"
                                    onClick={() => {
                                      const nextId = active ? "" : rc.id;
                                      setLinkedRcId(nextId);
                                      if (!active) {
                                        setProfileId(rc.profileId);
                                        const targetKey = isPucDraft
                                          ? "reg_no"
                                          : "vehicle_number";
                                        const hasVeh = draft.fields.some(
                                          (f) => f.key === targetKey && f.value.trim()
                                        );
                                        if (!hasVeh && rc.primaryNumber) {
                                          const nextFields = draft.fields.map((f) =>
                                            f.key === targetKey
                                              ? {
                                                  ...f,
                                                  value: rc.primaryNumber,
                                                  confidence: "checksum_ok" as const,
                                                }
                                              : f
                                          );
                                          const certVal =
                                            nextFields.find((f) => f.key === "cert_no")
                                              ?.value || "";
                                          setDraft({
                                            ...draft,
                                            ...(isPucDraft
                                              ? {
                                                  primaryNumber:
                                                    certVal || rc.primaryNumber,
                                                  maskedNumber:
                                                    rc.primaryNumber || certVal || "PUC",
                                                }
                                              : {}),
                                            fields: nextFields,
                                          });
                                        }
                                      }
                                    }}
                                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold transition"
                                    style={
                                      active
                                        ? { backgroundColor: "#059669", color: "#fff" }
                                        : {
                                            backgroundColor: "var(--bg-sheet)",
                                            color: "var(--text-primary)",
                                            border: "1px solid var(--border-subtle)",
                                          }
                                    }
                                  >
                                    {rc.title} · {rc.primaryNumber}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}
                      <div className="space-y-3">
                        <div>
                          <label className="text-xs block mb-1" style={{ color: "var(--text-secondary)" }}>
                            {draft.type === "rc"
                              ? "Vehicle / Model Name *"
                              : draft.type === "card" || draft.type === "insurance"
                                ? "Title *"
                                : "Title"}
                          </label>
                          <input
                            type="text"
                            disabled={
                              draft.type === "aadhaar" ||
                              draft.type === "pan" ||
                              draft.type === "passport" ||
                              draft.type === "dl" ||
                              isPucDraft
                            }
                            placeholder={
                              draft.type === "card"
                                ? "Axis Flipkart Credit Card"
                                : draft.type === "rc"
                                  ? "e.g. Maruti Swift / Honda Activa"
                                  : draft.type === "insurance"
                                    ? "e.g. Swift Insurance / Tata AIG"
                                    : undefined
                            }
                            value={draft.title}
                            onChange={(e) =>
                              setDraft({ ...draft, title: e.target.value })
                            }
                            className="w-full px-3 py-2.5 rounded-xl text-sm font-semibold focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                            style={{
                              backgroundColor: "var(--bg-sheet)",
                              color: "var(--text-primary)",
                              border: "1px solid var(--border-subtle)",
                            }}
                          />
                        </div>
                        <div>
                          <label className="text-xs block mb-1" style={{ color: "var(--text-secondary)" }}>
                            {draft.type === "rc" || isPucDraft
                              ? "Owner Name *"
                              : draft.type === "card" ||
                                  draft.type === "aadhaar" ||
                                  draft.type === "pan" ||
                                  draft.type === "passport" ||
                                  draft.type === "dl" ||
                                  draft.type === "insurance"
                                ? "Holder Name *"
                                : "Holder Name"}
                          </label>
                          <input
                            type="text"
                            placeholder={
                              draft.type === "card"
                                ? "Name on the card"
                                : draft.type === "aadhaar"
                                  ? "Full name as on Aadhaar"
                                  : draft.type === "pan"
                                    ? "Full name as on PAN"
                                    : draft.type === "passport"
                                      ? "Full name as on Passport"
                                      : draft.type === "dl"
                                        ? "Full name as on Driving Licence"
                                        : draft.type === "rc"
                                          ? "Owner name as on RC"
                                          : isPucDraft
                                            ? "Vehicle owner name"
                                            : draft.type === "insurance"
                                              ? "Policy holder name"
                                              : undefined
                            }
                            value={draft.holderName}
                            onChange={(e) => {
                              const nextHolder = e.target.value;
                              const nextFields =
                                draft.type === "pan" ||
                                draft.type === "passport" ||
                                draft.type === "dl"
                                  ? draft.fields.map((f) =>
                                      f.key === "name"
                                        ? { ...f, value: nextHolder }
                                        : f
                                    )
                                  : draft.fields;
                              setDraft({
                                ...draft,
                                holderName: nextHolder,
                                fields: nextFields,
                              });
                            }}
                            className="w-full px-3 py-2.5 rounded-xl text-sm font-semibold focus:outline-none"
                            style={{
                              backgroundColor: "var(--bg-sheet)",
                              color: "var(--text-primary)",
                              border: "1px solid var(--border-subtle)",
                            }}
                          />
                        </div>
                      </div>

                      {draft.type !== "card" &&
                        draft.type !== "aadhaar" &&
                        draft.type !== "pan" &&
                        draft.type !== "passport" &&
                        draft.type !== "dl" &&
                        draft.type !== "rc" &&
                        draft.type !== "insurance" &&
                        !isPucDraft && (
                        <div>
                          <label className="text-xs block mb-1" style={{ color: "var(--text-secondary)" }}>
                            Primary Document Number
                          </label>
                          <input
                            type="text"
                            value={draft.primaryNumber}
                            onChange={(e) => {
                              const rawVal = e.target.value;
                              const formatted = formatDocDisplayNumber(draft.type, rawVal);
                              setDraft({
                                ...draft,
                                primaryNumber: formatted,
                                maskedNumber: deriveMaskedNumber(
                                  draft.type,
                                  formatted
                                ),
                              });
                            }}
                            className="w-full px-3 py-2.5 rounded-xl font-mono text-base font-bold focus:outline-none"
                            style={{
                              backgroundColor: "var(--bg-sheet)",
                              color: "var(--text-primary)",
                              border: "1px solid var(--border-subtle)",
                            }}
                          />
                        </div>
                      )}

                      {draft.fields.map((field, idx) => {
                        if (
                          (draft.type === "pan" ||
                            draft.type === "passport" ||
                            draft.type === "dl") &&
                          field.key === "name"
                        ) {
                          return null;
                        }
                        const dateMode = detectDateFieldMode(
                          field.key,
                          field.label,
                          draft.type
                        );
                        const isCardField = draft.type === "card";
                        const isAadhaarField = draft.type === "aadhaar";
                        const isPanField = draft.type === "pan";
                        const isPassportField = draft.type === "passport";
                        const isDlField = draft.type === "dl";
                        const isRcField = draft.type === "rc";
                        const isInsuranceField = draft.type === "insurance";
                        const isPucField = isPucDraft;
                        const isMandatoryCard =
                          isCardField && field.key !== "cvv";
                        const isMandatoryAadhaar =
                          isAadhaarField &&
                          (field.key === "aadhaar_no" ||
                            field.key === "dob" ||
                            field.key === "gender");
                        const isMandatoryPan =
                          isPanField &&
                          (field.key === "pan_no" ||
                            field.key === "father_name" ||
                            field.key === "dob");
                        const isMandatoryPassport =
                          isPassportField &&
                          (field.key === "passport_no" ||
                            field.key === "dob" ||
                            field.key === "expiry" ||
                            field.key === "nationality");
                        const isMandatoryDl =
                          isDlField &&
                          (field.key === "dl_no" ||
                            field.key === "valid_till" ||
                            field.key === "cov");
                        const isMandatoryRc =
                          isRcField &&
                          (field.key === "reg_no" || field.key === "valid_upto");
                        const isMandatoryInsurance =
                          isInsuranceField &&
                          (field.key === "policy_no" ||
                            field.key === "coverage_type" ||
                            field.key === "end_date" ||
                            field.key === "vehicle_number" ||
                            field.key === "insurer");
                        const isMandatoryPuc =
                          isPucField &&
                          (field.key === "reg_no" || field.key === "valid_upto");
                        const cardPlaceholder = isCardField
                          ? field.key === "card_no"
                            ? "4111 2222 3333 4444"
                            : field.key === "cvv"
                              ? "123"
                              : field.key === "network"
                                ? "e.g. Visa / RuPay"
                                : undefined
                          : isAadhaarField && field.key === "aadhaar_no"
                            ? "1234 5678 9012"
                            : isPanField
                              ? field.key === "pan_no"
                                ? "ABCDE1234F"
                                : field.key === "father_name"
                                  ? "Father's full name"
                                  : undefined
                              : isPassportField
                                ? field.key === "passport_no"
                                  ? "Z1234567"
                                  : field.key === "nationality"
                                    ? "IND"
                                    : undefined
                                : isDlField && field.key === "dl_no"
                                  ? "KA05 20120004215"
                                  : isRcField
                                    ? field.key === "reg_no"
                                      ? "KA 05 MM 4262"
                                      : field.key === "chassis"
                                        ? "MA3FHEB1S00..."
                                        : field.key === "engine"
                                          ? "Engine Number"
                                          : undefined
                                    : isInsuranceField
                                      ? field.key === "policy_no"
                                        ? "e.g. 2311/60543210/00/000"
                                        : field.key === "vehicle_number"
                                          ? "KA 05 MM 4262"
                                          : field.key === "insurer"
                                            ? "e.g. Tata AIG, HDFC ERGO, ACKO"
                                            : undefined
                                      : isPucField
                                        ? field.key === "reg_no"
                                          ? "KA 05 MM 4262"
                                          : field.key === "cert_no"
                                            ? "PUCC Certificate No."
                                            : undefined
                                        : undefined;
                        return (
                          <div key={`${field.key}-${idx}`}>
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                {field.label}
                                {isMandatoryCard ||
                                isMandatoryAadhaar ||
                                isMandatoryPan ||
                                isMandatoryPassport ||
                                isMandatoryDl ||
                                isMandatoryRc ||
                                isMandatoryInsurance ||
                                isMandatoryPuc
                                  ? " *"
                                  : ""}
                              </label>
                              {draft.ocrSource === "manual" ||
                              (isCardField && field.key === "cvv") ||
                              (isAadhaarField && field.key === "address") ||
                              (isPassportField && field.key === "issue_date") ||
                              (isDlField && field.key === "blood_group") ||
                              (isRcField &&
                                (field.key === "reg_date" ||
                                  field.key === "chassis" ||
                                  field.key === "engine")) ? null : field.confidence ? (
                                <span
                                  className={`text-xs font-medium ${
                                    field.confidence === "review"
                                      ? "text-[#D97706]"
                                      : "text-[#16A34A]"
                                  }`}
                                >
                                  {field.confidence === "review" ? "Check" : "Verified"}
                                </span>
                              ) : null}
                            </div>
                            {isDlField && field.key === "cov" ? (
                              <div className="flex flex-wrap gap-1.5">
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
                                        const next = [...draft.fields];
                                        next[idx] = {
                                          ...field,
                                          value: joined,
                                          confidence: joined ? "checksum_ok" : "review",
                                        };
                                        setDraft({
                                          ...draft,
                                          badge: joined || "DL",
                                          fields: next,
                                        });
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
                            ) : isDlField && field.key === "blood_group" ? (
                              <div className="flex flex-wrap gap-1.5">
                                {DL_BLOOD_GROUP_OPTIONS.map(
                                  (bgOpt) => {
                                    const active =
                                      normalizeBloodGroup(field.value) === bgOpt;
                                    return (
                                      <button
                                        key={bgOpt}
                                        type="button"
                                        onClick={() => {
                                          const next = [...draft.fields];
                                          next[idx] = {
                                            ...field,
                                            value: active ? "" : bgOpt,
                                            confidence: active ? "review" : "checksum_ok",
                                          };
                                          setDraft({ ...draft, fields: next });
                                        }}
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
                                  }
                                )}
                              </div>
                            ) : isAadhaarField && field.key === "gender" ? (
                              <div className="grid grid-cols-3 gap-2">
                                {AADHAAR_GENDER_OPTIONS.map((gOpt) => {
                                  const active =
                                    normalizeGender(field.value).toLowerCase() === gOpt.toLowerCase();
                                  return (
                                    <button
                                      key={gOpt}
                                      type="button"
                                      onClick={() => {
                                        const next = [...draft.fields];
                                        next[idx] = {
                                          ...field,
                                          value: gOpt,
                                          confidence: "checksum_ok",
                                        };
                                        setDraft({ ...draft, fields: next });
                                      }}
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
                            ) : isAadhaarField && field.key === "address" ? (
                              <textarea
                                rows={2}
                                placeholder="House No., Street, City, State - PIN"
                                value={field.value}
                                onChange={(e) => {
                                  const next = [...draft.fields];
                                  next[idx] = { ...field, value: e.target.value };
                                  setDraft({ ...draft, fields: next });
                                }}
                                className="w-full px-3 py-2 rounded-xl text-sm font-medium focus:outline-none"
                                style={{
                                  backgroundColor: "var(--bg-sheet)",
                                  color: "var(--text-primary)",
                                  border: "1px solid var(--border-subtle)",
                                }}
                              />
                            ) : isInsuranceField && field.key === "coverage_type" ? (
                              <div className="flex flex-wrap gap-1.5">
                                {INSURANCE_COVERAGE_OPTIONS.map(
                                  (covOpt) => {
                                    const active =
                                      normalizeCoverageType(field.value).toLowerCase() === covOpt.toLowerCase();
                                    return (
                                      <button
                                        key={covOpt}
                                        type="button"
                                        onClick={() => {
                                          const next = [...draft.fields];
                                          next[idx] = {
                                            ...field,
                                            value: covOpt,
                                            confidence: "checksum_ok",
                                          };
                                          setDraft({
                                            ...draft,
                                            badge: covOpt,
                                            fields: next,
                                          });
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
                                  }
                                )}
                              </div>
                            ) : dateMode ? (
                              <SmartDateInput
                                mode={dateMode}
                                value={field.value}
                                onChange={(val) => {
                                  const next = [...draft.fields];
                                  next[idx] = { ...field, value: val };
                                  setDraft({
                                    ...draft,
                                    fields: next,
                                    ...(field.key === "expiry" ||
                                    field.key === "valid_till" ||
                                    field.key === "valid_upto" ||
                                    field.key === "end_date"
                                      ? { expiryDate: val }
                                      : {}),
                                  });
                                }}
                                className="w-full px-3 py-2.5 rounded-xl text-sm font-medium focus:outline-none"
                                style={{
                                  backgroundColor: "var(--bg-sheet)",
                                  color: "var(--text-primary)",
                                  border: "1px solid var(--border-subtle)",
                                }}
                              />
                            ) : (
                              <input
                                type="text"
                                inputMode={
                                  (isCardField &&
                                    (field.key === "card_no" || field.key === "cvv")) ||
                                  (isAadhaarField && field.key === "aadhaar_no")
                                    ? "numeric"
                                    : undefined
                                }
                                maxLength={
                                  isCardField
                                    ? field.key === "card_no"
                                      ? 19
                                      : field.key === "cvv"
                                        ? 4
                                        : field.key === "network"
                                          ? 10
                                          : undefined
                                    : isAadhaarField && field.key === "aadhaar_no"
                                      ? 14
                                      : isPanField && field.key === "pan_no"
                                        ? 10
                                        : isPassportField
                                          ? field.key === "passport_no"
                                            ? 8
                                            : field.key === "nationality"
                                              ? 20
                                              : undefined
                                          : isDlField && field.key === "dl_no"
                                            ? 25
                                            : isRcField
                                              ? field.key === "reg_no"
                                                ? 14
                                                : field.key === "chassis" || field.key === "engine"
                                                  ? 22
                                                  : undefined
                                              : isInsuranceField
                                                ? field.key === "policy_no"
                                                  ? 32
                                                  : field.key === "vehicle_number"
                                                    ? 14
                                                    : undefined
                                                : isPucField
                                                  ? field.key === "reg_no"
                                                    ? 14
                                                    : field.key === "cert_no"
                                                      ? 25
                                                      : undefined
                                                  : undefined
                                }
                                placeholder={cardPlaceholder}
                                value={field.value}
                                onChange={(e) => {
                                  let val = e.target.value;
                                  const next = [...draft.fields];
                                  let extraUpdates: Partial<ParsedDocumentDraft> = {};

                                  if (isPucField && field.key === "reg_no") {
                                    val = val
                                      .toUpperCase()
                                      .replace(/[^A-Z0-9\s]/g, "")
                                      .slice(0, 14);
                                    const certVal =
                                      draft.fields.find((f) => f.key === "cert_no")?.value ||
                                      "";
                                    next[idx] = {
                                      ...field,
                                      value: val,
                                      confidence:
                                        val.replace(/\s+/g, "").length >= 6
                                          ? "checksum_ok"
                                          : "review",
                                    };
                                    setDraft({
                                      ...draft,
                                      primaryNumber: certVal || val,
                                      maskedNumber: val || certVal || "PUC",
                                      fields: next,
                                    });
                                    return;
                                  } else if (isPucField && field.key === "cert_no") {
                                    val = val
                                      .toUpperCase()
                                      .replace(/[^A-Z0-9/-]/g, "")
                                      .slice(0, 25);
                                    const regVal =
                                      draft.fields.find((f) => f.key === "reg_no")?.value ||
                                      "";
                                    next[idx] = { ...field, value: val };
                                    setDraft({
                                      ...draft,
                                      primaryNumber: val || regVal,
                                      maskedNumber: regVal || val || "PUC",
                                      fields: next,
                                    });
                                    return;
                                  } else if (isInsuranceField && field.key === "policy_no") {
                                    val = val
                                      .toUpperCase()
                                      .replace(/[^A-Z0-9/-]/g, "")
                                      .slice(0, 32);
                                    next[idx] = {
                                      ...field,
                                      value: val,
                                      confidence: val.length >= 5 ? "checksum_ok" : "review",
                                    };
                                    setDraft({
                                      ...draft,
                                      primaryNumber: val,
                                      maskedNumber: deriveMaskedNumber("insurance", val),
                                      fields: next,
                                    });
                                    return;
                                  } else if (
                                    isInsuranceField &&
                                    field.key === "vehicle_number"
                                  ) {
                                    val = val
                                      .toUpperCase()
                                      .replace(/[^A-Z0-9\s]/g, "")
                                      .slice(0, 14);
                                  } else if (isInsuranceField && field.key === "insurer") {
                                    extraUpdates = { issuer: val.trim() || "INSURANCE" };
                                  } else if (isRcField && field.key === "reg_no") {
                                    val = val
                                      .toUpperCase()
                                      .replace(/[^A-Z0-9\s]/g, "")
                                      .slice(0, 14);
                                    next[idx] = {
                                      ...field,
                                      value: val,
                                      confidence:
                                        val.replace(/\s+/g, "").length >= 6
                                          ? "checksum_ok"
                                          : "review",
                                    };
                                    setDraft({
                                      ...draft,
                                      primaryNumber: val,
                                      maskedNumber: val,
                                      fields: next,
                                    });
                                    return;
                                  } else if (
                                    isRcField &&
                                    (field.key === "chassis" || field.key === "engine")
                                  ) {
                                    val = val
                                      .toUpperCase()
                                      .replace(/[^A-Z0-9]/g, "")
                                      .slice(0, 22);
                                  } else if (isDlField && field.key === "dl_no") {
                                    val = val
                                      .toUpperCase()
                                      .replace(/[^A-Z0-9\s-]/g, "")
                                      .slice(0, 25);
                                    next[idx] = {
                                      ...field,
                                      value: val,
                                      confidence: val.trim().length >= 5 ? "checksum_ok" : "review",
                                    };
                                    setDraft({
                                      ...draft,
                                      primaryNumber: val,
                                      maskedNumber: deriveMaskedNumber("dl", val),
                                      fields: next,
                                    });
                                    return;
                                  } else if (isPassportField && field.key === "passport_no") {
                                    val = val
                                      .toUpperCase()
                                      .replace(/[^A-Z0-9]/g, "")
                                      .slice(0, 8);
                                    const ppValid = /^([A-Z]{2}\d{6}|[A-Z][1-9]\d{6})$/.test(val);
                                    next[idx] = {
                                      ...field,
                                      value: val,
                                      confidence: ppValid ? "checksum_ok" : "review",
                                    };
                                    setDraft({
                                      ...draft,
                                      primaryNumber: val,
                                      maskedNumber: deriveMaskedNumber("passport", val),
                                      fields: next,
                                    });
                                    return;
                                  } else if (isPassportField && field.key === "nationality") {
                                    val = val
                                      .toUpperCase()
                                      .replace(/[^A-Z\s]/g, "")
                                      .slice(0, 20);
                                  } else if (isPanField && field.key === "pan_no") {
                                    val = val
                                      .toUpperCase()
                                      .replace(/[^A-Z0-9]/g, "")
                                      .slice(0, 10);
                                    const panValid = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(val);
                                    next[idx] = {
                                      ...field,
                                      value: val,
                                      confidence: panValid ? "checksum_ok" : "review",
                                    };
                                    setDraft({
                                      ...draft,
                                      primaryNumber: val,
                                      maskedNumber: deriveMaskedNumber("pan", val),
                                      fields: next,
                                    });
                                    return;
                                  } else if (isAadhaarField && field.key === "aadhaar_no") {
                                    const digits = val.replace(/\D/g, "").slice(0, 12);
                                    val = digits.replace(/(\d{4})(?=\d)/g, "$1 ");
                                    extraUpdates = {
                                      primaryNumber: val,
                                      maskedNumber: digits
                                        ? deriveMaskedNumber("aadhaar", val)
                                        : "XXXX XXXX ••••",
                                    };
                                  } else if (isCardField && field.key === "card_no") {
                                    const digits = val.replace(/\D/g, "").slice(0, 16);
                                    val = digits.replace(/(\d{4})(?=\d)/g, "$1 ");
                                    extraUpdates = {
                                      primaryNumber: val,
                                      maskedNumber: digits
                                        ? deriveMaskedNumber("card", val)
                                        : "•••• •••• •••• ••••",
                                    };
                                    const netIdx = next.findIndex((f) => f.key === "network");
                                    if (netIdx !== -1 && !next[netIdx].value.trim()) {
                                      const autoNet = detectCardNetwork(digits);
                                      if (autoNet !== "Card") {
                                        next[netIdx] = {
                                          ...next[netIdx],
                                          value: autoNet.slice(0, 10),
                                          confidence: "checksum_ok",
                                        };
                                        extraUpdates.badge = autoNet.toUpperCase();
                                      }
                                    }
                                  } else if (isCardField && field.key === "cvv") {
                                    val = val.replace(/\D/g, "").slice(0, 4);
                                  } else if (isCardField && field.key === "network") {
                                    val = val.replace(/[^A-Za-z\s]/g, "").slice(0, 10);
                                    extraUpdates = {
                                      badge: val.trim().toUpperCase() || "CARD",
                                    };
                                  }

                                  next[idx] = { ...field, value: val };
                                  setDraft({ ...draft, fields: next, ...extraUpdates });
                                }}
                                className={`w-full px-3 py-2.5 rounded-xl text-sm font-medium focus:outline-none ${
                                  (isCardField &&
                                    (field.key === "card_no" || field.key === "cvv")) ||
                                  (isAadhaarField && field.key === "aadhaar_no") ||
                                  (isPanField && field.key === "pan_no") ||
                                  (isPassportField && field.key === "passport_no") ||
                                  (isDlField && field.key === "dl_no") ||
                                  (isRcField &&
                                    (field.key === "reg_no" ||
                                      field.key === "chassis" ||
                                      field.key === "engine")) ||
                                  (isInsuranceField &&
                                    (field.key === "policy_no" ||
                                      field.key === "vehicle_number")) ||
                                  (isPucField &&
                                    (field.key === "reg_no" ||
                                      field.key === "cert_no"))
                                    ? "font-mono"
                                    : ""
                                }`}
                                style={{
                                  backgroundColor: "var(--bg-sheet)",
                                  color: "var(--text-primary)",
                                  border: "1px solid var(--border-subtle)",
                                }}
                              />
                            )}
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>

                {matchingExistingDoc && (
                  <div className="rounded-xl px-3.5 py-2.5 text-xs leading-relaxed border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200">
                    <strong>Already in vault:</strong> Same {draft.title} number found. Saving
                    will update your existing <strong>{matchingExistingDoc.title}</strong> instead
                    of creating a duplicate.
                  </div>
                )}

                <button
                  type="submit"
                  disabled={saving}
                  className="tap-press w-full py-3.5 rounded-full text-sm font-semibold disabled:opacity-60"
                  style={{
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }}
                >
                  {saving
                    ? matchingExistingDoc
                      ? "Encrypting & Updating..."
                      : "Encrypting & Saving..."
                    : matchingExistingDoc
                    ? `Update Existing ${draft.title || "Document"}`
                    : "Save to Encrypted Vault"}
                </button>
              </form>
            )
          )}
        </div>
      </div>

      {/* Option A: Verify Details Before Saving Confirmation Modal */}
      {showSaveConfirm && draft && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSaveConfirm(false);
          }}
          className="fixed inset-0 z-[65] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4 modal-backdrop-in"
        >
          <div
            className="w-full max-w-sm rounded-[26px] p-5 space-y-4 shadow-2xl modal-sheet-in"
            style={{
              backgroundColor: "var(--bg-sheet)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex items-start gap-3">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-base font-bold"
                style={{
                  backgroundColor: "rgba(245, 158, 11, 0.16)",
                  color: "#F59E0B",
                }}
              >
                !
              </div>
              <div>
                <h3 className="text-base font-bold leading-snug">
                  Verify Details Before Saving
                </h3>
                <p
                  className="text-xs mt-1 leading-relaxed"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Auto-scanned documents are not always 100% accurate. Please verify your details one more time before saving.
                </p>
              </div>
            </div>

            <div
              className="rounded-2xl p-3 space-y-1.5 text-xs"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: "var(--text-secondary)" }}>Document</span>
                <span className="font-bold truncate">{draft.title || "Document"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: "var(--text-secondary)" }}>Name</span>
                <span className="font-bold truncate">{draft.holderName || "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: "var(--text-secondary)" }}>ID Number</span>
                <span className="font-mono font-bold truncate">
                  {formatDocDisplayNumber(
                    draft.type,
                    draft.primaryNumber || draft.fields[0]?.value || ""
                  ) || "—"}
                </span>
              </div>
              {(draft.expiryDate ||
                draft.fields.find((f) => f.key === "dob")?.value) && (
                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: "var(--text-secondary)" }}>
                    {draft.expiryDate ? "Expiry" : "DOB"}
                  </span>
                  <span className="font-semibold">
                    {draft.expiryDate ||
                      draft.fields.find((f) => f.key === "dob")?.value}
                  </span>
                </div>
              )}
            </div>

            {renewalTargetDoc && (
              <div
                className="rounded-2xl p-3 text-xs space-y-1"
                style={{
                  backgroundColor: "rgba(245, 158, 11, 0.12)",
                  border: "1px solid rgba(245, 158, 11, 0.35)",
                }}
              >
                <div className="font-bold text-amber-400">
                  Existing {isPucDraft ? "PUC" : "Insurance"} Found for This Vehicle
                </div>
                <div style={{ color: "var(--text-secondary)" }}>
                  <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                    {renewalTargetDoc.title}
                  </span>{" "}
                  ({renewalTargetDoc.expiryDate || renewalTargetDoc.primaryNumber || "Saved"}). Replace it with this new document so no expired duplicate remains?
                </div>
              </div>
            )}

            {renewalTargetDoc ? (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void executeSaveDocument(true)}
                  className="tap-press w-full py-3 rounded-full text-xs font-semibold disabled:opacity-60"
                  style={{
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }}
                >
                  Replace Existing &amp; Save
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void executeSaveDocument(false)}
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
                    onClick={() => setShowSaveConfirm(false)}
                    className="tap-press py-2.5 rounded-full text-xs font-semibold"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-secondary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    Review Again
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowSaveConfirm(false)}
                  className="tap-press py-3 rounded-full text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  Review Again
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void executeSaveDocument(false)}
                  className="tap-press py-3 rounded-full text-xs font-semibold disabled:opacity-60"
                  style={{
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }}
                >
                  Confirm &amp; Save
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full-Screen Crop & Rotate Modal before OCR */}
      {cropPendingBlob && (
        <ImageCropModal
          blob={cropPendingBlob}
          onCancel={() => setCropPendingBlob(null)}
          onUseFull={() => {
            const b = cropPendingBlob;
            setCropPendingBlob(null);
            void processCapturedBlob(b, "front");
          }}
          onConfirm={(cropped) => {
            setCropPendingBlob(null);
            // Use cropped image only for sharper QR/OCR scanning; keep full original image saved
            void processCapturedBlob(cropped, "front", true);
          }}
        />
      )}

      {/* Full-Screen Scan Preview Lightbox for Verifying Extracted Fields */}
      {previewSide && (previewSide === "front" ? frontPreviewUrl : backPreviewUrl) && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) closePreviewLightbox();
          }}
          className={`fixed inset-0 z-[60] bg-black/95 flex flex-col select-none ${
            closingPreview ? "modal-backdrop-out" : "modal-backdrop-in"
          }`}
          role="dialog"
          aria-label="Inspect scanned image"
        >
          <div className="px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between gap-2 text-white border-b border-white/10">
            <div className="flex items-center gap-1.5">
              {frontPreviewUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewSide("front");
                    setPreviewZoom(1);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold ${
                    previewSide === "front" ? "bg-white text-black" : "bg-white/10 text-white"
                  }`}
                >
                  Front
                </button>
              )}
              {backPreviewUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewSide("back");
                    setPreviewZoom(1);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold ${
                    previewSide === "back" ? "bg-white text-black" : "bg-white/10 text-white"
                  }`}
                >
                  Back
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                className="px-2.5 py-1 rounded-full bg-white/15 text-xs font-bold"
              >
                −
              </button>
              <span className="text-xs font-mono w-10 text-center">
                {Math.round(previewZoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setPreviewZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                className="px-2.5 py-1 rounded-full bg-white/15 text-xs font-bold"
              >
                +
              </button>
              <button
                type="button"
                onClick={closePreviewLightbox}
                className="ml-1 px-3 py-1 rounded-full bg-white text-black text-xs font-bold"
              >
                Done
              </button>
            </div>
          </div>

          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) closePreviewLightbox();
            }}
            className={`flex-1 overflow-auto flex items-center justify-center p-4 ${
              closingPreview ? "lightbox-zoom-out" : "lightbox-zoom-in"
            }`}
          >
            <img
              src={(previewSide === "front" ? frontPreviewUrl : backPreviewUrl) || ""}
              alt={`${previewSide} full scan`}
              className="max-w-full max-h-full object-contain rounded-xl transition-transform duration-200 ease-out"
              style={{ transform: `scale(${previewZoom})` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

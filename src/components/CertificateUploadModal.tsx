"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Camera,
  CheckCircle2,
  FileText,
  GraduationCap,
  ImagePlus,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  buildCourseSlots,
  getDefaultCourseName,
  loadEducationCourses,
  saveEducationCourses,
} from "@/lib/education-courses";
import type {
  CertSubCategory,
  EducationCourse,
  EducationLevel,
  FamilyProfile,
  VaultDocument,
} from "@/types/vault";

export interface CertificateUploadPrefill {
  certCategory?: CertSubCategory;
  courseId?: string;
  slotKey?: string;
  title?: string;
  profileId?: string;
}

interface CertificateUploadModalProps {
  profiles: FamilyProfile[];
  defaultProfileId: string;
  nextOrderIndex: number;
  prefill?: CertificateUploadPrefill | null;
  onClose: () => void;
  onSave: (
    doc: VaultDocument,
    frontBlob: Blob | null,
    backBlob: Blob | null,
    pdfBlob?: Blob | null
  ) => Promise<void>;
  onCoursesChanged?: (courses: EducationCourse[]) => void;
}

const CERT_PRESETS: Array<{
  id: string;
  label: string;
  certCategory: CertSubCategory;
  defaultTitle: string;
}> = [
  { id: "birth", label: "Birth Cert", certCategory: "personal", defaultTitle: "Birth Certificate" },
  { id: "marriage", label: "Marriage Cert", certCategory: "personal", defaultTitle: "Marriage Certificate" },
  { id: "education", label: "Education / Marks", certCategory: "education", defaultTitle: "Education Document" },
  { id: "employment", label: "Employment", certCategory: "employment", defaultTitle: "Offer / Experience Letter" },
  { id: "property", label: "Property", certCategory: "property", defaultTitle: "Property Document" },
  { id: "medical", label: "Medical", certCategory: "medical", defaultTitle: "Medical Report" },
  { id: "other", label: "Other", certCategory: "other", defaultTitle: "Certificate / Document" },
];

async function compressPhotoForVault(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read image"));
      el.src = url;
    });
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, w, h);
    const out = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85)
    );
    return out || file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function CertificateUploadModal({
  profiles,
  defaultProfileId,
  nextOrderIndex,
  prefill,
  onClose,
  onSave,
  onCoursesChanged,
}: CertificateUploadModalProps) {
  const [profileId, setProfileId] = useState(
    prefill?.profileId || defaultProfileId
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string>(() => {
    if (prefill?.certCategory === "education" || prefill?.courseId) return "education";
    if (prefill?.certCategory) {
      return CERT_PRESETS.find((p) => p.certCategory === prefill.certCategory)?.id || "other";
    }
    return "birth";
  });
  const [docTitle, setDocTitle] = useState(
    prefill?.title || "Birth Certificate"
  );

  // Education state
  const [courses, setCourses] = useState<EducationCourse[]>(() =>
    loadEducationCourses()
  );
  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    prefill?.courseId || ""
  );
  const [selectedSlotKey, setSelectedSlotKey] = useState<string>(
    prefill?.slotKey || ""
  );
  const [addingCourse, setAddingCourse] = useState(false);
  const [newLevel, setNewLevel] = useState<EducationLevel>("degree");
  const [newCourseName, setNewCourseName] = useState("");
  const [newSemCount, setNewSemCount] = useState(8);
  const [newIncludeCombined, setNewIncludeCombined] = useState(true);
  const [newIncludeIndividual, setNewIncludeIndividual] = useState(false);
  const [newIncludeProvisional, setNewIncludeProvisional] = useState(true);
  const [newIncludeDegree, setNewIncludeDegree] = useState(true);

  // Attachment state
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [pdfName, setPdfName] = useState<string>("");
  const [sizeWarning, setSizeWarning] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [savedTitle, setSavedTitle] = useState<string | null>(null);
  const [error, setError] = useState("");

  const profileCourses = useMemo(
    () => courses.filter((c) => c.profileId === profileId),
    [courses, profileId]
  );

  const activeCourse = useMemo(
    () =>
      profileCourses.find((c) => c.id === selectedCourseId) ||
      profileCourses[0] ||
      null,
    [profileCourses, selectedCourseId]
  );

  const courseSlots = useMemo(
    () => (activeCourse ? buildCourseSlots(activeCourse) : []),
    [activeCourse]
  );

  useEffect(() => {
    if (selectedPresetId === "education" && activeCourse && !selectedSlotKey) {
      const first = buildCourseSlots(activeCourse)[0];
      if (first) {
        setSelectedSlotKey(first.slotKey);
        setDocTitle(first.defaultTitle);
      }
    }
  }, [selectedPresetId, activeCourse, selectedSlotKey]);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    };
  }, [imagePreviewUrl]);

  const handleFilePicked = async (file: File) => {
    setError("");
    setSizeWarning("");
    const isPdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

    if (isPdf) {
      if (file.size > 15 * 1024 * 1024) {
        setSizeWarning(
          `This PDF is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Large files may slow down backups.`
        );
      }
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
      setImageBlob(null);
      setImagePreviewUrl(null);
      setPdfBlob(file);
      setPdfName(file.name);
      return;
    }

    try {
      const compressed = await compressPhotoForVault(file);
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
      setPdfBlob(null);
      setPdfName("");
      setImageBlob(compressed);
      setImagePreviewUrl(URL.createObjectURL(compressed));
    } catch {
      setError("Could not read that photo. Please try another image or PDF.");
    }
  };

  const handleCreateCourse = () => {
    const cleanName = newCourseName.trim() || getDefaultCourseName(newLevel);
    const created: EducationCourse = {
      id: `edu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      profileId,
      level: newLevel,
      name: cleanName,
      semesterCount: newLevel === "10th" || newLevel === "12th" ? 0 : newSemCount,
      includeCombined:
        newLevel === "10th" || newLevel === "12th" ? false : newIncludeCombined,
      includeIndividualSems:
        newLevel === "10th" || newLevel === "12th" ? false : newIncludeIndividual,
      includeProvisional:
        newLevel === "10th" || newLevel === "12th" ? false : newIncludeProvisional,
      includeDegree:
        newLevel === "10th" || newLevel === "12th" ? false : newIncludeDegree,
      createdAt: Date.now(),
    };
    const next = [...courses, created];
    setCourses(next);
    saveEducationCourses(next);
    onCoursesChanged?.(next);
    setSelectedCourseId(created.id);
    const firstSlot = buildCourseSlots(created)[0];
    if (firstSlot) {
      setSelectedSlotKey(firstSlot.slotKey);
      setDocTitle(firstSlot.defaultTitle);
    }
    setAddingCourse(false);
    setNewCourseName("");
  };

  const handleSave = async () => {
    if (!imageBlob && !pdfBlob) {
      setError("Please take a photo or attach a PDF first.");
      return;
    }
    const preset = CERT_PRESETS.find((p) => p.id === selectedPresetId) || CERT_PRESETS[0];
    const isEdu = preset.certCategory === "education";
    const cleanTitle = docTitle.trim() || preset.defaultTitle;
    const holderName =
      profiles.find((p) => p.id === profileId)?.name || "Self";

    const slotObj = courseSlots.find((s) => s.slotKey === selectedSlotKey);

    const doc: VaultDocument = {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      profileId,
      type: "other",
      category: isEdu ? "education" : "certificate",
      certCategory: preset.certCategory,
      courseId: isEdu && activeCourse ? activeCourse.id : undefined,
      courseName: isEdu && activeCourse ? activeCourse.name : undefined,
      slotKey: isEdu ? selectedSlotKey || "single" : "single",
      title: cleanTitle,
      issuer: isEdu && activeCourse ? activeCourse.name : preset.label,
      holderName,
      primaryNumber: slotObj?.tag || preset.label.toUpperCase(),
      maskedNumber: pdfBlob ? "PDF Document" : "Photo Document",
      badge: isEdu ? slotObj?.tag || "EDU" : "CERT",
      statusLabel: pdfBlob ? "PDF Saved" : "Photo Saved",
      fields: [
        {
          key: "category",
          label: "Category",
          value: isEdu ? "Education" : preset.label,
          confidence: "verified",
        },
        ...(isEdu && activeCourse
          ? [
              {
                key: "course",
                label: "Qualification",
                value: activeCourse.name,
                confidence: "verified" as const,
              },
            ]
          : []),
      ],
      hasFrontImage: Boolean(imageBlob),
      hasBackImage: false,
      hasPdfAttachment: Boolean(pdfBlob),
      ocrSource: pdfBlob ? "pdf" : "manual",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      orderIndex: nextOrderIndex,
    };

    setSaving(true);
    setError("");
    try {
      await onSave(doc, imageBlob, null, pdfBlob);
      setSavedTitle(cleanTitle);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save document.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 modal-backdrop-in"
    >
      <div
        className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl modal-sheet-in"
        style={{
          backgroundColor: "var(--bg-sheet)",
          color: "var(--text-primary)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold tracking-tight">
            {savedTitle ? "Saved Safely" : "Save Certificate or Doc"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center"
            style={{ backgroundColor: "var(--bg-card)" }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {savedTitle ? (
          <div className="py-6 text-center space-y-4">
            <div className="w-16 h-16 rounded-full mx-auto bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <div className="text-lg font-extrabold">{savedTitle}</div>
              <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                Encrypted and stored safely in your Vault on this phone.
              </p>
            </div>
            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setSavedTitle(null);
                  setImageBlob(null);
                  if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
                  setImagePreviewUrl(null);
                  setPdfBlob(null);
                  setPdfName("");
                }}
                className="tap-press w-full py-3 rounded-full text-sm font-bold"
                style={{
                  backgroundColor: "var(--accent-fab-bg)",
                  color: "var(--accent-fab-icon)",
                }}
              >
                + Add Another Document
              </button>
              <button
                type="button"
                onClick={onClose}
                className="tap-press w-full py-3 rounded-full text-xs font-bold"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            {error && (
              <div
                className="rounded-2xl px-3.5 py-2.5 text-xs font-semibold"
                style={{ backgroundColor: "rgba(239,68,68,0.14)", color: "#EF4444" }}
              >
                {error}
              </div>
            )}
            {sizeWarning && (
              <div
                className="rounded-2xl px-3.5 py-2.5 text-xs font-semibold"
                style={{ backgroundColor: "rgba(245,158,11,0.14)", color: "#F59E0B" }}
              >
                {sizeWarning}
              </div>
            )}

            {/* 1. Attach Photo or PDF */}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="tap-press cursor-pointer py-3 px-3 rounded-full bg-[#326AFD] text-white text-xs font-bold flex items-center justify-center gap-2">
                <Camera className="w-4 h-4" />
                <span>Take Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFilePicked(f);
                    e.target.value = "";
                  }}
                />
              </label>
              <label
                className="tap-press cursor-pointer py-3 px-3 rounded-full text-xs font-bold flex items-center justify-center gap-2"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <ImagePlus className="w-4 h-4" />
                <span>Gallery / PDF</span>
                <input
                  type="file"
                  accept="image/*,application/pdf,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFilePicked(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>

            {(imagePreviewUrl || pdfBlob) && (
              <div
                className="rounded-2xl p-3 flex items-center gap-3"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid rgba(16,185,129,0.35)",
                }}
              >
                {imagePreviewUrl ? (
                  <img
                    src={imagePreviewUrl}
                    alt="Document preview"
                    className="w-12 h-12 rounded-xl object-cover shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                    <FileText className="w-6 h-6" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-emerald-500">
                    {pdfBlob ? "PDF Attached" : "Photo Attached"}
                  </div>
                  <div
                    className="text-[11px] truncate"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {pdfName || "Ready to encrypt & save"}
                  </div>
                </div>
              </div>
            )}

            {/* 2. What is this? */}
            <div className="space-y-1.5">
              <div className="text-xs font-bold" style={{ color: "var(--text-secondary)" }}>
                What is this document?
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CERT_PRESETS.map((p) => {
                  const on = selectedPresetId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedPresetId(p.id);
                        if (p.certCategory !== "education") {
                          setDocTitle(p.defaultTitle);
                        } else if (activeCourse) {
                          const first = buildCourseSlots(activeCourse)[0];
                          if (first) {
                            setSelectedSlotKey(first.slotKey);
                            setDocTitle(first.defaultTitle);
                          }
                        }
                      }}
                      className="tap-press px-3 py-1.5 rounded-full text-xs font-bold transition"
                      style={
                        on
                          ? {
                              backgroundColor: "#10B981",
                              color: "#05070A",
                            }
                          : {
                              backgroundColor: "var(--bg-card)",
                              color: "var(--text-primary)",
                              border: "1px solid var(--border-subtle)",
                            }
                      }
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Education Course & Slot Picker OR Simple Name */}
            {selectedPresetId === "education" ? (
              <div
                className="rounded-2xl p-3.5 space-y-3"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <GraduationCap className="w-4 h-4 text-emerald-500" />
                    <span>Qualification / Course</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAddingCourse((v) => !v)}
                    className="text-xs font-bold text-[#326AFD] flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{addingCourse ? "Cancel" : "Add Course"}</span>
                  </button>
                </div>

                {addingCourse || profileCourses.length === 0 ? (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap gap-1.5">
                      {(["10th", "12th", "diploma", "degree", "masters"] as EducationLevel[]).map(
                        (lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => {
                              setNewLevel(lvl);
                              if (lvl === "masters") setNewSemCount(4);
                              else if (lvl === "diploma" || lvl === "degree") setNewSemCount(8);
                            }}
                            className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase"
                            style={
                              newLevel === lvl
                                ? { backgroundColor: "#326AFD", color: "#fff" }
                                : {
                                    backgroundColor: "var(--bg-sheet)",
                                    color: "var(--text-primary)",
                                  }
                            }
                          >
                            {lvl}
                          </button>
                        )
                      )}
                    </div>
                    <input
                      type="text"
                      value={newCourseName}
                      onChange={(e) => setNewCourseName(e.target.value)}
                      placeholder={`Course name (e.g. ${getDefaultCourseName(newLevel)})`}
                      className="w-full px-3 py-2 rounded-xl text-xs font-semibold focus:outline-none"
                      style={{
                        backgroundColor: "var(--bg-sheet)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    />
                    {newLevel !== "10th" && newLevel !== "12th" && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>
                            Semesters:
                          </span>
                          {[4, 6, 8].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setNewSemCount(n)}
                              className="px-2.5 py-0.5 rounded-full text-[11px] font-bold"
                              style={
                                newSemCount === n
                                  ? { backgroundColor: "#326AFD", color: "#fff" }
                                  : { backgroundColor: "var(--bg-sheet)" }
                              }
                            >
                              {n}
                            </button>
                          ))}
                        </div>
                        <label className="flex items-center justify-between text-[11px] font-semibold">
                          <span>Combined All-Sems PDF slot</span>
                          <input
                            type="checkbox"
                            checked={newIncludeCombined}
                            onChange={(e) => setNewIncludeCombined(e.target.checked)}
                          />
                        </label>
                        <label className="flex items-center justify-between text-[11px] font-semibold">
                          <span>Individual Semester slots (1–{newSemCount})</span>
                          <input
                            type="checkbox"
                            checked={newIncludeIndividual}
                            onChange={(e) => setNewIncludeIndividual(e.target.checked)}
                          />
                        </label>
                        <label className="flex items-center justify-between text-[11px] font-semibold">
                          <span>Provisional &amp; Degree slots</span>
                          <input
                            type="checkbox"
                            checked={newIncludeProvisional && newIncludeDegree}
                            onChange={(e) => {
                              setNewIncludeProvisional(e.target.checked);
                              setNewIncludeDegree(e.target.checked);
                            }}
                          />
                        </label>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleCreateCourse}
                      className="tap-press w-full py-2 rounded-full bg-[#326AFD] text-white text-xs font-bold"
                    >
                      Create &amp; Select Course
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {profileCourses.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedCourseId(c.id);
                            const first = buildCourseSlots(c)[0];
                            if (first) {
                              setSelectedSlotKey(first.slotKey);
                              setDocTitle(first.defaultTitle);
                            }
                          }}
                          className="px-3 py-1 rounded-full text-xs font-bold"
                          style={
                            activeCourse?.id === c.id
                              ? { backgroundColor: "#326AFD", color: "#fff" }
                              : {
                                  backgroundColor: "var(--bg-sheet)",
                                  color: "var(--text-primary)",
                                }
                          }
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>

                    {courseSlots.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold" style={{ color: "var(--text-secondary)" }}>
                          Which item is this?
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {courseSlots.map((slot) => (
                            <button
                              key={slot.slotKey}
                              type="button"
                              onClick={() => {
                                setSelectedSlotKey(slot.slotKey);
                                setDocTitle(slot.defaultTitle);
                              }}
                              className="px-2.5 py-1 rounded-full text-[11px] font-bold"
                              style={
                                selectedSlotKey === slot.slotKey
                                  ? { backgroundColor: "#10B981", color: "#05070A" }
                                  : {
                                      backgroundColor: "var(--bg-sheet)",
                                      color: "var(--text-primary)",
                                    }
                              }
                            >
                              {slot.tag}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : null}

            {/* Document Name */}
            <div className="space-y-1">
              <label className="text-xs font-bold" style={{ color: "var(--text-secondary)" }}>
                Document Name
              </label>
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="e.g. Birth Certificate"
                className="w-full px-3.5 py-2.5 rounded-xl text-sm font-bold focus:outline-none"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              />
            </div>

            {/* Whose document is this? */}
            <div className="space-y-1.5">
              <div className="text-xs font-bold" style={{ color: "var(--text-secondary)" }}>
                Whose document is this?
              </div>
              <div className="flex flex-wrap gap-1.5">
                {profiles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProfileId(p.id)}
                    className="px-3 py-1.5 rounded-full text-xs font-bold"
                    style={
                      profileId === p.id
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
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            <div
              className="rounded-2xl px-3.5 py-2.5 flex items-center gap-2 text-[11px]"
              style={{
                backgroundColor: "rgba(16, 185, 129, 0.1)",
                color: "var(--text-secondary)",
              }}
            >
              <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0" />
              <span>Encrypted locally on your phone. Never uploaded anywhere.</span>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="tap-press w-full py-3.5 rounded-full text-sm font-extrabold disabled:opacity-50"
              style={{
                backgroundColor: "#10B981",
                color: "#05070A",
              }}
            >
              {saving ? "Encrypting & Saving..." : "Save Safely ✓"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

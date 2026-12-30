"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Minus,
  Pencil,
  Plus,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import {
  buildCourseSlots,
  getDefaultCourseName,
  getEducationLevelLabel,
  loadEducationCourses,
  saveEducationCourses,
} from "@/lib/education-courses";
import { mergeDocumentsToPdf, shareMergedPdf } from "@/lib/pdf-merge";
import type { CertificateUploadPrefill } from "@/components/CertificateUploadModal";
import type {
  EducationCourse,
  EducationLevel,
  VaultDocument,
} from "@/types/vault";

interface EducationPocketViewProps {
  vaultKey: CryptoKey | null;
  profileId: string;
  documents: VaultDocument[];
  onOpenDoc: (doc: VaultDocument) => void;
  onOpenCertUpload: (prefill: CertificateUploadPrefill) => void;
  onNotify: (msg: string) => void;
  initialOpenAdd?: boolean;
  onInitialOpenAddHandled?: () => void;
}

export function EducationPocketView({
  vaultKey,
  profileId,
  documents,
  onOpenDoc,
  onOpenCertUpload,
  onNotify,
  initialOpenAdd = false,
  onInitialOpenAddHandled,
}: EducationPocketViewProps) {
  const [courses, setCourses] = useState<EducationCourse[]>(() =>
    loadEducationCourses()
  );

  useEffect(() => {
    const sync = () => setCourses(loadEducationCourses());
    window.addEventListener("docvault-courses-changed", sync);
    return () => {
      window.removeEventListener("docvault-courses-changed", sync);
    };
  }, []);
  const [addingCourse, setAddingCourse] = useState(initialOpenAdd);

  useEffect(() => {
    if (initialOpenAdd) {
      setAddingCourse(true);
      onInitialOpenAddHandled?.();
    }
  }, [initialOpenAdd, onInitialOpenAddHandled]);
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [newLevel, setNewLevel] = useState<EducationLevel>("degree");
  const [newName, setNewName] = useState("");
  const [newSemCount, setNewSemCount] = useState(4);
  const [newProv, setNewProv] = useState(true);
  const [newDeg, setNewDeg] = useState(true);
  const [collapsedCourseIds, setCollapsedCourseIds] = useState<
    Record<string, boolean>
  >({});

  const [shareMode, setShareMode] = useState(false);
  const [selectedDocIds, setSelectedDocIds] = useState<Record<string, boolean>>(
    {}
  );
  const [merging, setMerging] = useState(false);

  const visibleCourses = useMemo(() => {
    if (profileId === "all") return courses;
    return courses.filter((c) => c.profileId === profileId);
  }, [courses, profileId]);

  const eduDocs = useMemo(
    () => documents.filter((d) => d.category === "education"),
    [documents]
  );

  const docsByCourseAndSlot = useMemo(() => {
    const map = new Map<string, VaultDocument>();
    for (const d of eduDocs) {
      if (d.courseId && d.slotKey) {
        map.set(`${d.courseId}:${d.slotKey}`, d);
      }
    }
    return map;
  }, [eduDocs]);

  const orphanEduDocs = useMemo(() => {
    const courseIds = new Set(visibleCourses.map((c) => c.id));
    return eduDocs.filter((d) => !d.courseId || !courseIds.has(d.courseId));
  }, [eduDocs, visibleCourses]);

  const selectedDocs = useMemo(
    () => eduDocs.filter((d) => selectedDocIds[d.id]),
    [eduDocs, selectedDocIds]
  );

  const openEditCourse = (course: EducationCourse) => {
    setEditingCourseId(course.id);
    setNewLevel(course.level);
    setNewName(course.name);
    setNewSemCount(course.semesterCount);
    setNewProv(Boolean(course.includeProvisional));
    setNewDeg(Boolean(course.includeDegree));
    setAddingCourse(true);
  };

  const closeCourseModal = () => {
    setAddingCourse(false);
    setEditingCourseId(null);
    setNewName("");
  };

  const handleAddCourse = () => {
    const cleanName = newName.trim() || getDefaultCourseName(newLevel);
    const hasCustomSems = newLevel !== "10th" && newLevel !== "12th" && newSemCount > 0;
    const isSchool = newLevel === "10th" || newLevel === "12th";

    if (editingCourseId) {
      const next = courses.map((c) =>
        c.id === editingCourseId
          ? {
              ...c,
              level: newLevel,
              name: cleanName,
              semesterCount: hasCustomSems ? newSemCount : 0,
              includeIndividualSems: hasCustomSems,
              includeProvisional: isSchool ? false : newProv,
              includeDegree: isSchool ? false : newDeg,
            }
          : c
      );
      setCourses(next);
      saveEducationCourses(next);
      closeCourseModal();
      onNotify(`Updated ${cleanName}`);
      return;
    }

    const targetProfileId = profileId === "all" ? "profile-self" : profileId;
    const created: EducationCourse = {
      id: `edu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      profileId: targetProfileId,
      level: newLevel,
      name: cleanName,
      semesterCount: hasCustomSems ? newSemCount : 0,
      includeCombined: false,
      includeIndividualSems: hasCustomSems,
      includeProvisional: isSchool ? false : newProv,
      includeDegree: isSchool ? false : newDeg,
      createdAt: Date.now(),
    };
    const next = [...courses, created];
    setCourses(next);
    saveEducationCourses(next);
    closeCourseModal();
    onNotify(`Created ${cleanName}`);
  };

  const handleDeleteCourse = (courseId: string) => {
    const next = courses.filter((c) => c.id !== courseId);
    setCourses(next);
    saveEducationCourses(next);
  };

  const toggleDocSelection = (docId: string) => {
    setSelectedDocIds((prev) => ({ ...prev, [docId]: !prev[docId] }));
  };

  const handleMergeAndShare = async () => {
    if (!vaultKey || selectedDocs.length === 0) return;
    setMerging(true);
    try {
      const { blob, pageCount } = await mergeDocumentsToPdf(
        vaultKey,
        selectedDocs
      );
      const outcome = await shareMergedPdf(blob, "DocVault-Education.pdf");
      onNotify(
        outcome === "shared"
          ? `Shared 1 merged PDF (${pageCount} pages)`
          : `Downloaded merged PDF (${pageCount} pages)`
      );
      setShareMode(false);
      setSelectedDocIds({});
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not merge selected PDFs"
      );
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Action Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setAddingCourse(true)}
          className="tap-press px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5"
          style={{
            backgroundColor: "var(--bg-card)",
            color: "var(--text-primary)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Qualification</span>
        </button>

        {eduDocs.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setShareMode((v) => !v);
              setSelectedDocIds({});
            }}
            className="tap-press px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5"
            style={
              shareMode
                ? { backgroundColor: "#326AFD", color: "#FFFFFF" }
                : {
                    backgroundColor: "var(--bg-card)",
                    color: "#326AFD",
                    border: "1px solid rgba(50,106,253,0.35)",
                  }
            }
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>{shareMode ? "Cancel Share" : "Share 1 PDF"}</span>
          </button>
        )}
      </div>

      {/* Course Cards */}
      {visibleCourses.length === 0 && orphanEduDocs.length === 0 ? (
        <div
          className="rounded-[22px] p-6 text-center space-y-3"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <p className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
            Add your X (10th), XII (12th), Diploma, Bachelor&apos;s, Master&apos;s, or PhD / Other to organize markscards &amp; certificates.
          </p>
          <button
            type="button"
            onClick={() => setAddingCourse(true)}
            className="tap-press px-4 py-2 rounded-full text-xs font-bold"
            style={{
              backgroundColor: "var(--accent-fab-bg)",
              color: "var(--accent-fab-icon)",
            }}
          >
            + Add First Qualification
          </button>
        </div>
      ) : (
        visibleCourses.map((course) => {
          const slots = buildCourseSlots(course);
          const semSlots = slots.filter((s) => s.slotKey.startsWith("sem_"));
          const certSlots = slots.filter((s) => !s.slotKey.startsWith("sem_"));
          const uploadedCount = slots.filter((s) =>
            docsByCourseAndSlot.has(`${course.id}:${s.slotKey}`)
          ).length;
          const pct = Math.round(
            (uploadedCount / Math.max(1, slots.length)) * 100
          );
          const isOpen = !collapsedCourseIds[course.id];

          const openOrPickSlot = (slotKey: string, defaultTitle: string) => {
            const existing = docsByCourseAndSlot.get(`${course.id}:${slotKey}`);
            if (shareMode) {
              if (existing) toggleDocSelection(existing.id);
            } else if (existing) {
              onOpenDoc(existing);
            } else {
              onOpenCertUpload({
                certCategory: "education",
                courseId: course.id,
                slotKey,
                title: defaultTitle,
                profileId: course.profileId,
              });
            }
          };

          return (
            <div
              key={course.id}
              className="rounded-[22px] overflow-hidden"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-subtle)",
                boxShadow: "0 14px 28px -8px rgba(20, 18, 16, 0.14)",
              }}
            >
              {/* Collapsible Header */}
              <div
                onClick={() =>
                  setCollapsedCourseIds((prev) => ({
                    ...prev,
                    [course.id]: !prev[course.id],
                  }))
                }
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setCollapsedCourseIds((prev) => ({
                      ...prev,
                      [course.id]: !prev[course.id],
                    }));
                  }
                }}
                className="px-4 py-3 text-white flex items-center justify-between gap-2 cursor-pointer"
                style={{
                  background: "linear-gradient(145deg, #12382b 0%, #0b1f18 100%)",
                  borderBottom: isOpen ? "1px solid rgba(255,255,255,0.08)" : undefined,
                }}
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wide bg-emerald-500/20 text-emerald-300 shrink-0">
                      {getEducationLevelLabel(course.level)}
                    </span>
                    <span className="text-sm font-extrabold truncate">
                      {course.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-white/75 shrink-0">
                      {uploadedCount} of {slots.length} uploaded
                      {course.semesterCount > 0
                        ? ` · ${course.semesterCount} Sems`
                        : ""}
                    </span>
                    <div className="flex-1 h-1 rounded-full bg-white/15 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-400 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditCourse(course);
                    }}
                    aria-label={`Edit ${course.name}`}
                    title={`Edit ${course.name}`}
                    className="p-1.5 rounded-full text-white/75 hover:text-white hover:bg-white/10 transition"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  {uploadedCount === 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteCourse(course.id);
                      }}
                      aria-label={`Remove ${course.name}`}
                      className="p-1.5 rounded-full text-white/70 hover:text-white"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <ChevronDown
                    className={`w-4 h-4 text-white/70 transition-transform duration-200 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  />
                </div>
              </div>

              {isOpen && (
                <div className="p-3 space-y-3">
                  {/* Semester Markscards Grid */}
                  {semSlots.length > 0 && (
                    <div className="space-y-1.5">
                      <div
                        className="text-[10px] font-bold uppercase tracking-wider px-0.5"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        Semester Markscards (1–{course.semesterCount || semSlots.length})
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {semSlots.map((slot) => {
                          const existing = docsByCourseAndSlot.get(
                            `${course.id}:${slot.slotKey}`
                          );
                          const isChecked = existing
                            ? Boolean(selectedDocIds[existing.id])
                            : false;
                          const shortLabel = slot.tag.replace(/^SEM\s*/, "Sem ");
                          return (
                            <button
                              key={slot.slotKey}
                              type="button"
                              onClick={() =>
                                openOrPickSlot(slot.slotKey, slot.defaultTitle)
                              }
                              className="tap-press rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 text-left transition"
                              style={
                                isChecked
                                  ? {
                                      backgroundColor: "rgba(50,106,253,0.16)",
                                      border: "1px solid #326AFD",
                                    }
                                  : existing
                                    ? {
                                        backgroundColor: "rgba(16,185,129,0.11)",
                                        border: "1px solid rgba(16,185,129,0.4)",
                                      }
                                    : {
                                        backgroundColor: "var(--bg-sheet)",
                                        border: "1px dashed var(--border-subtle)",
                                      }
                              }
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate">
                                  {shortLabel}
                                </div>
                                <div
                                  className="text-[10px] truncate"
                                  style={{
                                    color: existing
                                      ? "#10B981"
                                      : "var(--text-secondary)",
                                  }}
                                >
                                  {existing
                                    ? existing.hasPdfAttachment
                                      ? "PDF saved"
                                      : "Photo saved"
                                    : "Tap to add"}
                                </div>
                              </div>
                              <span
                                className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-extrabold shrink-0"
                                style={
                                  shareMode && existing
                                    ? isChecked
                                      ? { backgroundColor: "#326AFD", color: "#fff" }
                                      : { border: "1.5px solid var(--text-secondary)" }
                                    : existing
                                      ? { backgroundColor: "#10B981", color: "#052E16" }
                                      : {
                                          backgroundColor: "var(--bg-card)",
                                          color: "var(--text-secondary)",
                                        }
                                }
                              >
                                {shareMode && existing ? (
                                  isChecked ? (
                                    <Check className="w-3 h-3 stroke-[3]" />
                                  ) : null
                                ) : existing ? (
                                  <Check className="w-3 h-3 stroke-[3]" />
                                ) : (
                                  <Plus className="w-3 h-3" />
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Completion Certificates & Single Docs */}
                  {certSlots.length > 0 && (
                    <div className="space-y-1.5">
                      {semSlots.length > 0 && (
                        <div
                          className="text-[10px] font-bold uppercase tracking-wider px-0.5"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          Completion Certificates
                        </div>
                      )}
                      <div className="space-y-1.5">
                        {certSlots.map((slot) => {
                          const existing = docsByCourseAndSlot.get(
                            `${course.id}:${slot.slotKey}`
                          );
                          const isChecked = existing
                            ? Boolean(selectedDocIds[existing.id])
                            : false;
                          return (
                            <button
                              key={slot.slotKey}
                              type="button"
                              onClick={() =>
                                openOrPickSlot(slot.slotKey, slot.defaultTitle)
                              }
                              className="tap-press w-full rounded-xl px-3 py-2.5 flex items-center justify-between gap-2.5 text-left transition"
                              style={
                                isChecked
                                  ? {
                                      backgroundColor: "rgba(50,106,253,0.16)",
                                      border: "1px solid #326AFD",
                                    }
                                  : existing
                                    ? {
                                        backgroundColor: "rgba(16,185,129,0.11)",
                                        border: "1px solid rgba(16,185,129,0.4)",
                                      }
                                    : {
                                        backgroundColor: "var(--bg-sheet)",
                                        border: "1px dashed var(--border-subtle)",
                                      }
                              }
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className="px-2 py-0.5 rounded-md text-[9.5px] font-extrabold shrink-0"
                                  style={
                                    existing
                                      ? { backgroundColor: "#059669", color: "#fff" }
                                      : {
                                          backgroundColor: "var(--bg-card)",
                                          color: "var(--text-secondary)",
                                        }
                                  }
                                >
                                  {slot.tag}
                                </span>
                                <div className="min-w-0">
                                  <div className="text-xs font-bold truncate">
                                    {existing ? existing.title : slot.label}
                                  </div>
                                  <div
                                    className="text-[10.5px]"
                                    style={{
                                      color: existing
                                        ? "#10B981"
                                        : "var(--text-secondary)",
                                    }}
                                  >
                                    {existing
                                      ? existing.hasPdfAttachment
                                        ? "PDF saved"
                                        : "Photo saved"
                                      : "Tap to add"}
                                  </div>
                                </div>
                              </div>
                              <span
                                className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
                                style={
                                  shareMode && existing
                                    ? isChecked
                                      ? { backgroundColor: "#326AFD", color: "#fff" }
                                      : { border: "1.5px solid var(--text-secondary)" }
                                    : existing
                                      ? { backgroundColor: "#10B981", color: "#052E16" }
                                      : {
                                          backgroundColor: "var(--bg-card)",
                                          color: "var(--text-secondary)",
                                        }
                                }
                              >
                                {shareMode && existing ? (
                                  isChecked ? (
                                    <Check className="w-3 h-3 stroke-[3]" />
                                  ) : null
                                ) : existing ? (
                                  <Check className="w-3 h-3 stroke-[3]" />
                                ) : (
                                  <Plus className="w-3 h-3" />
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}

      {/* Orphan Education Docs (uploaded without a course) */}
      {orphanEduDocs.length > 0 && (
        <div
          className="rounded-[22px] overflow-hidden"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div
            className="px-4 py-2.5 text-xs font-bold uppercase tracking-wider"
            style={{
              color: "var(--text-secondary)",
              borderBottom: "1px solid var(--border-subtle)",
            }}
          >
            Other Education Files
          </div>
          {orphanEduDocs.map((doc, idx) => {
            const isChecked = Boolean(selectedDocIds[doc.id]);
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() =>
                  shareMode ? toggleDocSelection(doc.id) : onOpenDoc(doc)
                }
                className="w-full px-4 py-3 flex items-center justify-between gap-2.5 text-left"
                style={
                  idx < orphanEduDocs.length - 1
                    ? { borderBottom: "1px solid var(--border-subtle)" }
                    : undefined
                }
              >
                <div className="flex items-center gap-3 min-w-0">
                  {shareMode && (
                    <span
                      className="w-5 h-5 rounded-md flex items-center justify-center shrink-0"
                      style={
                        isChecked
                          ? { backgroundColor: "#10B981", color: "#05070A" }
                          : { border: "1.5px solid var(--text-secondary)" }
                      }
                    >
                      {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{doc.title}</div>
                    <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
                      {doc.hasPdfAttachment ? "PDF Saved" : "Photo Saved"}
                    </div>
                  </div>
                </div>
                {!shareMode && (
                  <ChevronRight
                    className="w-4 h-4 shrink-0"
                    style={{ color: "var(--text-secondary)" }}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Sticky Merge & Share Bar */}
      {shareMode && (
        <div
          className="sticky bottom-24 z-20 rounded-2xl p-3 flex items-center justify-between gap-3 shadow-xl"
          style={{
            backgroundColor: "var(--bg-sheet)",
            border: "1px solid rgba(16,185,129,0.4)",
          }}
        >
          <span className="text-xs font-bold">
            {selectedDocs.length} selected
          </span>
          <button
            type="button"
            disabled={merging || selectedDocs.length === 0}
            onClick={handleMergeAndShare}
            className="tap-press px-4 py-2 rounded-full text-xs font-extrabold disabled:opacity-50"
            style={{ backgroundColor: "#10B981", color: "#05070A" }}
          >
            {merging ? "Merging PDF..." : "↗ Merge & Share 1 PDF"}
          </button>
        </div>
      )}

      {/* Add Course Modal */}
      {addingCourse && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) closeCourseModal();
          }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            className="w-full max-w-md rounded-t-[26px] sm:rounded-[26px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl"
            style={{
              backgroundColor: "var(--bg-sheet)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold">
                {editingCourseId ? "Edit Qualification" : "Add Qualification"}
              </h3>
              <button
                type="button"
                onClick={closeCourseModal}
                className="w-8 h-8 rounded-full flex items-center justify-center"
                style={{ backgroundColor: "var(--bg-card)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div
                className="text-[10.5px] font-bold uppercase tracking-wider"
                style={{ color: "var(--text-secondary)" }}
              >
                Qualification Level
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "10th", label: "X (10th)" },
                    { id: "12th", label: "XII (12th)" },
                    { id: "diploma", label: "Diploma" },
                    { id: "degree", label: "Bachelor's" },
                    { id: "masters", label: "Master's" },
                    { id: "other", label: "Other / PhD" },
                  ] as Array<{ id: EducationLevel; label: string }>
                ).map((lvl) => {
                  const active = newLevel === lvl.id;
                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => {
                        setNewLevel(lvl.id);
                        if (lvl.id === "10th" || lvl.id === "12th" || lvl.id === "other") {
                          setNewSemCount(0);
                        } else {
                          setNewSemCount(4);
                        }
                      }}
                      className="tap-press px-2 py-2.5 rounded-xl text-xs font-bold transition"
                      style={
                        active
                          ? {
                              backgroundColor: "rgba(16,185,129,0.16)",
                              color: "#6EE7B7",
                              border: "1px solid #10B981",
                            }
                          : {
                              backgroundColor: "var(--bg-card)",
                              color: "var(--text-primary)",
                              border: "1px solid var(--border-subtle)",
                            }
                      }
                    >
                      {lvl.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <label
                className="text-[10.5px] font-bold uppercase tracking-wider block"
                style={{ color: "var(--text-secondary)" }}
              >
                {newLevel === "degree"
                  ? "Degree Name * (e.g. BSc, B.Com, BE)"
                  : newLevel === "masters"
                    ? "Master's Name * (e.g. MSc, MCA, MBA)"
                    : newLevel === "diploma"
                      ? "Diploma Name * (e.g. Diploma in CS)"
                      : newLevel === "other"
                        ? "Qualification Name * (e.g. PhD, Certification)"
                        : "Name (Optional)"}
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={
                  newLevel === "degree"
                    ? "e.g. BSc"
                    : newLevel === "masters"
                      ? "e.g. MSc / MCA"
                      : newLevel === "other"
                        ? "e.g. PhD in Computer Science"
                        : getDefaultCourseName(newLevel)
                }
                className="w-full px-3.5 py-2.5 rounded-xl text-sm font-bold focus:outline-none"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              />
            </div>

            {newLevel !== "10th" && newLevel !== "12th" && (
              <div
                className="rounded-2xl p-3.5 space-y-3"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span
                      className="text-[10.5px] font-bold uppercase tracking-wider"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Number of Semesters
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setNewSemCount((n) => Math.max(0, n - 1))}
                        aria-label="Decrease semesters"
                        className="w-7 h-7 rounded-full flex items-center justify-center"
                        style={{
                          backgroundColor: "var(--bg-sheet)",
                          border: "1px solid var(--border-subtle)",
                        }}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-xs font-extrabold w-12 text-center">
                        {newSemCount === 0 ? "None" : `${newSemCount}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setNewSemCount((n) => Math.min(12, n + 1))}
                        aria-label="Increase semesters"
                        className="w-7 h-7 rounded-full flex items-center justify-center"
                        style={{
                          backgroundColor: "var(--bg-sheet)",
                          border: "1px solid var(--border-subtle)",
                        }}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(newLevel === "masters"
                      ? [2, 4, 6]
                      : newLevel === "other"
                        ? [0, 2, 4, 6]
                        : [4, 6, 8]
                    ).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setNewSemCount(n)}
                        className="flex-1 py-2 rounded-xl text-xs font-bold transition"
                        style={
                          newSemCount === n
                            ? { backgroundColor: "#10B981", color: "#052E16" }
                            : {
                                backgroundColor: "var(--bg-sheet)",
                                color: "var(--text-primary)",
                                border: "1px solid var(--border-subtle)",
                              }
                        }
                      >
                        {n === 0 ? "None" : `${n} Sems`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span
                    className="text-[10.5px] font-bold uppercase tracking-wider block"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Additional Certificates
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setNewProv((v) => !v)}
                      className="px-3 py-1.5 rounded-full text-xs font-bold transition"
                      style={
                        newProv
                          ? {
                              backgroundColor: "rgba(16,185,129,0.16)",
                              color: "#6EE7B7",
                              border: "1px solid rgba(16,185,129,0.45)",
                            }
                          : {
                              backgroundColor: "var(--bg-sheet)",
                              color: "var(--text-secondary)",
                              border: "1px solid var(--border-subtle)",
                            }
                      }
                    >
                      {newProv ? "✓ " : ""}Provisional Certificate
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewDeg((v) => !v)}
                      className="px-3 py-1.5 rounded-full text-xs font-bold transition"
                      style={
                        newDeg
                          ? {
                              backgroundColor: "rgba(16,185,129,0.16)",
                              color: "#6EE7B7",
                              border: "1px solid rgba(16,185,129,0.45)",
                            }
                          : {
                              backgroundColor: "var(--bg-sheet)",
                              color: "var(--text-secondary)",
                              border: "1px solid var(--border-subtle)",
                            }
                      }
                    >
                      {newDeg ? "✓ " : ""}
                      {newLevel === "diploma"
                        ? "Diploma Certificate"
                        : newLevel === "other"
                          ? "Completion / PhD Cert"
                          : "Degree Certificate"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleAddCourse}
              className="tap-press w-full py-3 rounded-full text-sm font-extrabold"
              style={{ backgroundColor: "#10B981", color: "#052E16" }}
            >
              {editingCourseId ? "Save Changes" : "Create Qualification"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

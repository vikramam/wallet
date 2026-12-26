"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronRight,
  Plus,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import {
  buildCourseSlots,
  getDefaultCourseName,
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
}

export function EducationPocketView({
  vaultKey,
  profileId,
  documents,
  onOpenDoc,
  onOpenCertUpload,
  onNotify,
}: EducationPocketViewProps) {
  const [courses, setCourses] = useState<EducationCourse[]>(() =>
    loadEducationCourses()
  );

  useEffect(() => {
    const sync = () => setCourses(loadEducationCourses());
    window.addEventListener("docvault-courses-changed", sync);
    return () => window.removeEventListener("docvault-courses-changed", sync);
  }, []);
  const [addingCourse, setAddingCourse] = useState(false);
  const [newLevel, setNewLevel] = useState<EducationLevel>("degree");
  const [newName, setNewName] = useState("");
  const [newSemCount, setNewSemCount] = useState(8);
  const [newCombined, setNewCombined] = useState(true);
  const [newIndividual, setNewIndividual] = useState(false);
  const [newProv, setNewProv] = useState(true);
  const [newDeg, setNewDeg] = useState(true);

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

  const handleAddCourse = () => {
    const targetProfileId = profileId === "all" ? "profile-self" : profileId;
    const cleanName = newName.trim() || getDefaultCourseName(newLevel);
    const created: EducationCourse = {
      id: `edu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      profileId: targetProfileId,
      level: newLevel,
      name: cleanName,
      semesterCount: newLevel === "10th" || newLevel === "12th" ? 0 : newSemCount,
      includeCombined:
        newLevel === "10th" || newLevel === "12th" ? false : newCombined,
      includeIndividualSems:
        newLevel === "10th" || newLevel === "12th" ? false : newIndividual,
      includeProvisional:
        newLevel === "10th" || newLevel === "12th" ? false : newProv,
      includeDegree:
        newLevel === "10th" || newLevel === "12th" ? false : newDeg,
      createdAt: Date.now(),
    };
    const next = [...courses, created];
    setCourses(next);
    saveEducationCourses(next);
    setAddingCourse(false);
    setNewName("");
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
          <span>Add Course</span>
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
            Add your 10th, 12th, Diploma, Degree, or Masters to organize markscards &amp; certificates.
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
            + Add First Course
          </button>
        </div>
      ) : (
        visibleCourses.map((course) => {
          const slots = buildCourseSlots(course);
          const uploadedCount = slots.filter((s) =>
            docsByCourseAndSlot.has(`${course.id}:${s.slotKey}`)
          ).length;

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
              <div
                className="px-4 py-3 text-white flex items-center justify-between"
                style={{
                  background: "linear-gradient(145deg, #12382b 0%, #0b1f18 100%)",
                  borderBottom: "1px solid rgba(255,255,255,0.08)",
                }}
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold uppercase tracking-wide truncate">
                    {course.name}
                  </div>
                  <div className="text-[10.5px] text-white/75">
                    {uploadedCount} / {slots.length} uploaded
                  </div>
                </div>
                {uploadedCount === 0 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCourse(course.id)}
                    aria-label={`Remove ${course.name}`}
                    className="p-1.5 rounded-full text-white/70 hover:text-white"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div>
                {slots.map((slot, idx) => {
                  const existing = docsByCourseAndSlot.get(
                    `${course.id}:${slot.slotKey}`
                  );
                  const isChecked = existing ? Boolean(selectedDocIds[existing.id]) : false;

                  return (
                    <div
                      key={slot.slotKey}
                      className="px-4 py-3 flex items-center justify-between gap-2.5"
                      style={
                        idx < slots.length - 1
                          ? { borderBottom: "1px solid var(--border-subtle)" }
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (shareMode) {
                            if (existing) toggleDocSelection(existing.id);
                          } else if (existing) {
                            onOpenDoc(existing);
                          } else {
                            onOpenCertUpload({
                              certCategory: "education",
                              courseId: course.id,
                              slotKey: slot.slotKey,
                              title: slot.defaultTitle,
                              profileId: course.profileId,
                            });
                          }
                        }}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        {shareMode && existing ? (
                          <span
                            className="w-5 h-5 rounded-md flex items-center justify-center shrink-0"
                            style={
                              isChecked
                                ? { backgroundColor: "#10B981", color: "#05070A" }
                                : {
                                    border: "1.5px solid var(--text-secondary)",
                                  }
                            }
                          >
                            {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </span>
                        ) : (
                          <span
                            className="px-2 py-1 rounded-md text-[9.5px] font-extrabold shrink-0"
                            style={
                              existing
                                ? { backgroundColor: "#059669", color: "#FFFFFF" }
                                : {
                                    backgroundColor: "var(--bg-thumb)",
                                    color: "var(--text-secondary)",
                                  }
                            }
                          >
                            {slot.tag}
                          </span>
                        )}

                        <div className="min-w-0">
                          <div
                            className="text-sm font-semibold truncate"
                            style={{
                              color: existing
                                ? "var(--text-primary)"
                                : "var(--text-secondary)",
                            }}
                          >
                            {existing ? existing.title : slot.label}
                          </div>
                          <div
                            className="text-[11px] truncate"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            {existing
                              ? existing.hasPdfAttachment
                                ? "PDF Saved"
                                : "Photo Saved"
                              : "Tap to upload"}
                          </div>
                        </div>
                      </button>

                      {!shareMode && (
                        <span
                          className="text-xs font-bold shrink-0 flex items-center gap-1"
                          style={{
                            color: existing ? "var(--text-secondary)" : "#326AFD",
                          }}
                        >
                          {existing ? (
                            <ChevronRight className="w-4 h-4" />
                          ) : (
                            "+ Upload"
                          )}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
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
            if (e.target === e.currentTarget) setAddingCourse(false);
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
              <h3 className="text-base font-extrabold">Add Qualification</h3>
              <button
                type="button"
                onClick={() => setAddingCourse(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center"
                style={{ backgroundColor: "var(--bg-card)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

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
                    className="px-3 py-1.5 rounded-full text-xs font-bold uppercase"
                    style={
                      newLevel === lvl
                        ? { backgroundColor: "#326AFD", color: "#FFFFFF" }
                        : { backgroundColor: "var(--bg-card)" }
                    }
                  >
                    {lvl}
                  </button>
                )
              )}
            </div>

            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={`Course name (e.g. ${getDefaultCourseName(newLevel)})`}
              className="w-full px-3.5 py-2.5 rounded-xl text-sm font-bold focus:outline-none"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-subtle)",
              }}
            />

            {newLevel !== "10th" && newLevel !== "12th" && (
              <div
                className="rounded-2xl p-3.5 space-y-2.5"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Semesters</span>
                  <div className="flex items-center gap-1.5">
                    {[4, 6, 8].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setNewSemCount(n)}
                        className="px-2.5 py-1 rounded-full text-xs font-bold"
                        style={
                          newSemCount === n
                            ? { backgroundColor: "#326AFD", color: "#FFFFFF" }
                            : { backgroundColor: "var(--bg-sheet)" }
                        }
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center justify-between text-xs font-semibold">
                  <span>Combined All-Sems PDF</span>
                  <input
                    type="checkbox"
                    checked={newCombined}
                    onChange={(e) => setNewCombined(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between text-xs font-semibold">
                  <span>Individual Semesters (1–{newSemCount})</span>
                  <input
                    type="checkbox"
                    checked={newIndividual}
                    onChange={(e) => setNewIndividual(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between text-xs font-semibold">
                  <span>Provisional Certificate</span>
                  <input
                    type="checkbox"
                    checked={newProv}
                    onChange={(e) => setNewProv(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between text-xs font-semibold">
                  <span>Degree / Convocation Certificate</span>
                  <input
                    type="checkbox"
                    checked={newDeg}
                    onChange={(e) => setNewDeg(e.target.checked)}
                  />
                </label>
              </div>
            )}

            <button
              type="button"
              onClick={handleAddCourse}
              className="tap-press w-full py-3 rounded-full bg-[#326AFD] text-white text-sm font-bold"
            >
              Save Qualification
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import type { EducationCourse, EducationLevel } from "@/types/vault";

const STORAGE_KEY = "docvault_education_courses_v1";

export interface CourseSlot {
  slotKey: string;
  label: string;
  tag: string;
  defaultTitle: string;
}

export function loadEducationCourses(): EducationCourse[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveEducationCourses(courses: EducationCourse[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(courses));
    window.dispatchEvent(new Event("docvault-courses-changed"));
  } catch {
    // Ignore storage quota errors
  }
}

export function getDefaultCourseName(level: EducationLevel): string {
  switch (level) {
    case "10th":
      return "10th / SSLC";
    case "12th":
      return "12th / PUC";
    case "diploma":
      return "Diploma";
    case "degree":
      return "Bachelor's Degree";
    case "masters":
      return "Master's Degree";
  }
}

export function buildCourseSlots(course: EducationCourse): CourseSlot[] {
  if (course.level === "10th" || course.level === "12th") {
    return [
      {
        slotKey: "single",
        label: `${course.name} Markscard`,
        tag: course.level === "10th" ? "10TH" : "12TH",
        defaultTitle: `${course.name} Markscard`,
      },
    ];
  }

  const slots: CourseSlot[] = [];

  if (course.includeCombined) {
    slots.push({
      slotKey: "combined",
      label: `All Semesters Combined PDF`,
      tag: "ALL SEMS",
      defaultTitle: `${course.name} — All Semesters`,
    });
  }

  if (course.includeIndividualSems && course.semesterCount > 0) {
    for (let s = 1; s <= course.semesterCount; s++) {
      slots.push({
        slotKey: `sem_${s}`,
        label: `Semester ${s} Markscard`,
        tag: `SEM ${s}`,
        defaultTitle: `${course.name} — Sem ${s}`,
      });
    }
  }

  if (course.includeProvisional) {
    slots.push({
      slotKey: "provisional",
      label: "Provisional Certificate",
      tag: "PROV",
      defaultTitle: `${course.name} — Provisional Certificate`,
    });
  }

  if (course.includeDegree) {
    slots.push({
      slotKey: "degree",
      label: "Degree / Convocation Certificate",
      tag: "DEG",
      defaultTitle: `${course.name} — Degree Certificate`,
    });
  }

  if (slots.length === 0) {
    slots.push({
      slotKey: "single",
      label: course.name,
      tag: "EDU",
      defaultTitle: course.name,
    });
  }

  return slots;
}

import { useEffect } from "react";
import { useLocation } from "react-router-dom";

import { examIdOf } from "@/components/IecExplorerContext";
import { settingValue } from "@/features/settings/settingsStore";

/**
 * The exam a curator was last on in each visual review, for each page that
 * walks a VR (DICOM review, NIfTI review, Mask, Mask review). Opening that VR
 * again with no exam in the address resumes there instead of at the first
 * exam.
 *
 * Kept in localStorage so it outlasts a reload or a new tab. Only the address
 * is kept (VR, exam number, the filters in it), never anything read from the
 * exam itself.
 */
const STORAGE_KEY = "mirabelle.lastExamInVr";

function entryKey(page, vr) {
  return `${page}|${vr}`;
}

function readAll() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return stored && typeof stored === "object" ? stored : {};
  } catch (error) {
    console.warn("Couldn't read the last exam of each VR:", error);
    return {};
  }
}

function writeAll(all) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch (error) {
    // Private mode or a full quota: the VR opens at its first exam next time.
    console.warn("Couldn't save the last exam of this VR:", error);
  }
}

/**
 * Remembers the address on screen as the last exam of `vr` on `page`
 * ("review/dicom", "review/nifti", "mask" or "mask/review"), whenever an
 * exam is open.
 *
 * @param {string} page the route's prefix, before "/vr/"
 * @param {string} vr
 * @param {string | null} examId the exam on screen, null while none is
 */
export function useRememberLastExam(page, vr, examId) {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!vr || examId == null) return;
    const all = readAll();
    all[entryKey(page, vr)] = { id: String(examId), path: pathname };
    writeAll(all);
  }, [page, vr, examId, pathname]);
}

/**
 * The exam the curator was last on in `vr` on `page`, or null. The Explorer
 * points at it when the curator comes back from the viewer.
 *
 * @param {string} page
 * @param {string} vr
 * @returns {string | null}
 */
export function lastExamId(page, vr) {
  const last = readAll()[entryKey(page, vr)];
  return typeof last?.id === "string" ? last.id : null;
}

/**
 * Where to resume `vr` on `page`: the remembered address, if its exam is
 * still in the VR's list. Null otherwise, and the page starts at the first.
 *
 * @param {string} page
 * @param {string} vr
 * @param {Array} items the VR's exams, as the route lists them
 * @returns {string | null}
 */
export function lastExamPath(page, vr, items) {
  if (!Array.isArray(items)) return null;
  // Settings > Reviews can make a review start at its first exam instead.
  if (!settingValue("resumeVr")) return null;
  const last = readAll()[entryKey(page, vr)];
  if (typeof last?.path !== "string") return null;
  if (!last.path.startsWith(`/${page}/vr/${vr}/`)) return null;
  const stillListed = items.some((item) => examIdOf(item) === last.id);
  return stillListed ? last.path : null;
}

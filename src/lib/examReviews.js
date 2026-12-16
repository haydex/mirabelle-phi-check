/**
 * The visual review each DICOM exam belongs to, for a page opened on an exam
 * alone: its address has only the exam's number (components/HeaderCrumbs).
 *
 * Filled from the exam details the pages already fetch (visualreview.js), so
 * it costs no request of its own. Only the two numbers are kept, in memory.
 */
import { useSyncExternalStore } from "react";

const reviewOfExam = new Map();
const listeners = new Set();

/**
 * @param {string | number} iec
 * @param {string | number | null | undefined} reviewId
 */
export function rememberExamReview(iec, reviewId) {
  if (reviewId == null) return;
  const exam = String(iec);
  const review = String(reviewId);
  if (reviewOfExam.get(exam) === review) return;
  reviewOfExam.set(exam, review);
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The number of the exam's review, or null while its details haven't come in
 * and for an exam that has none.
 *
 * @param {string | null | undefined} iec
 * @returns {string | null}
 */
export function useExamReview(iec) {
  return useSyncExternalStore(
    subscribe,
    () => reviewOfExam.get(String(iec)) ?? null,
  );
}

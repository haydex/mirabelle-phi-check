/**
 * Posda's file ids for the DICOM exams loaded lately, in slice order.
 *
 * The viewer only needs each file's path, so the ids are dropped when a frame
 * list becomes image ids (utilities.getIECInfo). The DICOM dump is asked for by
 * file id, and this is where the Details panel finds them.
 */
import { useSyncExternalStore } from "react";

// A review walks through hundreds of exams; only the last few can be on screen.
const KEPT_EXAMS = 8;
const NO_FILES = Object.freeze([]);

/** @type {Map<string, {fileId: number, path: string}[]>} newest last */
const filesByExam = new Map();
const listeners = new Set();

function forgetOldestExams() {
  while (filesByExam.size > KEPT_EXAMS) {
    filesByExam.delete(filesByExam.keys().next().value);
  }
}

/**
 * Keep the file ids of an exam's frame list. Loading the same exam again (its
 * masked files, say, after its originals) replaces what was kept.
 *
 * @param {number|string} iec
 * @param {{file_id?: number, path: string}[]} files as Posda lists them
 */
export function rememberExamFiles(iec, files) {
  const key = String(iec);
  const known = files
    .filter((file) => file.file_id != null)
    .map((file) => ({ fileId: file.file_id, path: file.path }));
  filesByExam.delete(key);
  filesByExam.set(key, Object.freeze(known));
  forgetOldestExams();
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The exam's files, once its frame list has loaded; empty until then, and for
 * an exam with no DICOM files (NIfTI).
 *
 * @param {number|string|undefined} iec
 * @returns {readonly {fileId: number, path: string}[]}
 */
export function useExamFiles(iec) {
  return useSyncExternalStore(
    subscribe,
    () => filesByExam.get(String(iec)) ?? NO_FILES,
  );
}

// "wadouri:/files/<path>" or "wadouri:/files/<path>?frame=3"
function pathOfImageId(imageId) {
  const match = /^wadouri:\/files\/([^?]+)/.exec(imageId ?? "");
  return match ? match[1] : null;
}

/**
 * Which of `files` an image comes from.
 *
 * @param {readonly {path: string}[]} files
 * @param {string|null|undefined} imageId
 * @returns {number} its index, or -1 when the image isn't one of this exam's
 */
export function fileIndexOfImage(files, imageId) {
  const path = pathOfImageId(imageId);
  return path === null ? -1 : files.findIndex((file) => file.path === path);
}

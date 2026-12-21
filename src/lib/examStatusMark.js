/**
 * The small status mark beside an exam's number on the strips of exams: where
 * the exam is in its work, as one icon. On the mask pages the mark takes the
 * colour of the step the exam is waiting on or was finished by (`step`: pink
 * Mask, blue Review, as on the Mask | Review switch), so a row of exams reads
 * as how far each one has come. A status that belongs to neither step (skipped,
 * not maskable) has no step, and is drawn in the strip's own ink.
 *
 * The masking statuses, in the order an exam goes through them, are listed in
 * lib/iecExplorerData.js.
 */
import { statusKind } from "@/lib/iecExplorerData";

const mark = (icon, label, step = null, filled = false) =>
  Object.freeze({ icon, label, step, filled });

const SKIPPED = mark("do_not_disturb_on", "Skipped");

const MASK_MARKS = Object.freeze({
  "": mark("radio_button_unchecked", "Needs a mask", "mask"),
  created: mark("radio_button_unchecked", "Needs a mask", "mask"),
  "ready-to-process": mark("pending", "Mask sent, waiting", "mask", true),
  "in-process": mark("pending", "Mask being made", "mask", true),
  "process-complete": mark(
    "radio_button_unchecked",
    "Masked, needs review",
    "review",
  ),
  accepted: mark("check_circle", "Mask accepted", "review", true),
  rejected: mark("cancel", "Mask rejected", "review", true),
  nonmaskable: mark("block", "Not maskable"),
});

const REVIEW_MARKS = Object.freeze({
  pending: mark("radio_button_unchecked", "Not reviewed yet"),
  done: mark("check_circle", "Reviewed", null, true),
  skipped: SKIPPED,
});

function isMaskKind(kind) {
  return kind === "mask" || kind === "mask-review";
}

/**
 * The mark for an exam of a `kind` list with the backend's `status`, or null:
 * the list has no statuses (NIfTI), the exam's isn't known yet, or it is one
 * this file hasn't met.
 *
 * @param {string} kind the list's kind (lib/iecExplorerData)
 * @param {string | null | undefined} status the row's raw status; undefined
 *   until the row is known
 * @returns {{ icon: string, label: string, step: "mask" | "review" | null,
 *   filled: boolean } | null}
 */
export function examStatusMark(kind, status) {
  if (status === undefined) return null;
  const word = String(status ?? "").toLowerCase();
  if (word.includes("skip")) return SKIPPED;
  if (isMaskKind(kind)) return MASK_MARKS[word] ?? null;
  return REVIEW_MARKS[statusKind(kind, status)] ?? null;
}

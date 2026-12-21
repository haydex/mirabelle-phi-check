/**
 * How many exams of the review on screen have each decision, as the IEC
 * Explorer knows their statuses, for the review actions' readouts. The
 * explorer card of an exam page writes it (IecExplorer.jsx); it isn't
 * cleared when that card goes, so a page swap (Mask ↔ Review) doesn't blank
 * the bar, and a reader checks `kind` instead.
 */
import { useSyncExternalStore } from "react";

import { statusKind } from "@/lib/iecExplorerData";

/**
 * @typedef {object} ReviewTally
 * @property {string | null} kind the list's kind (lib/iecExplorerData)
 * @property {number} total exams in the review
 * @property {number} known exams whose status is known yet
 * @property {Record<string, number>} counts exams per decision
 * @property {string | null} current the exam on screen's decision
 */

/** @type {ReviewTally} */
const NO_TALLY = Object.freeze({
  kind: null,
  total: 0,
  known: 0,
  counts: Object.freeze({}),
  current: null,
});

const DICOM_DECISIONS = new Set(["good", "bad", "blank", "scout", "other"]);

let tally = NO_TALLY;
const listeners = new Set();

/**
 * The decision a stored status stands for, named as the review actions are
 * (OperationsPanel), or null for none yet. The Mask page's every finished
 * status but skipped and not maskable is a submitted mask.
 *
 * @param {string} kind
 * @param {string | null | undefined} status
 * @returns {string | null}
 */
export function decisionOf(kind, status) {
  if (status == null) return null;
  const word = String(status)
    .toLowerCase()
    .replace(/[\s_-]/g, "");
  if (word.includes("skip")) return "skipped";
  if (word.includes("nonmaskable")) return "nonmaskable";
  if (kind === "dicom-review") {
    if (word.startsWith("flag")) return "flagged";
    return DICOM_DECISIONS.has(word) ? word : null;
  }
  if (kind === "mask-review") {
    return word === "accepted" || word === "rejected" ? word : null;
  }
  if (kind === "mask") {
    return statusKind(kind, status) === "done" ? "masked" : null;
  }
  return null;
}

/**
 * @param {string} kind
 * @param {string[]} ids the review's exams
 * @param {string | null} currentId
 * @param {(id: string) => {status?: string} | undefined} infoFor
 * @returns {ReviewTally}
 */
export function tallyReview(kind, ids, currentId, infoFor) {
  const counts = {};
  let known = 0;
  for (const id of ids) {
    const status = infoFor(id)?.status;
    if (status === undefined) continue;
    known += 1;
    const decision = decisionOf(kind, status);
    if (decision) counts[decision] = (counts[decision] ?? 0) + 1;
  }
  const current = currentId
    ? decisionOf(kind, infoFor(currentId)?.status)
    : null;
  return { kind, total: ids.length, known, counts, current };
}

function sameCounts(a, b) {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => a[key] === b[key])
  );
}

const sameTally = (a, b) =>
  a.kind === b.kind &&
  a.total === b.total &&
  a.known === b.known &&
  a.current === b.current &&
  sameCounts(a.counts, b.counts);

/** @param {ReviewTally} next */
export function setReviewTally(next) {
  if (sameTally(tally, next)) return;
  tally = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** @returns {ReviewTally} */
export function useReviewTally() {
  return useSyncExternalStore(subscribe, () => tally);
}

/**
 * Whether Posda and its Masker are working, for the title bar's server status.
 *
 * Checked every CHECK_MS with small read-only requests: the curator's account
 * (Posda looks it up in its database, so an answer means both are up), then
 * the masking statuses of the review on screen (maskerReading.js). They go
 * through the app's own requests (lib/http), so a check also brings up the
 * connection banner, and clears it once Posda is back.
 *
 * Checks stop while the tab is hidden or the curator has been away for
 * AWAY_AFTER_MS. Posda ends a sign-in after an hour without a request, and
 * checking on an empty chair would keep it open.
 */
import { useSyncExternalStore } from "react";

import { describeError } from "@/lib/describeError";
import requestJSON from "@/lib/http";
import { messages } from "@/lib/messages";
import { addNotification } from "@/lib/notificationLog";
import { ACCOUNT_URL } from "@/lib/posdaSession";

import { maskerState, readMasker } from "./maskerReading";

const CHECK_MS = 60_000;
const AWAY_AFTER_MS = 10 * 60_000;
// The first check lets the exam's own requests go first.
const FIRST_CHECK_MS = 3000;
// How many checks are remembered: half an hour of them.
export const CHECKS_KEPT = 30;
const ACTIVITY_EVENTS = ["pointermove", "pointerdown", "keydown", "wheel"];

/**
 * @typedef {{ at: number, ms: number, ok: boolean, status: number | null }}
 *   PosdaCheck
 */

/**
 * @typedef {object} ServerStatus
 * @property {boolean} checking
 * @property {PosdaCheck | null} posda the last check of Posda
 * @property {PosdaCheck[]} checks the last CHECKS_KEPT, oldest first
 * @property {string | null} reviewId the review the Masker is judged by
 * @property {import("./maskerReading").MaskerReading | null} masker
 * @property {boolean} maskerUnreadable the last reading of it failed
 */

/** @type {ServerStatus} */
let status = {
  checking: false,
  posda: null,
  checks: [],
  reviewId: null,
  masker: null,
  maskerUnreadable: false,
};
let lastActiveAt = Date.now();
const listeners = new Set();

function update(changes) {
  status = { ...status, ...changes };
  listeners.forEach((listener) => listener());
}

async function checkPosda() {
  const startedAt = performance.now();
  const answer = (ok, httpStatus = null) => ({
    at: Date.now(),
    ms: performance.now() - startedAt,
    ok,
    status: httpStatus,
  });
  try {
    await requestJSON(ACCOUNT_URL, undefined, { quiet: true });
    return answer(true);
  } catch (error) {
    console.warn("[Server status] Posda:", describeError(error));
    return answer(false, error.status);
  }
}

async function checkMasker(reviewId) {
  try {
    const masker = await readMasker(reviewId);
    // The curator has moved on to another review meanwhile.
    if (status.reviewId !== reviewId) return;
    logNewTrouble(status.masker, masker);
    update({ masker, maskerUnreadable: false });
  } catch (error) {
    console.warn("[Server status] Masker:", describeError(error));
    if (status.reviewId === reviewId) update({ maskerUnreadable: true });
  }
}

// The activity log gets the Masker's trouble as it starts.
function logNewTrouble(before, after) {
  const state = maskerState(after);
  const title = messages.serverStatus.log[state];
  const isOngoing = before !== null && maskerState(before) === state;
  if (title && !isOngoing) addNotification(title, { kind: "error" });
}

/** Check Posda, then the Masker, now. Does nothing while a check is under way. */
export async function checkServer() {
  if (status.checking) return;
  update({ checking: true });
  const { reviewId } = status;
  const posda = await checkPosda();
  update({ posda, checks: [...status.checks, posda].slice(-CHECKS_KEPT) });
  if (posda.ok && reviewId) await checkMasker(reviewId);
  update({ checking: false });
  // Another review was opened during the check.
  if (posda.ok && status.reviewId !== reviewId) checkServer();
}

/**
 * Judge the Masker by this review from now on. A page without one (null)
 * keeps the last, so the home page still has something to go by.
 *
 * @param {string | null} reviewId
 */
export function watchReview(reviewId) {
  if (!reviewId || reviewId === status.reviewId) return;
  update({ reviewId, masker: null, maskerUnreadable: false });
  // Before the first check, that one takes it along.
  if (status.posda) checkServer();
}

function checkIfPresent() {
  const isAway = Date.now() - lastActiveAt > AWAY_AFTER_MS;
  if (!document.hidden && !isAway) checkServer();
}

/**
 * Start checking, until the returned function is called.
 *
 * @returns {() => void}
 */
export function startChecking() {
  const onActivity = () => {
    const wasAway = Date.now() - lastActiveAt > AWAY_AFTER_MS;
    lastActiveAt = Date.now();
    if (wasAway) checkIfPresent();
  };
  const first = setTimeout(checkIfPresent, FIRST_CHECK_MS);
  const timer = setInterval(checkIfPresent, CHECK_MS);
  ACTIVITY_EVENTS.forEach((name) =>
    window.addEventListener(name, onActivity, { passive: true }),
  );
  return () => {
    clearTimeout(first);
    clearInterval(timer);
    ACTIVITY_EVENTS.forEach((name) =>
      window.removeEventListener(name, onActivity),
    );
  };
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** @returns {ServerStatus} */
export function useServerStatus() {
  return useSyncExternalStore(subscribe, () => status);
}

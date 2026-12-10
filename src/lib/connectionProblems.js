/**
 * Problems reaching Posda that stop everything at once: not signed in, Posda
 * out of reach (off the VPN), Posda not answering, or the browser offline.
 *
 * While one lasts, every request fails the same way, so it is shown once, in
 * the banner under the header (ConnectionNotice), with what to do about it,
 * rather than as a toast per failed request. The banner goes away by itself as
 * soon as a request gets through again.
 *
 * Not being signed in also brings up the sign-in screen (SignInDialog), which
 * signs in to Posda from here (lib/posdaSession).
 *
 * A request still waiting after SLOW_AFTER_MS shows there too: off the VPN, a
 * request can hang for over a minute before it fails.
 */

import { useSyncExternalStore } from "react";

import { messages } from "./messages";
import { addNotification } from "./notificationLog";

/** @typedef {"signedOut" | "unreachable" | "offline" | "serverDown"} Problem */

// 401: no sign-in, or an expired one. 403: a sign-in Posda won't accept.
const AUTH_STATUSES = new Set([401, 403]);

// nginx's answers when papi is down, restarting or too slow.
const SERVER_DOWN_STATUSES = new Set([502, 503, 504]);

// How the webpack dev server's proxy answers (as a 500 or a 504) when it can't
// reach Posda at all, which off the VPN is every request.
const PROXY_FAILURE = /^Error occurred while trying to proxy/;

// What fetch rejects with when no response came back at all, in Chrome,
// Firefox and Safari. Only ever matched against a TypeError's message.
const FETCH_FAILED =
  /^(Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed)$/;

const SLOW_AFTER_MS = 10_000;

// webpack writes the build's mode in here: "development" on the dev server.
// eslint-disable-next-line no-undef
export const ON_DEV_SERVER = process.env.NODE_ENV === "development";

// Posda's own sign-in page, offered on the sign-in screen as the other way in.
// A built Mirabelle is served by Posda's own server, so /posda there is the
// right Posda wherever it runs. The dev server proxies only /papi and /files,
// so it links to production's.
export const POSDA_SIGN_IN_URL = ON_DEV_SERVER
  ? "https://posda.uams.edu/posda"
  : "/posda";

/**
 * The problem a failed response points to, or null for any other failure.
 *
 * @param {number} [status]
 * @param {string} [body] the start of the response's body
 * @returns {Problem | null}
 */
export function problemFromResponse(status, body = "") {
  if (AUTH_STATUSES.has(status)) return "signedOut";
  if (PROXY_FAILURE.test(body)) return "unreachable";
  if (SERVER_DOWN_STATUSES.has(status)) return "serverDown";
  return null;
}

/**
 * The problem behind a request that got no response at all.
 *
 * @returns {Problem}
 */
export function problemWithoutResponse() {
  return isOffline() ? "offline" : "unreachable";
}

/**
 * The connection problem behind a thrown value, or null if it isn't one: an
 * ApiError's `problem`, a failed image download's status, or fetch's own
 * network failure.
 *
 * @param {unknown} error
 * @returns {Problem | null}
 */
export function problemOf(error) {
  if (!error || typeof error !== "object") return null;
  if (typeof error.problem === "string") return error.problem;
  const download = downloadOf(error);
  if (download) return problemOfDownload(download);
  if (error instanceof TypeError && FETCH_FAILED.test(error.message)) {
    return problemWithoutResponse();
  }
  return null;
}

/**
 * Show the banner if a connection problem is behind `error`.
 *
 * @param {unknown} error
 * @returns {Problem | null} the problem, if there was one
 */
export function reportProblemOf(error) {
  const problem = problemOf(error);
  if (problem) {
    reportConnectionProblem(problem, {
      status: statusOf(error),
      changeFailed: error.savesChanges === true,
    });
  }
  return problem;
}

// The DICOM loader rejects with its XMLHttpRequest, bare or wrapped.
function downloadOf(error) {
  if (typeof XMLHttpRequest === "undefined") return null;
  const candidates = [error, error.error, error.request];
  return candidates.find((value) => value instanceof XMLHttpRequest) ?? null;
}

// Status 0 is also a download the app cancelled itself, so there only the
// browser being offline counts.
function problemOfDownload(xhr) {
  if (xhr.status === 0) return isOffline() ? "offline" : null;
  return problemFromResponse(xhr.status, bodyStartOf(xhr));
}

// Enough of a failed download's body to spot the dev server's proxy error.
function bodyStartOf(xhr) {
  const { response } = xhr;
  if (response instanceof ArrayBuffer) {
    const length = Math.min(64, response.byteLength);
    return new TextDecoder().decode(new Uint8Array(response, 0, length));
  }
  return typeof response === "string" ? response.slice(0, 64) : "";
}

function statusOf(error) {
  const status = error.status ?? downloadOf(error)?.status;
  return Number.isInteger(status) && status > 0 ? status : null;
}

function isOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

// ---------------------------------------------------------------------------
// What the banner shows.

/**
 * @typedef {object} ConnectionNotice
 * @property {Problem | null} problem
 * @property {number | null} status   the last failure's HTTP status, if any
 * @property {boolean} changeFailed   a request that saves something failed
 * @property {boolean} slow           a request has waited SLOW_AFTER_MS
 * @property {string | null} hidden   what the curator closed the banner on
 * @property {boolean} signInOpen     the sign-in screen is up (SignInDialog)
 */

const NO_PROBLEM = { problem: null, status: null, changeFailed: false };

let notice = { ...NO_PROBLEM, slow: false, hidden: null, signInOpen: false };
let slowRequests = 0;
let anyRequestWorked = false;
const listeners = new Set();

function update(changes) {
  const next = { ...notice, ...changes };
  // Once there's nothing to show, a closed banner comes back for what's next.
  if (shownKind(next) === null) next.hidden = null;
  if (asksForSignIn(notice, next)) next.signInOpen = true;
  addToNotificationsIfNew(notice, next);
  notice = next;
  listeners.forEach((listener) => listener());
}

// The bell's list gets each problem as it starts, whether the banner or the
// whole page (ConnectionPage) shows it, or the curator has closed the banner.
function addToNotificationsIfNew(before, after) {
  const kind = shownKind(after);
  if (kind === null || kind === shownKind(before)) return;
  const copy = messages.connection[kind];
  const lostChange = after.changeFailed && copy.bodyAfterChange;
  addNotification(copy.title, {
    kind: kind === "slow" ? "info" : "error",
    detail: lostChange ? copy.bodyAfterChange : copy.body,
  });
}

// The sign-in screen comes up by itself when a request first finds the curator
// signed out. After that it is theirs to put away and bring back, so it never
// returns on its own while they stay signed out. Not on the dev server, whose
// requests are signed in by MIRA_API_TOKEN whatever the curator types.
function asksForSignIn(before, after) {
  if (ON_DEV_SERVER) return false;
  return after.problem === "signedOut" && before.problem !== "signedOut";
}

/**
 * What the banner is about: the problem, else a slow request, else nothing.
 *
 * @param {ConnectionNotice} notice
 * @returns {Problem | "slow" | null}
 */
export function shownKind({ problem, slow }) {
  return problem ?? (slow ? "slow" : null);
}

/**
 * @param {Problem} problem
 * @param {object} [details]
 * @param {number | null} [details.status] the failed request's HTTP status
 * @param {boolean} [details.changeFailed] the request was saving something
 */
export function reportConnectionProblem(
  problem,
  { status = null, changeFailed = false } = {},
) {
  const ongoing = notice.problem === problem;
  update({
    problem,
    status,
    changeFailed: changeFailed || (ongoing && notice.changeFailed),
  });
}

/** A request got through, so whatever was stopping them is over. */
export function reportConnectionWorks() {
  anyRequestWorked = true;
  if (notice.problem !== null) update(NO_PROBLEM);
}

/**
 * Whether any request has got through since the page was opened. While none
 * has, nothing is loaded, so there is no work on screen to lose.
 *
 * @returns {boolean}
 */
export function hasAnyRequestWorked() {
  return anyRequestWorked;
}

/**
 * Whether the problem has left the page with nothing on it: no request has
 * got through since the page was opened. Then the problem takes the page
 * (ConnectionPage) rather than sitting as a banner over empty panels. A save
 * that failed keeps the banner, which says the change has to be made again.
 *
 * @param {ConnectionNotice} notice
 * @returns {boolean}
 */
export function leavesPageEmpty({ problem, changeFailed }) {
  return problem !== null && !changeFailed && !anyRequestWorked;
}

/** Bring up the sign-in screen (the banner's Sign in button). */
export function openSignIn() {
  update({ signInOpen: true });
}

/** Put the sign-in screen away: signed in, or "Not now". */
export function closeSignIn() {
  update({ signInOpen: false });
}

/** The curator closed the banner: it stays closed until something else is wrong. */
export function hideConnectionNotice() {
  update({ hidden: shownKind(notice) });
}

/**
 * Call as a request starts, and call what it returns as the request ends. A
 * request still running after SLOW_AFTER_MS shows the "still waiting" banner.
 *
 * @returns {() => void}
 */
export function watchForSlowRequest() {
  let counted = false;
  const timer = setTimeout(() => {
    counted = true;
    slowRequests += 1;
    update({ slow: true });
  }, SLOW_AFTER_MS);

  return function requestEnded() {
    clearTimeout(timer);
    if (!counted) return;
    slowRequests -= 1;
    if (slowRequests === 0) update({ slow: false });
  };
}

function onOffline() {
  reportConnectionProblem("offline");
}

function onOnline() {
  if (notice.problem === "offline") update(NO_PROBLEM);
}

// The browser's own online and offline events are watched while the banner
// is mounted, so going offline shows before any request fails.
function subscribe(listener) {
  if (listeners.size === 0) {
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    if (isOffline()) onOffline();
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.removeEventListener("offline", onOffline);
    window.removeEventListener("online", onOnline);
  };
}

/** @returns {ConnectionNotice} */
export function useConnectionNotice() {
  return useSyncExternalStore(subscribe, () => notice);
}

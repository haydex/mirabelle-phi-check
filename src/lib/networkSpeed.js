/**
 * How fast exams come down from Posda, and how healthy the connection is,
 * for the Memory button's card and the Memory panel's Network tab.
 *
 * Measured from the app's own requests, never from a test download: the
 * browser times every request it makes (Resource Timing), so each image file
 * from /files and each answer from /papi says how many bytes came and how
 * long they took. No request is made to measure, besides the small account
 * request behind "Check now" (checkNow), the same one the app makes at start.
 *
 * Download speed is the bytes of exam image files (FILE_PATH) that came over the
 * last SPEED_WINDOW_MS, divided by the time any of them was under way, from
 * asking to the last byte. Cornerstone downloads several files at once, so a
 * single file's speed would say far less than the link gives; the time the
 * downloads overlap is counted once. The wait for the first byte is counted
 * too: a file that waits 10 s and then comes in a burst (the dev proxy can
 * bunch bytes) came slowly, whatever the burst's own pace. /papi answers are
 * left out, as their time is mostly Posda working. Between downloads the last
 * speed measured is shown; the history keeps only live readings.
 *
 * Response time is how long Posda takes to start answering a request (from
 * the request leaving to the first byte back): the network's round trip plus
 * Posda's own work. The typical one (the median) over RESPONSE_WINDOW_MS.
 *
 * Nothing is measured while nothing downloads. `measuring` says a download
 * is under way (an exam loading, or image files still arriving), so the
 * header can show the speed being taken rather than an empty measure.
 *
 * Numbers only: no address or exam is kept, only sizes and times.
 */
import { useSyncExternalStore } from "react";

import { problemOf } from "@/lib/connectionProblems";
import store from "@/store";

const ONE_SECOND_MS = 1000;
// One reading for the history every this long, and how many are kept: the
// last two minutes.
const SAMPLE_MS = 2000;
const HISTORY_LENGTH = 60;
const SPEED_WINDOW_MS = 20_000;
const RESPONSE_WINDOW_MS = 60_000;
// Image files that finished this recently mean more are still arriving: a
// little over one reading, so the measuring look holds between files.
const STILL_ARRIVING_MS = SAMPLE_MS + 500;
// Smaller answers are mostly waiting, so they would only drag the speed down.
const LEAST_BYTES_FOR_SPEED = 32 * 1024;
// Less time than this spent downloading says nothing about the speed.
const LEAST_BUSY_MS = 40;
// What a review CT holds as files: 300 slices of 512 × 512 at 16 bits.
export const TYPICAL_CT_BYTES = 150 * 1024 ** 2;
// Posda's requests: the API and its image files.
const POSDA_PATHS = /^\/(papi|files)\//;
// The exam image files, the only requests the download speed is taken from:
// DICOM slices (/files), a NIfTI review's files (/papi/v1/files/<id>/…) and
// Mask Review's files (/papi/v1/masking/<iec>/reviewfiles/download). Without
// the last two, those reviews never had a speed to show.
const FILE_PATH =
  /^\/(files\/|papi\/v1\/files\/|papi\/v1\/masking\/[^/]+\/reviewfiles\/download$)/;

/** What a download speed means, from the fastest (megabits a second). */
export const SPEED_RATINGS = Object.freeze([
  { id: "fast", from: 50, label: "Fast", icon: "bolt" },
  { id: "good", from: 10, label: "Good", icon: "check_circle" },
  { id: "slow", from: 2, label: "Slow", icon: "warning" },
  { id: "heavy", from: 0, label: "Very slow", icon: "error" },
]);

/** What a response time means, from the quickest (ms). */
export const RESPONSE_RATINGS = Object.freeze([
  { id: "fast", upTo: 150, label: "Quick", icon: "bolt" },
  { id: "good", upTo: 400, label: "Good", icon: "check_circle" },
  { id: "slow", upTo: 1500, label: "Slow", icon: "warning" },
  { id: "heavy", upTo: Infinity, label: "Very slow", icon: "error" },
]);

/** @param {number} mbps */
export function rateSpeed(mbps) {
  return SPEED_RATINGS.find((rating) => mbps >= rating.from);
}

/** @param {number} ms */
export function rateResponse(ms) {
  return RESPONSE_RATINGS.find((rating) => ms <= rating.upTo);
}

/**
 * How far round its ring a speed reaches, 0 to 1. On a log scale from 1 to
 * 1000 megabits a second, so a slow link still shows, and 10, 100 and 1000
 * sit a third, two thirds and all the way round.
 *
 * @param {number} mbps
 */
export function speedShare(mbps) {
  return Math.min(Math.max(Math.log10(Math.max(mbps, 1)) / 3, 0.02), 1);
}

/**
 * How far round its ring a response time reaches: the fuller, the longer
 * Posda takes. 2 s or more fills it.
 *
 * @param {number} ms
 */
export function responseShare(ms) {
  return Math.min(Math.max(ms / 2000, 0.02), 1);
}

/** A speed for reading: "850 kbps", "12 Mbps", "1.2 Gbps". */
export function formatSpeed(mbps) {
  if (mbps < 1) return `${Math.round(mbps * 1000)} kbps`;
  if (mbps < 10) return `${mbps.toFixed(1)} Mbps`;
  if (mbps < 1000) return `${Math.round(mbps)} Mbps`;
  return `${(mbps / 1000).toFixed(1)} Gbps`;
}

/** How long `bytes` take to arrive at `mbps`, in ms. */
export function timeToDownload(bytes, mbps) {
  return ((bytes * 8) / (mbps * 1e6)) * ONE_SECOND_MS;
}

// ---------------------------------------------------------------------------
// The record of Posda's requests.

/**
 * @typedef {object} Transfer
 * @property {number} start   when it was asked for, on the page's clock
 * @property {number} end     when the last byte came
 * @property {number} bytes   the body's size as sent
 * @property {number | null} waitMs  from asking to the first byte
 * @property {boolean} failed the answer was an error
 * @property {boolean} isFile an exam image file, not a /papi answer
 */

// A body with no bytes sent for it came from the browser's own cache, which
// says nothing about the link.
const isFromCache = (entry) =>
  entry.transferSize === 0 && entry.encodedBodySize > 0;

/** @type {Transfer[]} */
let transfers = [];
let totalBytes = 0;
let totalRequests = 0;
let watching = false;
let checking = false;
let lastCheck = null;
// The last download speed measured, shown while nothing is downloading.
let lastMbps = null;
// When the last image file finished, on the page's clock.
let lastFileEnd = -Infinity;

/**
 * @typedef {object} NetworkSample
 * @property {number} at     wall-clock time
 * @property {number | null} mbps
 * @property {number | null} responseMs
 */

/** @type {NetworkSample[]} */
let history = [];
let snapshot = readNetwork();
const listeners = new Set();

function isPosdaRequest(entry) {
  try {
    const url = new URL(entry.name, window.location.href);
    return (
      url.origin === window.location.origin && POSDA_PATHS.test(url.pathname)
    );
  } catch (error) {
    console.warn("[Network] An unreadable request address", error);
    return false;
  }
}

function transferOf(entry) {
  const asked = entry.requestStart > 0 ? entry.requestStart : entry.fetchStart;
  const status = entry.responseStatus ?? 0;
  return {
    start: asked,
    end: entry.responseEnd,
    bytes: entry.encodedBodySize || entry.transferSize || 0,
    waitMs: entry.responseStart > asked ? entry.responseStart - asked : null,
    failed: status >= 400,
    isFile: FILE_PATH.test(new URL(entry.name, window.location.href).pathname),
  };
}

function record(entries) {
  const oldest = performance.now() - RESPONSE_WINDOW_MS;
  const fresh = entries
    .filter((entry) => isPosdaRequest(entry) && !isFromCache(entry))
    .map(transferOf);
  fresh.forEach((transfer) => {
    totalBytes += transfer.bytes;
    totalRequests += 1;
    if (transfer.isFile) lastFileEnd = Math.max(lastFileEnd, transfer.end);
  });
  transfers = [...transfers, ...fresh].filter((each) => each.end >= oldest);
}

// The time any download was under way, with overlapping ones counted once.
function busyMs(spans) {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let total = 0;
  let reach = -Infinity;
  sorted.forEach(({ start, end }) => {
    const from = Math.max(start, reach);
    if (end > from) total += end - from;
    reach = Math.max(reach, end);
  });
  return total;
}

function speedNow(now) {
  const recent = transfers.filter(
    (each) =>
      each.isFile &&
      each.end >= now - SPEED_WINDOW_MS &&
      each.bytes >= LEAST_BYTES_FOR_SPEED &&
      !each.failed,
  );
  const ms = busyMs(recent);
  if (ms < LEAST_BUSY_MS) return null;
  const bytes = recent.reduce((sum, each) => sum + each.bytes, 0);
  return (bytes * 8) / (ms / ONE_SECOND_MS) / 1e6;
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

// The browser's own guess at the link (Chrome and Edge), which it rounds and
// caps at 10 Mbps, so it is only shown beside what was measured.
function browserEstimate() {
  const link = typeof navigator === "undefined" ? null : navigator.connection;
  if (!link || typeof link.downlink !== "number") return null;
  return {
    kind: link.effectiveType ?? null,
    mbps: link.downlink,
    roundTripMs: typeof link.rtt === "number" ? link.rtt : null,
    saveData: Boolean(link.saveData),
  };
}

// An exam loading (the app's loading indicator is up) or image files still
// arriving: the speed is being taken.
function isDownloading(now) {
  return (
    Boolean(store.getState().options.loading) ||
    now - lastFileEnd < STILL_ARRIVING_MS
  );
}

function readNetwork() {
  const now = typeof performance === "undefined" ? 0 : performance.now();
  const lastMinute = transfers.filter(
    (each) => each.end >= now - RESPONSE_WINDOW_MS,
  );
  const waits = lastMinute
    .map((each) => each.waitMs)
    .filter((ms) => ms !== null);
  return {
    mbps: lastMbps,
    measuring: isDownloading(now),
    responseMs: median(waits),
    requestsLastMinute: lastMinute.length,
    failedLastMinute: lastMinute.filter((each) => each.failed).length,
    totalBytes,
    totalRequests,
    online: typeof navigator === "undefined" ? true : navigator.onLine,
    browser: browserEstimate(),
    history,
    checking,
    lastCheck,
  };
}

function publish() {
  snapshot = readNetwork();
  listeners.forEach((listener) => listener());
}

function takeSample() {
  const mbps = speedNow(performance.now());
  if (mbps !== null) lastMbps = mbps;
  const { responseMs } = readNetwork();
  history = [...history, { at: Date.now(), mbps, responseMs }].slice(
    -HISTORY_LENGTH,
  );
  publish();
}

/**
 * Start timing Posda's requests, once, as the header mounts: the speed is
 * then known before the curator first asks for it. The browser hands over the
 * requests made before this too (`buffered`), up to its own limit.
 */
export function watchNetwork() {
  if (watching || typeof PerformanceObserver === "undefined") return;
  watching = true;
  try {
    const observer = new PerformanceObserver((list) =>
      record(list.getEntries()),
    );
    observer.observe({ type: "resource", buffered: true });
  } catch (error) {
    console.warn("[Network] This browser can't time its requests", error);
  }
  window.addEventListener("online", publish);
  window.addEventListener("offline", publish);
  // The measuring look starts as an exam starts loading, not at the next
  // reading.
  let wasLoading = store.getState().options.loading;
  store.subscribe(() => {
    const { loading } = store.getState().options;
    if (loading === wasLoading) return;
    wasLoading = loading;
    publish();
  });
  setInterval(takeSample, SAMPLE_MS);
  takeSample();
}

/**
 * Ask Posda for the curator's account, the app's smallest read-only request,
 * and time the answer: the response time, now. It goes through the app's own
 * requests (lib/http), so a problem it finds shows in the banner as well.
 *
 * @param {() => Promise<unknown>} ask the request, as a function
 * @returns {Promise<void>}
 */
export async function checkNow(ask) {
  if (checking) return;
  checking = true;
  publish();
  const startedAt = performance.now();
  try {
    await ask();
    lastCheck = {
      at: Date.now(),
      ms: performance.now() - startedAt,
      problem: null,
    };
  } catch (error) {
    console.warn("[Network] Check failed", error);
    lastCheck = { at: Date.now(), ms: null, problem: problemOf(error) };
  } finally {
    checking = false;
    takeSample();
  }
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The network's numbers, read again every SAMPLE_MS.
 *
 * @returns {ReturnType<typeof readNetwork>}
 */
export function useNetwork() {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/**
 * How the Masker is doing, worked out from one review's exams.
 *
 * Posda has no way to ask whether the Masker is running: it is a worker that
 * picks up submitted exams by itself. What can be seen is each exam's masking
 * status: "ready-to-process" (submitted, waiting), "in-process" (the Masker
 * has it) and "errored". So a Masker that has stopped shows as exams that
 * wait and never move.
 *
 * Read-only: the statuses come from the same filter the mask pages use. Never
 * ask /masking/getwork, a GET that hands an exam to whoever asks.
 *
 * Kept in memory: exam numbers, statuses and times, nothing else of an exam.
 */
import { getMaskingDetails } from "@/masking";
import { getFilteredIECsForMaskVR } from "@/utilities";

const MINUTE_MS = 60_000;
// The Masker takes exams in no set order, from every review, so a wait alone
// proves nothing. It is called stuck once an exam has waited this long...
const STALLED_WAIT_MS = 30 * MINUTE_MS;
// ...and nothing in the review has moved for this long.
const STALLED_STILL_MS = 10 * MINUTE_MS;
// How many exams are asked when they were submitted. A review can have
// hundreds waiting, and each is a request of its own.
const MOST_ASKED = 3;

/**
 * @typedef {object} ReviewWatch what is remembered of a review between readings
 * @property {Set<number>} waiting
 * @property {Set<number>} inProcess
 * @property {Set<number>} knownFailed   failed before this page was watching
 * @property {number} stillSince         the first reading since anything moved
 * @property {Map<number, number>} submittedAt by exam
 */

/**
 * @typedef {object} MaskerReading
 * @property {string} reviewId
 * @property {number} readAt
 * @property {number} waiting
 * @property {number} inProcess
 * @property {number} failed
 * @property {number} newlyFailed   failed since this page started watching
 * @property {number} stillMs       how long nothing has moved
 * @property {number | null} waitMs the longest wait among the exams asked
 */

/** @type {Map<string, ReviewWatch>} */
const watches = new Map();

const examsWith = async (reviewId, status) =>
  new Set(await getFilteredIECsForMaskVR(reviewId, status));

/**
 * Read how far the Masker is with a review.
 *
 * @param {string} reviewId
 * @returns {Promise<MaskerReading>}
 */
export async function readMasker(reviewId) {
  const [waiting, inProcess, failed] = await Promise.all([
    examsWith(reviewId, "ready-to-process"),
    examsWith(reviewId, "in-process"),
    examsWith(reviewId, "errored"),
  ]);
  const now = Date.now();
  const before = watches.get(reviewId);
  const asked = [...inProcess, ...waiting].slice(0, MOST_ASKED);
  const watch = {
    waiting,
    inProcess,
    knownFailed: stillFailed(before?.knownFailed ?? failed, failed),
    stillSince:
      before && !hasMoved(before, waiting, inProcess) ? before.stillSince : now,
    submittedAt: await submissionTimes(asked, before?.submittedAt),
  };
  watches.set(reviewId, watch);
  return {
    reviewId,
    readAt: now,
    waiting: waiting.size,
    inProcess: inProcess.size,
    failed: failed.size,
    newlyFailed: failed.size - watch.knownFailed.size,
    stillMs: now - watch.stillSince,
    waitMs: longestWait(watch.submittedAt, now),
  };
}

// An exam masked again after it failed counts as a new failure if it fails
// again, so it leaves the known ones as soon as it is no longer failed.
function stillFailed(known, failed) {
  return new Set([...known].filter((iec) => failed.has(iec)));
}

// Moved: the Masker picked up an exam that was waiting, or finished one.
function hasMoved(before, waiting, inProcess) {
  const pickedUp = [...before.waiting].some((iec) => !waiting.has(iec));
  const finished = [...before.inProcess].some((iec) => !inProcess.has(iec));
  // With nothing waiting before, there was nothing to move.
  const hadNone = before.waiting.size + before.inProcess.size === 0;
  return pickedUp || finished || hadNone;
}

async function submissionTimes(exams, known = new Map()) {
  const times = await Promise.all(
    exams.map(async (iec) => known.get(iec) ?? (await submittedAt(iec))),
  );
  return new Map(
    exams.map((iec, index) => [iec, times[index]]).filter(([, at]) => at),
  );
}

// When the exam's mask was last submitted, or null when Posda has no record.
async function submittedAt(iec) {
  const { history = [] } = await getMaskingDetails(iec);
  const times = history
    .filter(({ new_status: status }) => status === "ready-to-process")
    .map(({ when_changed: when }) => Date.parse(when))
    .filter(Number.isFinite);
  return times.length > 0 ? Math.max(...times) : null;
}

function longestWait(submitted, now) {
  if (submitted.size === 0) return null;
  return Math.max(0, now - Math.min(...submitted.values()));
}

/**
 * What a reading says of the Masker, the most pressing first.
 *
 * @param {MaskerReading} reading
 * @returns {"stalled" | "failing" | "working" | "waiting" | "idle"}
 */
export function maskerState(reading) {
  const { waiting, inProcess, newlyFailed, waitMs, stillMs } = reading;
  const hasWork = waiting + inProcess > 0;
  const isStalled =
    hasWork && waitMs >= STALLED_WAIT_MS && stillMs >= STALLED_STILL_MS;
  if (isStalled) return "stalled";
  if (newlyFailed > 0) return "failing";
  if (inProcess > 0) return "working";
  return hasWork ? "waiting" : "idle";
}

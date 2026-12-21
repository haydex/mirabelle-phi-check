/**
 * Every exam picture's four-view version (fourViewPicture.js): the pictures
 * made this session, and the queue that makes them.
 *
 * A picture needs a small copy of the whole exam (previewVolume's CARD copy:
 * 48 of its slices), where the usual thumbnail needs one slice. So it is
 * made after that thumbnail, for the pictures on screen only, a couple at a
 * time, and never while the exam on screen is still downloading. A copy the
 * Explorer's preview already holds is drawn from at once.
 *
 * Only the picture is kept (a JPEG of about 30 KB): a copy made for it is
 * let go of once it is drawn, so listing exams doesn't fill memory.
 */
import { describeError } from "@/lib/describeError";
import { getRowInfo, whenExamIdle } from "@/lib/iecExplorerData";

import { drawFourViews, hasFourViews } from "./fourViewPicture";
import {
  CARD,
  QUICK,
  SHARP,
  forgetPreviewCopy,
  loadPreviewVolume,
  peekPreviewVolume,
  releaseDownloadsFor,
} from "./previewVolume";

const MAKING_AT_ONCE = 2;
// Pictures kept for this session, oldest first out.
const MAX_PICTURES = 600;
// A picture that failed isn't tried again for this long.
const RETRY_MS = 60_000;
// How long a picture waits for the exam on screen to finish downloading
// before it starts anyway.
const MAX_EXAM_WAIT_MS = 20_000;
// Drawing takes a few tens of milliseconds, so it waits for a quiet moment,
// but not longer than this.
const MAX_DRAW_WAIT_MS = 400;

const pictures = new Map(); // `${kind}:${id}` -> data URL, oldest first
// `${kind}:${id}` -> when to try again: Infinity for an exam with no four
// views to show (a stack, a single image, too few slices).
const without = new Map();
// Asked for and not drawn yet, the last asked for last:
// `${kind}:${id}` -> { kind, id, name, wanted, stop }. `name` is what the
// job's files download under: its own, so a job given up and asked for
// again doesn't end the new one's downloads as it winds down.
const jobs = new Map();
let jobsMade = 0;
const making = new Set();
const listeners = new Set();

const keyOf = (kind, id) => `${kind}:${id}`;

/**
 * @param {() => void} listener told when any exam's picture has been drawn
 * @returns {() => void} stops listening
 */
export function subscribeFourViews(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** An exam's four-view picture (a data URL) if it has been drawn, else null. */
export function getFourViews(kind, id) {
  return pictures.get(keyOf(kind, id)) ?? null;
}

function keepPicture(key, dataUrl) {
  pictures.delete(key);
  pictures.set(key, dataUrl);
  if (pictures.size > MAX_PICTURES) {
    pictures.delete(pictures.keys().next().value);
  }
  listeners.forEach((listener) => listener());
}

const isWithout = (key) => (without.get(key) ?? 0) > Date.now();

/**
 * Ask for an exam's four-view picture; subscribeFourViews says when it is
 * there. Returns a function that lets go of the request: a picture nobody
 * is waiting for any more is given up, and carries on from where it stopped
 * if it is asked for again.
 *
 * @param {string} kind the list's kind (lib/iecExplorerData)
 * @param {string} id
 */
export function requestFourViews(kind, id) {
  const key = keyOf(kind, id);
  if (pictures.has(key) || isWithout(key)) return () => {};
  const job = jobs.get(key) ?? newJob(kind, id);
  // Asked again: it's in view now, so it goes first.
  if (!making.has(job)) jobs.delete(key);
  jobs.set(key, job);
  job.wanted += 1;
  startJobs();
  return () => {
    job.wanted -= 1;
    if (job.wanted > 0) return;
    job.stop.abort();
    if (jobs.get(key) === job) jobs.delete(key);
  };
}

function newJob(kind, id) {
  jobsMade += 1;
  return {
    kind,
    id,
    name: `picture ${jobsMade}`,
    wanted: 0,
    stop: new AbortController(),
  };
}

function lastWaitingJob() {
  let last = null;
  jobs.forEach((job, key) => {
    if (!making.has(job)) last = [key, job];
  });
  return last;
}

function startJobs() {
  while (making.size < MAKING_AT_ONCE) {
    const waiting = lastWaitingJob();
    if (!waiting) return;
    runJob(...waiting);
  }
}

async function runJob(key, job) {
  making.add(job);
  try {
    const dataUrl = await makePicture(job);
    if (dataUrl) keepPicture(key, dataUrl);
    else if (dataUrl === null) without.set(key, Infinity);
  } catch (error) {
    if (!job.stop.signal.aborted) {
      console.warn(
        `[fourViewStore] no four-view picture for ${job.id}:`,
        describeError(error),
      );
      without.set(key, Date.now() + RETRY_MS);
    }
  } finally {
    releaseDownloadsFor(job.name);
    making.delete(job);
    if (jobs.get(key) === job) jobs.delete(key);
    startJobs();
  }
}

// The sharpest copy of the exam the Explorer's preview already holds.
const keptCopyOf = (kind, id) =>
  peekPreviewVolume(kind, id, SHARP) ??
  peekPreviewVolume(kind, id, QUICK) ??
  peekPreviewVolume(kind, id, CARD);

function quietMoment() {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(() => resolve(), { timeout: MAX_DRAW_WAIT_MS });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

async function pictureOf(copy) {
  if (!hasFourViews(copy)) return null;
  await quietMoment();
  return drawFourViews(copy);
}

/**
 * Resolves to the picture; to null for an exam with no four views to show;
 * or to undefined when the job was given up on the way.
 */
async function makePicture(job) {
  const { kind, id } = job;
  const { signal } = job.stop;
  const info = await getRowInfo(kind, id);
  if (!info.volumetric) return null;
  const kept = keptCopyOf(kind, id);
  if (kept) return pictureOf(kept);

  await whenExamIdle(MAX_EXAM_WAIT_MS);
  if (signal.aborted) return undefined;
  const copy = await loadPreviewVolume(kind, id, {
    signal,
    detail: CARD,
    downloadsFor: job.name,
    onProgress: () => {},
  });
  if (!copy || signal.aborted) return undefined;
  try {
    return await pictureOf(copy);
  } finally {
    forgetPreviewCopy(kind, id, CARD);
  }
}

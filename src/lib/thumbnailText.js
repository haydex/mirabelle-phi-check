/**
 * Text on the IEC Explorer's thumbnails: whether each one shows burned-in text
 * that could be PHI.
 *
 * A drawn thumbnail's frame goes through the PHI check's text detector at full
 * size, and what it finds is read on this machine to tell markers and captions
 * (PORTABLE, L, a clock) from text that could be PHI, as the viewer does. A
 * thumbnail shows one frame of the exam, so this can only say there is text on
 * it, never that the exam has none.
 *
 * The detector runs in a worker of its own, so a tile's check never waits
 * behind the exam on screen's scan in the PHI check's worker. Results are kept
 * for the session only, as boxes and grades: never pixels, and never the words
 * read, which textReading weighs and drops.
 */
import { readTextKind } from "@/features/phi/textReading";
import { LIKELY_SCORE } from "@/features/phi/textRegions";
import { describeError } from "@/lib/describeError";

// Boxes read per thumbnail, best first; any past these count as unread.
const MAX_BOXES_READ = 4;
// Results kept for this session; a few hundred bytes each.
const MAX_TEXT_RESULTS = 5000;

// ————— Results —————

const results = new Map(); // `${kind}:${id}` -> result, oldest first
let resultsVersion = 0;
const listeners = new Set();

export function subscribeThumbnailText(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Changes whenever a thumbnail's text result arrives. */
export function getThumbnailTextVersion() {
  return resultsVersion;
}

/**
 * What the text check found on an exam's thumbnail, or null before it has
 * run: { severity, boxes } where severity is "likely" or "possible" (text
 * that could be PHI), "note" (only markers and captions) or null (no text
 * found), and each box is where text is, in the frame's own pixels, with its
 * own severity: what a curator's saved decision is matched against
 * (lib/tilePhi). { failed: true, severity: null, boxes: [] } if the check
 * couldn't run.
 */
export function getThumbnailText(kind, id) {
  return results.get(`${kind}:${id}`) ?? null;
}

function recordResult(key, result) {
  results.delete(key);
  results.set(key, result);
  if (results.size > MAX_TEXT_RESULTS) {
    results.delete(results.keys().next().value);
  }
  resultsVersion += 1;
  listeners.forEach((listener) => listener());
}

/**
 * Check a drawn thumbnail's frame for text and record what's found. Never
 * rejects: a failed check is logged and recorded as failed.
 *
 * @param {string} key `${kind}:${id}`
 * @param {{pixels: ArrayLike<number>, width: number, height: number,
 *   samplesPerPixel?: number}} picture the frame, at full size
 */
export async function checkThumbnailForText(key, picture) {
  try {
    const boxes = await detectText(picture);
    const kinds = [];
    for (const box of boxes.slice(0, MAX_BOXES_READ)) {
      kinds.push(await kindOfText(picture, box));
    }
    recordResult(key, summarizeText(boxes, kinds));
  } catch (error) {
    console.warn(
      "[thumbnailText] couldn't check a thumbnail for text:",
      describeError(error),
    );
    recordResult(key, { failed: true, severity: null, boxes: [] });
  }
}

// ————— The detector's worker —————

let worker = null;
let workerStopped = false;
const pendingDetections = new Map(); // request id -> { resolve, reject }
let nextRequestId = 1;

function stopWorker(reason) {
  workerStopped = true;
  worker = null;
  pendingDetections.forEach(({ reject }) => reject(new Error(reason)));
  pendingDetections.clear();
}

function detectionWorker() {
  if (worker) return worker;
  worker = new Worker(
    new URL("../features/phi/burnedInText.worker.js", import.meta.url),
  );
  worker.onmessage = ({ data: { id, boxes, error } }) => {
    const request = pendingDetections.get(id);
    pendingDetections.delete(id);
    if (!request) return;
    // The worker sends an error's message only, never pixels.
    if (error) request.reject(new Error(error));
    else request.resolve(boxes);
  };
  worker.onerror = (event) => {
    console.error(
      "[thumbnailText] the text worker failed:",
      describeError(event),
    );
    stopWorker("The text worker stopped");
  };
  return worker;
}

// A copy goes to the worker: the picture's pixels are still needed for
// reading what it finds.
function detectText({ pixels, width, height, samplesPerPixel = 1 }) {
  if (workerStopped) {
    return Promise.reject(new Error("The text worker stopped"));
  }
  return new Promise((resolve, reject) => {
    const id = nextRequestId;
    nextRequestId += 1;
    pendingDetections.set(id, { resolve, reject });
    const copy = pixels.slice();
    try {
      detectionWorker().postMessage(
        { id, pixels: copy, width, height, samplesPerPixel },
        [copy.buffer],
      );
    } catch (error) {
      pendingDetections.delete(id);
      reject(error);
    }
  });
}

// ————— Grading —————

// "everyday", "other", "unreadable" or null (couldn't be run), as textReading
// has it. Only "everyday" changes a thumbnail's flag.
async function kindOfText(picture, box) {
  try {
    return await readTextKind(picture, box);
  } catch (error) {
    console.warn(
      "[thumbnailText] couldn't read a thumbnail's text:",
      describeError(error),
    );
    return null;
  }
}

// As the viewer grades text (textRegions): markers and captions read as such
// are notes; anything else is possible PHI, likely from LIKELY_SCORE.
function severityOfText(box, kind) {
  if (kind === "everyday") return "note";
  return box.score >= LIKELY_SCORE ? "likely" : "possible";
}

function summarizeText(found, kinds) {
  const boxes = found.map(({ x, y, width, height, score }, index) => ({
    x,
    y,
    width,
    height,
    severity: severityOfText({ score }, kinds[index]),
  }));
  return { severity: strongestSeverity(boxes), boxes };
}

/** The strongest of `boxes`' severities, or null if there are none. */
export function strongestSeverity(boxes) {
  const severities = new Set(boxes.map((box) => box.severity));
  return (
    ["likely", "possible", "note"].find((level) => severities.has(level)) ??
    null
  );
}

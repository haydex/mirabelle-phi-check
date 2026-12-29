/**
 * The biggest exam known in each DICOM review, for the library's "Largest"
 * list.
 *
 * Posda can't say which reviews hold its biggest exams: no call of its API
 * ranks them, and it tells one exam's image count per request. So this keeps,
 * for each review, the biggest exam met so far, learnt from two places:
 *   - what this browser already remembers of the exams it has shown
 *     (lib/iecExplorerData), read again each time the list opens;
 *   - a search the curator starts, which asks Posda about a few exams of each
 *     review in progress, spread across the review's list.
 * A review's biggest exam is therefore the biggest one seen, not a promise:
 * the search looks at a sample, so a single huge exam among small ones can be
 * missed until that review is opened.
 *
 * A size is the exam's size in memory once loaded. It is measured where the
 * exam's picture has been drawn or the exam opened, and worked out from its
 * number of images and its modality everywhere else.
 *
 * Kept in localStorage: for each review, its number, its biggest exam's
 * number, that exam's image count and size. Nothing read from an image.
 */
import { useEffect, useMemo, useSyncExternalStore } from "react";

import { sizeToOrderBy } from "@/components/explorerOrder";
import { formatSize } from "@/components/IecExplorer";
import { describeError } from "@/lib/describeError";
import { requestJSON } from "@/lib/http";
import {
  getCachedSizeEstimate,
  rememberedRows,
  whenExamIdle,
} from "@/lib/iecExplorerData";
import { getLoadedExamSizeBytes } from "@/lib/loadedExams";

import { numberId } from "./explorerPlaces";
import { inTurn } from "./requestTurns";
import { spreadOver } from "./reviewSummary";

const STORAGE_KEY = "mirabelle.explorer.largestExams";
const SAVE_DELAY_MS = 1000;

// The search asks about this many exams of a review, spread evenly across
// its list. Posda can list over a thousand reviews, some of thousands of
// exams: asking about every exam would be hundreds of thousands of requests.
const EXAMS_ASKED_PER_REVIEW = 8;
// An exam of only a few files may hold many frames in each (tomosynthesis,
// cine loops), so its frames are counted too. One of many files is taken to
// hold an image a file.
const FEW_FILES = 16;
// The search waits for the exam on screen to finish loading, this long at
// most, before it starts on the next review.
const MAX_EXAM_WAIT_MS = 30_000;

// The lists whose remembered rows say which review a DICOM exam belongs to.
const DICOM_LISTS = ["dicom-review", "mask", "mask-review"];

// ————— What is known —————

// Map<review, { examId, images, bytes, searched }>. `examId` is null for a
// review the search found empty. `searched` says the search has been through
// it, so it isn't asked about again.
let known = null;
let saveTimer = null;

const isCount = (value) => Number.isFinite(value) && value >= 0;

function entryOf(stored) {
  const [examId, images, bytes, searched] = Array.isArray(stored) ? stored : [];
  const exam = numberId(examId);
  if (examId !== null && !exam) return null;
  if (!isCount(images) || !isCount(bytes)) return null;
  return { examId: exam, images, bytes, searched: searched === 1 };
}

function readKnown() {
  const entries = new Map();
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    Object.entries(stored ?? {}).forEach(([review, value]) => {
      const entry = entryOf(value);
      if (numberId(review) && entry) entries.set(review, entry);
    });
  } catch (error) {
    console.warn(
      "[largestExams] couldn't read the largest exams:",
      describeError(error),
    );
  }
  return entries;
}

function knownEntries() {
  known ??= readKnown();
  return known;
}

function saveKnown() {
  saveTimer = null;
  const stored = [...knownEntries()].map(
    ([review, { examId, images, bytes, searched }]) => [
      review,
      [examId, images, bytes, searched ? 1 : 0],
    ],
  );
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(Object.fromEntries(stored)),
    );
  } catch (error) {
    // Private mode or a full quota: they last until the page closes.
    console.warn(
      "[largestExams] couldn't remember the largest exams:",
      describeError(error),
    );
  }
}

function saveSoon() {
  if (saveTimer === null) saveTimer = setTimeout(saveKnown, SAVE_DELAY_MS);
}

/** An exam's size in memory where it has been measured, else null. */
function measuredBytes(examId) {
  return getLoadedExamSizeBytes(examId) || getCachedSizeEstimate(examId);
}

/**
 * Keeps `exam` as its review's biggest if it is bigger than the one kept.
 * The one kept counts by its measured size where it has one. Returns
 * whether it was taken.
 */
function offerExam(review, exam) {
  const kept = knownEntries().get(review);
  const keptBytes = kept?.examId ? measuredBytes(kept.examId) || kept.bytes : 0;
  if (exam.bytes <= keptBytes) return false;
  knownEntries().set(review, { ...exam, searched: kept?.searched ?? false });
  return true;
}

// ————— From what the browser remembers —————

function rememberedExam(examId, info) {
  const review = numberId(info?.reviewId);
  const bytes = sizeToOrderBy({ id: examId, info });
  if (!review || !bytes) return null;
  return { review, exam: { examId, images: info.count ?? 0, bytes } };
}

/** Offers every exam whose details this browser remembers. */
function takeInRememberedExams() {
  let changed = false;
  DICOM_LISTS.forEach((list) => {
    rememberedRows(list).forEach(([examId, info]) => {
      const found = rememberedExam(examId, info);
      if (found && offerExam(found.review, found.exam)) changed = true;
    });
  });
  if (changed) saveSoon();
}

// ————— The list —————

let snapshot = null; // { reviews, search }: rebuilt whenever anything changes
let search = { running: false, looked: 0, total: 0 };
const listeners = new Set();

function listedReview([id, { examId, images, bytes }]) {
  const loaded = getLoadedExamSizeBytes(examId);
  return {
    id,
    examId,
    images,
    bytes: measuredBytes(examId) || bytes,
    // Only an exam that is loaded has a size that isn't an estimate.
    exact: Boolean(loaded),
  };
}

function buildSnapshot() {
  const reviews = [...knownEntries()]
    .filter(([, entry]) => entry.examId)
    .map(listedReview)
    .sort((a, b) => b.bytes - a.bytes || Number(b.id) - Number(a.id));
  return { reviews, search };
}

function publish() {
  snapshot = buildSnapshot();
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  snapshot ??= buildSnapshot();
  return snapshot;
}

/**
 * What a Largest card says of its review's biggest exam, the size first:
 * "~920 MB · 1,840 images · IEC 4411". The size is exact only once the exam
 * has been loaded.
 */
export function largestNote({ examId, images, bytes, exact }) {
  const size = formatSize(bytes);
  return [
    size && (exact ? size : `~${size}`),
    `${images.toLocaleString()} ${images === 1 ? "image" : "images"}`,
    `IEC ${examId}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

// ————— The search —————

let searchRun = 0; // a new number for each search; a stopped one's is stale

function askPosda(url) {
  return inTurn(
    // Quiet: a long background read stays out of the window's progress line.
    () => requestJSON(url, undefined, { quiet: true }),
    "background",
  );
}

async function countImages(examId, fileCount) {
  if (fileCount > FEW_FILES) return fileCount;
  const answer = await askPosda(`/papi/v1/iecs/${examId}/frames`);
  const frames = (answer?.frames ?? []).reduce(
    (total, file) => total + (file.num_of_frames || 1),
    0,
  );
  return frames || fileCount;
}

// Reads only the exam's file count and modality from Posda's answer.
async function askExamSize(examId) {
  const details = await askPosda(`/papi/v1/iecs/${examId}/info`);
  const images = await countImages(examId, details?.file_count ?? 0);
  const bytes = sizeToOrderBy({
    id: examId,
    info: { count: images, modality: details?.modality ?? null },
  });
  return bytes ? { examId, images, bytes } : null;
}

// Something wrong with the connection itself (signed out, Posda out of
// reach), which every further request would meet too.
const isConnectionProblem = (error) => Boolean(error?.problem);

/** One exam's size, or null when Posda can't tell it. */
async function examSizeOrNull(examId) {
  try {
    return await askExamSize(examId);
  } catch (error) {
    if (isConnectionProblem(error)) throw error;
    console.warn(
      `[largestExams] exam ${examId} couldn't be measured:`,
      describeError(error),
    );
    return null;
  }
}

/** The biggest of a sample of a review's exams, or null if it has none. */
async function biggestExamAsked(review) {
  const listed = await askPosda(`/papi/v1/visualreviews/${review}/iecs`);
  const examIds = (Array.isArray(listed) ? listed : [])
    .map(numberId)
    .filter(Boolean);
  const asked = spreadOver(examIds, EXAMS_ASKED_PER_REVIEW);
  const sizes = (await Promise.all(asked.map(examSizeOrNull))).filter(Boolean);
  return sizes.reduce(
    (biggest, exam) => (exam.bytes > (biggest?.bytes ?? 0) ? exam : biggest),
    null,
  );
}

function markSearched(review, biggest) {
  if (biggest) offerExam(review, biggest);
  const kept = knownEntries().get(review) ?? {
    examId: null,
    images: 0,
    bytes: 0,
  };
  knownEntries().set(review, { ...kept, searched: true });
  saveSoon();
}

function setSearch(changes) {
  search = { ...search, ...changes };
  publish();
}

/**
 * Searches one review, for the search numbered `run`. Returns false when
 * Posda couldn't be reached at all, so there is no use asking on. A review
 * that fails stays unsearched, so the next search asks about it again.
 */
async function searchReview(review, run) {
  try {
    const biggest = await biggestExamAsked(review);
    if (run === searchRun) markSearched(review, biggest);
  } catch (error) {
    console.warn(
      `[largestExams] review ${review} couldn't be searched:`,
      describeError(error),
    );
    if (isConnectionProblem(error)) return false;
  }
  return true;
}

async function searchReviews(reviews, run) {
  for (const review of reviews) {
    await whenExamIdle(MAX_EXAM_WAIT_MS);
    if (run !== searchRun) return;
    const reachable = await searchReview(review, run);
    if (!reachable || run !== searchRun) return;
    setSearch({ looked: search.looked + 1 });
  }
}

const isSearched = (review) =>
  knownEntries().get(String(review))?.searched === true;

/**
 * Look through `reviews` for their biggest exams, skipping the ones a search
 * has already been through. One review at a time, behind everything else the
 * Explorer asks for. It carries on while the curator works elsewhere, until
 * it is through or stopped.
 *
 * @param {string[]} reviews DICOM review numbers
 */
export function startLargestSearch(reviews) {
  if (search.running) return;
  const waiting = reviews.filter((review) => !isSearched(review));
  if (waiting.length === 0) return;
  searchRun += 1;
  const run = searchRun;
  setSearch({ running: true, looked: 0, total: waiting.length });
  searchReviews(waiting, run).finally(() => {
    if (run === searchRun) setSearch({ running: false });
  });
}

/** Stop the search. What it found so far is kept. */
export function stopLargestSearch() {
  if (!search.running) return;
  searchRun += 1;
  setSearch({ running: false });
}

/**
 * The reviews whose biggest exam is known, biggest first, and the search
 * for more: `{ reviews, search, unsearched, start, stop }`.
 *   - `reviews`: `[{ id, examId, images, bytes, exact }]`, `exact` false
 *     while the size is an estimate;
 *   - `search`: `{ running, looked, total }` for the search under way;
 *   - `unsearched`: how many of `openReviews` no search has been through.
 *
 * @param {string[] | null} openReviews the reviews in progress on Posda
 */
export function useLargestReviews(openReviews) {
  const state = useSyncExternalStore(subscribe, getSnapshot);
  // Sizes found since the list last opened: thumbnails drawn, exams opened.
  useEffect(() => {
    takeInRememberedExams();
    publish();
  }, []);
  const unsearched = useMemo(
    () => (openReviews ?? []).filter((review) => !isSearched(review)).length,
    // Counted again as the search goes through them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openReviews, state],
  );
  return {
    ...state,
    unsearched,
    start: () => startLargestSearch(openReviews ?? []),
    stop: stopLargestSearch,
  };
}

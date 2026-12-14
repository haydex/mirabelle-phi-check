/**
 * What the Explorer knows about reviews, beyond the numbers in an address:
 * which are open on Posda, how many exams each holds, and what a number
 * typed into the search box names.
 *
 * Posda has no list of every review (its API refuses to list them), so the
 * Explorer's list is put together from what can be asked: the reviews Posda
 * is still tracking as unfinished, the ones this browser opened, and any
 * number the curator types.
 *
 * Everything here is asked once per session and kept in memory, except
 * which activity a review belongs to, which this browser remembers. A
 * request that fails is forgotten, so it's asked again the next time it's
 * needed. None of it is essential: a card without its counts still opens.
 */
import { examIdOf } from "@/components/IecExplorerContext";
import { modalityOfFileType } from "@/components/ModalityChip";
import { describeError } from "@/lib/describeError";
import { requestJSON } from "@/lib/http";
import { getRowInfo } from "@/lib/iecExplorerData";
import {
  getFilesForNiftiVR,
  getFilteredIECsForDicomVR,
  getFilteredIECsForMaskReviewVR,
  getFilteredIECsForMaskVR,
  getValuesForDicomVR,
  getValuesForMaskVR,
} from "@/utilities";

import { numberId, walkOf } from "./explorerPlaces";
import { inTurn } from "./requestTurns";

// A page's own facts go ahead of the cards' (requestTurns.js).
const turnOf = (urgent) => (urgent ? "urgent" : "normal");

/** Keeps each key's promise, and drops it again if it fails. */
function rememberedRequest(cache, key, request) {
  if (!cache.has(key)) {
    const promise = request();
    promise.catch(() => cache.delete(key));
    cache.set(key, promise);
  }
  return cache.get(key);
}

// ————— Reviews open on Posda —————

let openReviews = null;

function reviewIdOf(row) {
  return numberId(row?.visual_review_instance_id ?? row);
}

/**
 * The DICOM reviews Posda still tracks as unfinished, newest first. The same
 * list its own status job walks; reading it changes nothing.
 *
 * @returns {Promise<string[]>} VR numbers
 */
export function getOpenReviewIds() {
  if (!openReviews) {
    openReviews = requestJSON(
      "/papi/v1/vrstatus/find_vr_ready_to_begin_status_updates",
    ).then((rows) => {
      const ids = (Array.isArray(rows) ? rows : [])
        .map(reviewIdOf)
        .filter(Boolean);
      return [...new Set(ids)].sort((a, b) => Number(b) - Number(a));
    });
    openReviews.catch(() => {
      openReviews = null;
    });
  }
  return openReviews;
}

// ————— A review's exams —————

const examLists = new Map(); // `${format}:${workflow}:${vr}` -> Promise<string[]>
const loadedExamLists = new Map(); // the same key -> the list last loaded

function listKey({ format, workflow, id }) {
  return `${format}:${workflow}:${id}`;
}

// The request each kind of list is asked with: the same ones the viewer's
// own routes make, with no filter set.
const EXAM_LIST_REQUESTS = {
  "dicom-review": (vr) => getFilteredIECsForDicomVR(vr),
  mask: (vr) => getFilteredIECsForMaskVR(vr),
  "mask-review": (vr) => getFilteredIECsForMaskReviewVR(vr),
  nifti: (vr) => getFilesForNiftiVR(vr),
};

async function fetchExamIds(place, urgent) {
  const listExams =
    EXAM_LIST_REQUESTS[walkOf(place.format, place.workflow)?.kind];
  if (!listExams) throw new Error(`Unknown review: ${listKey(place)}`);
  const items = await inTurn(() => listExams(place.id), turnOf(urgent));
  // The NIfTI list comes back empty-handed (null) when its query fails.
  if (!Array.isArray(items)) throw new Error("The list didn't load.");
  return items.map(examIdOf).filter(Boolean);
}

/**
 * A review's exams, in the order its viewer walks them. `fresh` asks again:
 * the list changes as exams are rated, flagged and masked. `urgent` is for
 * the page the curator is on, ahead of the cards'.
 *
 * @param {{ format: string, workflow: string, id: string }} place
 * @returns {Promise<string[]>}
 */
export function getExamIds(place, { fresh = false, urgent = fresh } = {}) {
  const key = listKey(place);
  if (fresh) examLists.delete(key);
  return rememberedRequest(examLists, key, async () => {
    const ids = await fetchExamIds(place, urgent);
    loadedExamLists.set(key, ids);
    return ids;
  });
}

/**
 * The list as it last loaded this session, or null: something to show at
 * once while a fresh one is on its way.
 *
 * @returns {string[] | null}
 */
export function peekExamIds(place) {
  return loadedExamLists.get(listKey(place)) ?? null;
}

// ————— Counts —————

const counts = new Map(); // `${format}:${vr}` -> Promise<object>
const maskingCounts = new Map(); // vr -> Promise<object>

function total(rows) {
  return (rows ?? []).reduce((sum, row) => sum + (row?.count ?? 0), 0);
}

// Posda names kinds of file in full ("CT Image Storage"); the Explorer shows
// each as its modality, most common first, with how many exams it has.
function modalityCounts(rows) {
  const counted = new Map();
  (rows ?? []).forEach((row) => {
    if (!row?.dicom_file_type) return;
    const modality = modalityOfFileType(row.dicom_file_type);
    counted.set(modality, (counted.get(modality) ?? 0) + (row.count ?? 0));
  });
  return [...counted]
    .map(([modality, count]) => ({ modality, count }))
    .sort((a, b) => b.count - a.count);
}

async function fetchDicomCounts(vr, urgent) {
  const values = await inTurn(() => getValuesForDicomVR(vr), turnOf(urgent));
  const statuses = values?.review_statuses ?? [];
  return {
    exams: total(statuses),
    reviewed: total(statuses.filter((row) => row?.review_status)),
    modalities: modalityCounts(values?.dicom_file_types),
  };
}

// Posda lists only the files nobody has rated yet.
async function fetchNiftiCounts(vr, urgent) {
  const files = await getExamIds(
    { format: "nifti", workflow: "review", id: vr },
    { urgent },
  );
  return { exams: files.length, reviewed: null, modalities: [] };
}

/**
 * How many exams a review holds and how many are rated: `{ exams, reviewed,
 * modalities }`, the last as `[{ modality, count }]`, most common first. A
 * NIfTI review counts only the files still waiting.
 */
export function getReviewCounts(format, vr, { urgent = false } = {}) {
  return rememberedRequest(counts, `${format}:${vr}`, () =>
    format === "nifti"
      ? fetchNiftiCounts(vr, urgent)
      : fetchDicomCounts(vr, urgent),
  );
}

/** Forget a review's counts, so they're asked again (after exams were rated). */
export function forgetReviewCounts(format, vr) {
  counts.delete(`${format}:${vr}`);
  maskingCounts.delete(String(vr));
}

const AWAITING_CHECK = "process-complete";

// Only a review's own page shows these, so they're always urgent.
async function fetchMaskingCounts(vr) {
  const values = await inTurn(() => getValuesForMaskVR(vr), "urgent");
  const statuses = values?.masking_statuses ?? [];
  return {
    flagged: total(statuses),
    toCheck: total(
      statuses.filter((row) => row?.masking_status === AWAITING_CHECK),
    ),
  };
}

/**
 * How many of a DICOM review's exams are flagged for masking, and how many
 * of those are masked and waiting for a check: `{ flagged, toCheck }`.
 */
export function getMaskingCounts(vr) {
  return rememberedRequest(maskingCounts, String(vr), () =>
    fetchMaskingCounts(vr),
  );
}

// ————— Activity names —————
//
// A review is scheduled from a Posda activity, whose name says which
// collection it belongs to: the curators' own label for the work. Posda has
// one list of the open activities' names, but says which activity a review
// belongs to only one review at a time. That never changes, so it's
// remembered in this browser (two numbers a review, nothing else), and only
// reviews not met before are asked about.

const ACTIVITY_REASON = /^Activity Id:\s*(\d+)$/i;
const ACTIVITY_IDS_KEY = "mirabelle.explorer.reviewActivities";
const SAVE_DELAY_MS = 1000;
// What's remembered for a review that names no activity.
const NO_ACTIVITY = 0;

let activityIds = null; // Map<vr, activity id>, read once from the browser
let saveTimer = null;

function rememberedActivityIds() {
  if (activityIds) return activityIds;
  activityIds = new Map();
  try {
    const stored = JSON.parse(localStorage.getItem(ACTIVITY_IDS_KEY) ?? "{}");
    Object.entries(stored ?? {}).forEach(([vr, activityId]) => {
      if (Number.isInteger(activityId)) activityIds.set(vr, activityId);
    });
  } catch (error) {
    console.warn(
      "[reviewDirectory] couldn't read the remembered activities:",
      describeError(error),
    );
  }
  return activityIds;
}

function saveActivityIds() {
  saveTimer = null;
  try {
    localStorage.setItem(
      ACTIVITY_IDS_KEY,
      JSON.stringify(Object.fromEntries(rememberedActivityIds())),
    );
  } catch (error) {
    // Private mode or a full quota: they're asked for again next time.
    console.warn(
      "[reviewDirectory] couldn't remember the activities:",
      describeError(error),
    );
  }
}

function rememberActivityId(vr, activityId) {
  rememberedActivityIds().set(String(vr), activityId);
  if (saveTimer === null)
    saveTimer = setTimeout(saveActivityIds, SAVE_DELAY_MS);
}

let activityNames = null; // Promise<Map<activity id, name>>
let loadedActivityNames = null; // that Map, once it has loaded

function getActivityNames() {
  if (!activityNames) {
    activityNames = requestJSON("/papi/v1/activities/").then((rows) => {
      loadedActivityNames = new Map(
        (Array.isArray(rows) ? rows : []).map((row) => [
          Number(row.activity_id),
          row.brief_description ?? null,
        ]),
      );
      return loadedActivityNames;
    });
    activityNames.catch(() => {
      activityNames = null;
    });
  }
  return activityNames;
}

// ————— Who scheduled a review, and when —————
//
// The same answer that names a review's activity says who scheduled it and
// when; both are kept, in the browser too, so a review is asked about once.
// A username and a time, never anything read from an exam.

const REVIEW_CREATED_KEY = "mirabelle.explorer.reviewCreated";

let reviewCreated = null; // Map<vr, { who, when }>, read once from the browser
let createdSaveTimer = null;

const isTextOrNull = (value) => value === null || typeof value === "string";

function rememberedReviewCreated() {
  if (reviewCreated) return reviewCreated;
  reviewCreated = new Map();
  try {
    const stored = JSON.parse(localStorage.getItem(REVIEW_CREATED_KEY) ?? "{}");
    Object.entries(stored ?? {}).forEach(([vr, pair]) => {
      const [who, when] = Array.isArray(pair) ? pair : [];
      if (isTextOrNull(who) && isTextOrNull(when)) {
        reviewCreated.set(vr, { who, when });
      }
    });
  } catch (error) {
    console.warn(
      "[reviewDirectory] couldn't read who scheduled the reviews:",
      describeError(error),
    );
  }
  return reviewCreated;
}

function saveReviewCreated() {
  createdSaveTimer = null;
  const pairs = [...rememberedReviewCreated()].map(([vr, { who, when }]) => [
    vr,
    [who, when],
  ]);
  try {
    localStorage.setItem(
      REVIEW_CREATED_KEY,
      JSON.stringify(Object.fromEntries(pairs)),
    );
  } catch (error) {
    // Private mode or a full quota: they're asked for again next time.
    console.warn(
      "[reviewDirectory] couldn't remember who scheduled the reviews:",
      describeError(error),
    );
  }
}

function rememberReviewCreated(vr, row) {
  rememberedReviewCreated().set(String(vr), {
    who: row?.visual_review_scheduler ?? null,
    when: row?.when_visual_review_scheduled ?? null,
  });
  if (createdSaveTimer === null) {
    createdSaveTimer = setTimeout(saveReviewCreated, SAVE_DELAY_MS);
  }
}

const reviewRowRequests = new Map(); // vr -> Promise<void>

/** Asks Posda about a review once, keeping its activity and who/when. */
function askAboutReview(vr, turn) {
  return rememberedRequest(reviewRowRequests, String(vr), async () => {
    const rows = await inTurn(
      () => requestJSON(`/papi/v1/visualreviews/${vr}`),
      turn,
    );
    const row = Array.isArray(rows) ? rows[0] : null;
    const named = ACTIVITY_REASON.exec(row?.visual_review_reason ?? "")?.[1];
    rememberActivityId(vr, named ? Number(named) : NO_ACTIVITY);
    rememberReviewCreated(vr, row);
  });
}

function isFullyKnown(vr) {
  const key = String(vr);
  return rememberedActivityIds().has(key) && rememberedReviewCreated().has(key);
}

async function getActivityId(vr, turn = "normal") {
  const known = rememberedActivityIds().get(String(vr));
  if (known !== undefined) return known;
  await askAboutReview(vr, turn);
  return rememberedActivityIds().get(String(vr)) ?? NO_ACTIVITY;
}

/**
 * Who scheduled a DICOM review and when, as Posda wrote them:
 * `{ who, when }`, either null when Posda has none.
 *
 * @returns {Promise<{ who: string | null, when: string | null }>}
 */
export async function getReviewCreated(vr, { urgent = false } = {}) {
  const known = rememberedReviewCreated().get(String(vr));
  if (known) return known;
  await askAboutReview(vr, turnOf(urgent));
  return rememberedReviewCreated().get(String(vr)) ?? { who: null, when: null };
}

/** Who scheduled a review and when, if known without asking, else null. */
export function peekReviewCreated(vr) {
  return rememberedReviewCreated().get(String(vr)) ?? null;
}

/**
 * The name of the Posda activity a DICOM review was scheduled from, or null
 * when it has none that can be read (an older review, a closed activity).
 *
 * @returns {Promise<string | null>}
 */
export async function getReviewActivity(vr, { urgent = false } = {}) {
  const [activityId, names] = await Promise.all([
    getActivityId(vr, turnOf(urgent)),
    getActivityNames(),
  ]);
  return names.get(activityId) ?? null;
}

/** A review's activity name if it's known without asking, else null. */
export function peekReviewActivity(vr) {
  const activityId = rememberedActivityIds().get(String(vr));
  if (activityId === undefined) return null;
  return loadedActivityNames?.get(activityId) ?? null;
}

/** How many of these reviews' activities are known without asking. */
export function countKnownActivities(vrs) {
  const known = rememberedActivityIds();
  return vrs.filter((vr) => known.has(String(vr))).length;
}

// Reviews are asked about a couple at a time, so the cards on screen keep
// most of the browser's connections: Posda can list over a thousand.
const ACTIVITY_REQUESTS_AT_ONCE = 2;
// How often a search is told that more names have arrived.
const PROGRESS_EVERY_MS = 400;

/**
 * Learn which activity each of these reviews belongs to, so a search by
 * name finds them all. `onProgress` is called now and then as they arrive,
 * and once more at the end. Returns a function that stops asking.
 *
 * @param {string[]} vrs
 * @param {() => void} onProgress
 * @returns {() => void}
 */
export function loadReviewActivities(vrs, onProgress) {
  const waiting = vrs.filter((vr) => !isFullyKnown(vr));
  let stopped = false;
  let asking = 0;
  let progressTimer = null;

  const reportProgress = () => {
    if (stopped || progressTimer !== null) return;
    progressTimer = setTimeout(() => {
      progressTimer = null;
      if (!stopped) onProgress();
    }, PROGRESS_EVERY_MS);
  };
  const askNext = () => {
    if (stopped) return;
    if (waiting.length === 0) {
      if (asking === 0) reportProgress();
      return;
    }
    asking += 1;
    askAboutReview(waiting.shift(), "background")
      .then(reportProgress, () => {
        // One review not answering doesn't stop the others.
      })
      .finally(() => {
        asking -= 1;
        askNext();
      });
  };

  getActivityNames().then(reportProgress, () => {
    // Without the names there's nothing to find reviews by; ids still load.
  });
  for (let request = 0; request < ACTIVITY_REQUESTS_AT_ONCE; request += 1) {
    askNext();
  }
  return () => {
    stopped = true;
    clearTimeout(progressTimer);
  };
}

// ————— What a number names —————

async function dicomReviewNamed(id) {
  const rows = await requestJSON(`/papi/v1/visualreviews/${id}`);
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return { scope: "vr", format: "dicom", workflow: "review", id };
}

async function niftiReviewNamed(id) {
  const files = await getExamIds(
    { format: "nifti", workflow: "review", id },
    { urgent: true },
  );
  if (files.length === 0) return null;
  return { scope: "vr", format: "nifti", workflow: "review", id };
}

async function iecNamed(id) {
  const info = await getRowInfo("dicom-review", id, { urgent: true });
  return {
    scope: "exam",
    format: "dicom",
    workflow: "review",
    id,
    reviewId: numberId(info?.reviewId),
  };
}

async function niftiFileNamed(id) {
  await getRowInfo("nifti", id, { urgent: true });
  return { scope: "exam", format: "nifti", workflow: "review", id };
}

/**
 * Everything a number names on Posda: a DICOM review, a NIfTI review with
 * files waiting, an IEC (with the review it belongs to, as `reviewId`), a
 * NIfTI file. A number can name several, since each kind is numbered apart.
 * What it doesn't name simply isn't in the answer.
 *
 * @param {string} id
 * @returns {Promise<object[]>} places of explorerPlaces.js
 */
export async function lookUpNumber(id) {
  const answers = await Promise.allSettled([
    dicomReviewNamed(id),
    niftiReviewNamed(id),
    iecNamed(id),
    niftiFileNamed(id),
  ]);
  return answers
    .filter((answer) => answer.status === "fulfilled" && answer.value)
    .map((answer) => answer.value);
}

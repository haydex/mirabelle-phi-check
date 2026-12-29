/**
 * Data layer for the IEC Explorer (see components/IecExplorer.jsx).
 *
 * Every VR list endpoint returns bare ids, so each tile enriches itself here:
 * per-exam details (modality, series, status) and a small rendered thumbnail,
 * which lib/thumbnailText then checks for text that could be PHI. All are
 * cached at module level so the explorer stays warm across navigation.
 * Details are also remembered in this browser, so after a reload every tile
 * shows them at once while they refresh; thumbnails aren't, since they're
 * renders of the images.
 *
 * Nothing here may slow the exam on screen: details go one at a time while
 * it loads (setExplorerExamLoading), DICOM thumbnail downloads queue behind
 * its frames in lib/examDownloads, and NIfTI ones wait until it has loaded.
 */
import { EVENTS, eventTarget } from "@/engine";
import {
  cornerstone,
  cornerstoneIfStarted,
  dicomImageLoader,
  needCornerstone,
} from "@/engine/cornerstoneLink";
import { UnreadableDicomError } from "@/engine/dicom/dicomFile";
import { metadataOf } from "@/engine/dicom/dicomMetadata";
import { parseImageId } from "@/engine/dicom/imageId";
import { readNativeImage } from "@/engine/dicom/imageLoader";
import { paintImageToCanvas } from "@/engine/image/paintImage";
import { getImage as getNativeImage } from "@/engine/nativeStore";
import { usesNativeEngine } from "@/features/settings/settingsStore";
import { messages } from "@/lib/messages";

import { getDicomDetails, getNiftiDetails } from "@/visualreview";
import { getMaskingDetails } from "@/masking";
import { describeError } from "@/lib/describeError";
import { isExamFile } from "@/lib/examDownloads";
import {
  drawNiftiMiddleSlice,
  NiftiThumbnailError,
} from "@/lib/niftiThumbnail";
import { renderImageToCanvas } from "@/lib/renderImageToCanvas";
import { checkThumbnailForText } from "@/lib/thumbnailText";
import {
  checkTileDetails,
  checkTileDicomHeader,
  checkTileNiftiHeader,
} from "@/lib/tilePhi";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { wadouri } = dicomImageLoader;

// ————— Details —————

const DETAILS_CONCURRENCY = 4;
// While the exam on screen downloads, details go one at a time, so the
// background fill barely competes with it for connections.
const DETAILS_CONCURRENCY_WHILE_LOADING = 1;

let examLoading = false;
let examLoadingSince = 0;
let examIdleWaiters = [];
const detailsQueue = []; // jobs not yet started
let detailsActive = 0;
let hurryCount = 0;

/** The explorer reports whether the exam on screen is still downloading. */
export function setExplorerExamLoading(loading) {
  if (loading && !examLoading) examLoadingSince = Date.now();
  examLoading = Boolean(loading);
  if (!examLoading) {
    examIdleWaiters.forEach((resolve) => resolve());
    examIdleWaiters = [];
  }
  startDetailsJobs();
}

/**
 * Resolves once the exam on screen has finished downloading, or once it has
 * been loading for `maxWaitMs` in any case, so a load that never reports back
 * can't hold everything behind it.
 */
export function whenExamIdle(maxWaitMs) {
  const remainingMs = examLoadingSince + maxWaitMs - Date.now();
  if (!examLoading || remainingMs <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    examIdleWaiters.push(resolve);
    setTimeout(resolve, remainingMs);
  });
}

// The most recently hurried job first (the tiles on screen now), then the
// background fill in list order.
function nextDetailsJob() {
  let best = -1;
  detailsQueue.forEach((job, index) => {
    if (job.hurried > (detailsQueue[best]?.hurried ?? 0)) best = index;
  });
  if (best < 0 && detailsQueue.length > 0) best = 0;
  return best < 0 ? null : detailsQueue.splice(best, 1)[0];
}

function startDetailsJobs() {
  const limit = examLoading
    ? DETAILS_CONCURRENCY_WHILE_LOADING
    : DETAILS_CONCURRENCY;
  while (detailsActive < limit) {
    const job = nextDetailsJob();
    if (!job) return;
    detailsActive += 1;
    job.started = true;
    Promise.resolve()
      .then(job.task)
      .then(job.resolve, job.reject)
      .finally(() => {
        detailsActive -= 1;
        startDetailsJobs();
      });
  }
}

function queueDetails(task) {
  const job = { task, hurried: 0, started: false };
  job.promise = new Promise((resolve, reject) => {
    job.resolve = resolve;
    job.reject = reject;
  });
  detailsQueue.push(job);
  startDetailsJobs();
  return {
    promise: job.promise,
    hurry() {
      if (job.started) return;
      hurryCount += 1;
      job.hurried = hurryCount;
      startDetailsJobs();
    },
  };
}

// The masking statuses, in the order an exam goes through them: created
// (flagged for masking), ready-to-process (a box submitted), in-process,
// process-complete (masked, awaiting review), then accepted or rejected.
// Curators can also mark an exam skipped or nonmaskable.
const MASK_PENDING = new Set(["created"]);
const MASK_REVIEW_DONE = new Set(["accepted", "rejected", "nonmaskable"]);

/**
 * Bucket a backend status for the explorer: "pending" (not acted on yet on
 * this route), "done", "skipped", or null when the route has no status (the
 * NIfTI list's details carry none), so the dots and counts are left out
 * rather than showing everything as pending.
 */
export function statusKind(kind, status) {
  if (status === undefined) return null;
  const s = String(status ?? "").toLowerCase();
  if (s.includes("skip")) return "skipped";
  if (kind === "mask-review") {
    return MASK_REVIEW_DONE.has(s) ? "done" : "pending";
  }
  if (kind === "mask") {
    return s === "" || MASK_PENDING.has(s) ? "pending" : "done";
  }
  return s === "" || s === "unreviewed" || s === "readytoreview"
    ? "pending"
    : "done";
}

function seriesLine(details) {
  return [details.modality, details.series_description]
    .filter(Boolean)
    .join(" · ");
}

// Each returns { secondary, count, status, volumetric }: the line under the
// thumbnail, the number of images, the raw backend status (undefined when the
// route has none) and whether the exam opens as a volume or a stack. A DICOM
// row also has the series' body part, which can say it's a head (lib/tilePhi),
// the number of the review it belongs to (features/explorer), and its
// modality and series description apart, for the coloured modality chip;
// a NIfTI row says where its file is, for its thumbnail. Each also checks
// the details with the Details panel's PHI rules (lib/tilePhi), which see
// values the row itself doesn't keep.
const ROW_INFO_FETCHERS = {
  "dicom-review": async (id, kind) => {
    const details = await getDicomDetails(id);
    checkTileDetails(kind, id, details);
    return {
      secondary: seriesLine(details),
      count: details.file_count,
      status: details.review_status ?? null,
      volumetric: Boolean(details.volumetric),
      bodyPart: details.body_part_examined ?? null,
      reviewId: details.visual_review_instance_id ?? null,
      modality: details.modality ?? null,
      description: details.series_description ?? null,
      // Who last rated the exam and when: a Posda username and a time.
      reviewedBy: details.update_user ?? null,
      reviewedAt: details.update_date ?? null,
    };
  },
  mask: async (id, kind) => {
    const [details, maskingDetails] = await Promise.all([
      getDicomDetails(id),
      getMaskingDetails(id),
    ]);
    checkTileDetails(kind, id, details);
    return {
      secondary: seriesLine(details),
      count: details.file_count,
      status: maskingDetails?.masking_status ?? null,
      volumetric: Boolean(details.volumetric),
      bodyPart: details.body_part_examined ?? null,
      reviewId: details.visual_review_instance_id ?? null,
      modality: details.modality ?? null,
      description: details.series_description ?? null,
      // Who last rated the exam and when: a Posda username and a time.
      reviewedBy: details.update_user ?? null,
      reviewedAt: details.update_date ?? null,
    };
  },
  nifti: async (id, kind) => {
    const details = await getNiftiDetails(id);
    checkTileDetails(kind, id, details);
    return {
      secondary: details.import_name,
      count: null,
      status: undefined,
      volumetric: true,
      downloadPath: details.download_path,
      isZipped: Boolean(details.is_zipped),
    };
  },
};
ROW_INFO_FETCHERS["mask-review"] = ROW_INFO_FETCHERS.mask;

// ————— Remembered details —————
//
// Kept in localStorage between sessions, read once and written a second
// after the last change. Past MAX_REMEMBERED the oldest are dropped, keeping
// the entry well under the browser's quota (a row is about 100 bytes).
const STORAGE_KEY = "mirabelle.iecExplorer.v1";
const MAX_REMEMBERED = 5000;
const SAVE_DELAY_MS = 1000;

let remembered = null; // { rows: Map<`${kind}:${id}`, info>, sizes: Map<id, bytes> }
let saveTimer = null;

function rememberedData() {
  if (remembered) return remembered;
  remembered = { rows: new Map(), sizes: new Map() };
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    stored?.rows?.forEach(([key, info]) => remembered.rows.set(key, info));
    stored?.sizes?.forEach(([id, bytes]) => remembered.sizes.set(id, bytes));
  } catch (error) {
    console.warn(
      "[iecExplorerData] couldn't read the remembered rows:",
      describeError(error),
    );
  }
  return remembered;
}

function saveRemembered() {
  saveTimer = null;
  const { rows, sizes } = rememberedData();
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ rows: [...rows], sizes: [...sizes] }),
    );
  } catch (error) {
    console.warn(
      "[iecExplorerData] couldn't remember the rows:",
      describeError(error),
    );
  }
}

// A Map keeps insertion order, so re-inserting puts `key` last and the
// oldest entry is always first.
function remember(map, key, value) {
  map.delete(key);
  map.set(key, value);
  if (map.size > MAX_REMEMBERED) map.delete(map.keys().next().value);
  if (saveTimer === null) {
    saveTimer = setTimeout(saveRemembered, SAVE_DELAY_MS);
  }
}

const rowInfoRequests = new Map(); // `${kind}:${id}` -> { promise, hurry }

/** The newest details known for a row (this session or remembered), or null. */
export function peekRowInfo(kind, id) {
  return rememberedData().rows.get(`${kind}:${id}`) ?? null;
}

/**
 * Every exam of `kind` whose details this browser remembers, oldest first:
 * `[[id, info]]`.
 */
export function rememberedRows(kind) {
  const prefix = `${kind}:`;
  return [...rememberedData().rows]
    .filter(([key]) => key.startsWith(prefix))
    .map(([key, info]) => [key.slice(prefix.length), info]);
}

/**
 * Cached, queued row details. `urgent` moves a queued request ahead of the
 * background fill (a tile on screen). `fresh` bypasses the cache: the row the
 * curator just left, whose status may have changed. A failed fetch is
 * forgotten, so the tile retries when it next shows.
 */
export function getRowInfo(kind, id, { fresh = false, urgent = false } = {}) {
  const fetcher = ROW_INFO_FETCHERS[kind];
  if (!fetcher) {
    return Promise.reject(new Error(`Unknown IEC Explorer kind: ${kind}`));
  }
  const key = `${kind}:${id}`;
  if (fresh) rowInfoRequests.delete(key);
  let request = rowInfoRequests.get(key);
  if (!request) {
    request = queueDetails(() => fetcher(id, kind));
    request.promise.then(
      (info) => remember(rememberedData().rows, key, info),
      (error) => {
        console.warn(
          `[iecExplorerData] details failed for ${id}:`,
          describeError(error),
        );
        rowInfoRequests.delete(key);
      },
    );
    rowInfoRequests.set(key, request);
  }
  if (urgent) request.hurry();
  return request.promise;
}

// ————— Frame lists —————

// The mask review shows the masked files, so its tiles do too.
function frameListUrl(kind, id) {
  return kind === "mask-review"
    ? `/papi/v1/masking/${id}/reviewfiles`
    : `/papi/v1/iecs/${id}/frames`;
}

const frameLists = new Map(); // `${kind}:${id}` -> Promise<{ files, totalFrames }>

/** An exam's files and frame count, fetched once per session. */
export function getFrameList(kind, id) {
  const key = `${kind}:${id}`;
  if (!frameLists.has(key)) {
    const promise = (async () => {
      const response = await fetch(frameListUrl(kind, id));
      // No masked files yet is a normal state on the mask review.
      if (response.status === 404 && kind === "mask-review") {
        return { files: [], totalFrames: 0 };
      }
      if (!response.ok) {
        throw new Error(`frame list failed for ${id}: HTTP ${response.status}`);
      }
      const files = (await response.json()).frames ?? [];
      const totalFrames = files.reduce(
        (total, file) => total + (file.num_of_frames || 1),
        0,
      );
      return { files, totalFrames };
    })();
    promise.catch(() => frameLists.delete(key));
    frameLists.set(key, promise);
  }
  return frameLists.get(key);
}

/** A file's frame imageIds, as utilities.getIECInfo builds them. */
export function fileImageIds(file) {
  if (!(file.num_of_frames > 1)) return [`wadouri:/files/${file.path}`];
  // The DICOM loader numbers frames from 1.
  return Array.from(
    { length: file.num_of_frames },
    (_, index) => `wadouri:/files/${file.path}?frame=${index + 1}`,
  );
}

// The middle frame is the most telling slice of a volume: the first and last
// are often air or the edge of the scout. It is also among the first an exam's
// own load fetches (volumeLoader's placingSlices, stackLoader's fetchOrder).
function middleFrameImageId(files) {
  const file = files[Math.floor(files.length / 2)];
  const frames = fileImageIds(file);
  return frames[Math.floor(frames.length / 2)];
}

// ————— Size estimates —————
//
// An exam's decoded size before it's loaded: its frame count times one
// frame's rows × columns × bytes per pixel, read from the middle frame's
// metadata once its thumbnail has downloaded it. Remembered with the details,
// and published as a version counter so the explorer re-renders as they land.
let sizeEstimatesVersion = 0;
const sizeEstimateListeners = new Set();

export function subscribeSizeEstimates(listener) {
  sizeEstimateListeners.add(listener);
  return () => sizeEstimateListeners.delete(listener);
}

export function getSizeEstimatesVersion() {
  return sizeEstimatesVersion;
}

/** Estimated decoded bytes for an exam, or null while unknown. */
export function getCachedSizeEstimate(id) {
  return rememberedData().sizes.get(String(id)) ?? null;
}

// `pixelModule` is the middle frame's "imagePixelModule", from whichever
// engine read it.
function recordSizeEstimate(id, totalFrames, pixelModule) {
  const { sizes } = rememberedData();
  if (sizes.has(String(id))) return;
  const { rows, columns, bitsAllocated, samplesPerPixel } = pixelModule ?? {};
  if (!rows || !columns || !totalFrames) return;
  const bytesPerPixel = ((bitsAllocated ?? 16) / 8) * (samplesPerPixel ?? 1);
  remember(
    sizes,
    String(id),
    Math.round(totalFrames * rows * columns * bytesPerPixel),
  );
  sizeEstimatesVersion += 1;
  sizeEstimateListeners.forEach((listener) => listener());
}

// ————— Thumbnails —————

// About twice the medium tiles' size, for high-density screens.
const THUMBNAIL_SIZE = 256;
const THUMBNAIL_CONCURRENCY = 3;
// A thumbnail that failed isn't tried again for this long: tiles remount as
// the grid scrolls, and each would otherwise download the broken file again.
const THUMBNAIL_RETRY_MS = 60_000;
// Data URLs kept for this session, about 15 KB each.
const MAX_THUMBNAILS = 2000;
// How long a NIfTI thumbnail waits for the file on screen to finish
// downloading before it starts anyway.
const MAX_NIFTI_WAIT_MS = 20_000;

const thumbnails = new Map(); // `${kind}:${id}` -> data URL, oldest first
// `${kind}:${id}` -> { at, reason }: when it failed, and why in words safe
// to show.
const failedThumbnails = new Map();
// Waiting and running renders: `${kind}:${id}` -> { listeners, started,
// waitsFor }. A waiting one goes when its last tile lets go of it. `waitsFor`
// is the image an opened exam's own load is bringing it, if any.
const thumbnailJobs = new Map();
let thumbnailsActive = 0;

/**
 * A thumbnail drawn earlier this session, so a tile that remounts as the grid
 * scrolls paints it at once instead of flashing its placeholder.
 */
export function getCachedThumbnail(kind, id) {
  return thumbnails.get(`${kind}:${id}`) ?? null;
}

/**
 * Why an exam's thumbnail couldn't be drawn, if it failed recently: words
 * safe to show (a file format or an HTTP status), or a general reason.
 */
export function getThumbnailFailure(kind, id) {
  const failure = failedThumbnails.get(`${kind}:${id}`);
  if (!failure || Date.now() - failure.at >= THUMBNAIL_RETRY_MS) return null;
  return failure.reason;
}

/**
 * Ask for an exam's middle-frame thumbnail. `onReady(dataUrl, failure)` gets
 * the data URL; or null and, if it failed, why (getThumbnailFailure). Returns
 * a function that lets go of the request: a tile scrolled out of view drops
 * its thumbnail from the queue before it downloads, and the newest requests
 * (the tiles in view) go first. `atOnce` is for the exam on screen: it starts
 * beside the ones being drawn, whose downloads it would otherwise wait for.
 * Once drawn, the thumbnail is checked for text (lib/thumbnailText).
 */
export function requestThumbnail(kind, id, onReady, { atOnce = false } = {}) {
  const key = `${kind}:${id}`;
  if (thumbnails.has(key) || getThumbnailFailure(kind, id)) return () => {};
  let job = thumbnailJobs.get(key);
  if (!job) {
    job = { kind, id, listeners: new Set(), started: false, waitsFor: null };
  } else if (!job.started) {
    // Asked again: it's in view now, so it moves to the front.
    thumbnailJobs.delete(key);
  }
  thumbnailJobs.set(key, job);
  job.listeners.add(onReady);
  if (atOnce && isReadyToStart(job)) startThumbnailJob(key, job);
  startThumbnailJobs();
  return () => {
    job.listeners.delete(onReady);
    if (!job.started && job.listeners.size === 0) thumbnailJobs.delete(key);
  };
}

const isReadyToStart = (job) => !job.started && !job.waitsFor;

function newestWaitingThumbnail() {
  let newest = null;
  thumbnailJobs.forEach((job, key) => {
    if (isReadyToStart(job)) newest = [key, job];
  });
  return newest;
}

function startThumbnailJobs() {
  while (thumbnailsActive < THUMBNAIL_CONCURRENCY) {
    const waiting = newestWaitingThumbnail();
    if (!waiting) return;
    startThumbnailJob(...waiting);
  }
}

function startThumbnailJob(key, job) {
  job.started = true;
  thumbnailsActive += 1;
  runThumbnailJob(key, job).finally(() => {
    thumbnailsActive -= 1;
    startThumbnailJobs();
  });
}

// An image of an opened exam, if the viewer in use has it.
const heldExamImage = (imageId) =>
  usesNativeEngine()
    ? getNativeImage(imageId)
    : cornerstoneIfStarted()?.core.cache.getImage(imageId);

// A file of an exam opened this session downloads in that exam's turn: the
// queue holds it while the curator is elsewhere, and a thumbnail that waited
// on it would hold up every one behind it. So the job gives up its place, and
// is drawn as soon as that exam has the image.
function waitForExamImage(key, job, imageId) {
  job.started = false;
  if (job.listeners.size === 0) {
    thumbnailJobs.delete(key);
    return;
  }
  // Unless it came in since the job looked.
  if (!heldExamImage(imageId)) job.waitsFor = imageId;
}

// Each is drawn at once, beside any others: there is nothing to download, and
// the exam on screen should show its picture before its panes are ready.
function drawThumbnailsWaitingFor(imageId) {
  thumbnailJobs.forEach((job, key) => {
    if (job.waitsFor !== imageId) return;
    job.waitsFor = null;
    startThumbnailJob(key, job);
  });
}

eventTarget.addEventListener(EVENTS.IMAGE_CACHE_IMAGE_ADDED, (event) =>
  drawThumbnailsWaitingFor(event.detail.image.imageId),
);

// The tiles get the thumbnail as soon as it's drawn. The text check holds the
// job's place until it's done, so at most THUMBNAIL_CONCURRENCY decoded frames
// wait for it at a time.
async function runThumbnailJob(key, job) {
  let drawn = null;
  let failure = null;
  try {
    drawn = await drawThumbnail(job.kind, job.id);
  } catch (error) {
    console.warn(
      `[iecExplorerData] thumbnail failed for ${job.id}:`,
      describeError(error),
    );
    failure = failureReason(error);
    failedThumbnails.set(key, { at: Date.now(), reason: failure });
  }
  if (drawn?.waitsFor) {
    waitForExamImage(key, job, drawn.waitsFor);
    return;
  }
  if (drawn) keepThumbnail(key, drawn.dataUrl);
  thumbnailJobs.delete(key);
  job.listeners.forEach((listener) =>
    listener(drawn?.dataUrl ?? null, failure),
  );
  if (drawn?.picture) await checkThumbnailForText(key, drawn.picture);
}

// A NIfTI reader's reasons name only the format or the request, and
// Mirabelle's own DICOM reader's are fixed phrases; anything else could carry
// a path or a server's words, so it's put generally.
function failureReason(error) {
  if (error instanceof NiftiThumbnailError) return error.message;
  if (error instanceof UnreadableDicomError) {
    return `The Native renderer can't read it yet: ${error.reason}`;
  }
  return "it couldn't be drawn";
}

function keepThumbnail(key, dataUrl) {
  thumbnails.delete(key);
  thumbnails.set(key, dataUrl);
  if (thumbnails.size > MAX_THUMBNAILS) {
    thumbnails.delete(thumbnails.keys().next().value);
  }
}

function thumbnailCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = THUMBNAIL_SIZE;
  canvas.height = THUMBNAIL_SIZE;
  return canvas;
}

/**
 * Draw an exam's middle frame to a JPEG data URL, which survives the exam
 * cache's evictions and costs a few KB instead of a decoded frame. Resolves
 * to { dataUrl, picture }, the frame's pixels for the text check, having
 * checked the file's header (lib/tilePhi); to { waitsFor }, the image id, when
 * an opened exam is fetching the frame itself; or to null when the exam has no
 * files.
 */
function drawThumbnail(kind, id) {
  return kind === "nifti"
    ? drawNiftiThumbnail(id)
    : drawDicomThumbnail(kind, id);
}

async function drawDicomThumbnail(kind, id) {
  const { files, totalFrames } = await getFrameList(kind, id);
  if (files.length === 0) return null;
  // With the Mirabelle engine, its own reader and painter draw it, and
  // Cornerstone isn't touched.
  if (usesNativeEngine()) {
    return drawOwnDicomThumbnail(kind, id, files, totalFrames);
  }
  // Cornerstone loads and draws the frame, so it has to be there.
  await needCornerstone(messages.engine.neededFor.thumbnails);
  const imageId = middleFrameImageId(files);
  const { url } = wadouri.parseImageId(imageId);
  if (isExamFile(url) && !heldExamImage(imageId)) return { waitsFor: imageId };
  const wasCached = Boolean(cornerstone.cache.getImageLoadObject(imageId));

  const canvas = thumbnailCanvas();
  await renderImageToCanvas(canvas, imageId);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  recordSizeEstimate(
    id,
    totalFrames,
    cornerstone.metaData.get("imagePixelModule", imageId),
  );
  const picture = pictureOfImage(cornerstone.cache.getImage(imageId));
  const dataSet = dataSetOf(imageId, url);
  if (dataSet) checkTileDicomHeader(kind, id, dataSet);
  // Keep only the data URL: a decoded frame of every listed exam would fill
  // the image cache outside the exam cache's budget (makeRoom in
  // utilities.js). Unless an exam has it, or started loading meanwhile. The
  // picture keeps the pixels until the text check is done with them.
  if (!wasCached && !isExamFile(url)) {
    cornerstone.cache.removeImageLoadObject(imageId, { force: true });
  }
  return { dataUrl, picture };
}

// A NIfTI file is the whole exam: its thumbnail reads it up to the middle
// slice, after the file on screen has downloaded.
async function drawNiftiThumbnail(id) {
  const { downloadPath, isZipped } = await getRowInfo("nifti", id, {
    urgent: true,
  });
  if (!downloadPath) {
    throw new NiftiThumbnailError("The file's details give no download path");
  }
  await whenExamIdle(MAX_NIFTI_WAIT_MS);
  const canvas = thumbnailCanvas();
  const { picture, header } = await drawNiftiMiddleSlice(
    canvas,
    `${downloadPath}${isZipped ? ".gz" : ""}`,
  );
  checkTileNiftiHeader(id, header);
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.82), picture };
}

// The file's DICOM header, found as the PHI check finds it (phiScanner's
// dicomDataSetOf), or null.
function dataSetOf(imageId, url) {
  const data = cornerstone.cache.getImage(imageId)?.data;
  if (data?.elements) return data;
  return wadouri.dataSetCacheManager.isLoaded(url)
    ? wadouri.dataSetCacheManager.get(url)
    : null;
}

// The same thumbnail by Mirabelle's own engine (src/engine). The frame is
// read for this look and not kept, unless the exam on screen already has it.
async function drawOwnDicomThumbnail(kind, id, files, totalFrames) {
  const imageId = middleFrameImageId(files);
  const { url } = parseImageId(imageId);
  if (isExamFile(url) && !heldExamImage(imageId)) return { waitsFor: imageId };
  const { image, dataSet } = await readNativeImage(imageId);
  const canvas = thumbnailCanvas();
  paintImageToCanvas(canvas, image);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  if (dataSet) {
    recordSizeEstimate(
      id,
      totalFrames,
      metadataOf("imagePixelModule", dataSet),
    );
    checkTileDicomHeader(kind, id, dataSet);
  }
  return { dataUrl, picture: pictureOfImage(image) };
}

// An image's pixels as the PHI check reads them (phiScanner's
// sendSliceToWorker), or null if there are none to read.
function pictureOfImage(image) {
  const pixels = image?.getPixelData?.();
  const count = (image?.rows ?? 0) * (image?.columns ?? 0);
  if (!pixels || count === 0) return null;
  const samplesPerPixel = pixels.length / count;
  if (!Number.isInteger(samplesPerPixel) || samplesPerPixel < 1) return null;
  return {
    pixels,
    width: image.columns,
    height: image.rows,
    samplesPerPixel,
  };
}

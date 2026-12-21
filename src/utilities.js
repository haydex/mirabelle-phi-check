// import DEBUG, { log } from '@/debug';
import {
  cornerstone,
  cornerstoneTools,
  cornerstoneAdapters,
  whenCornerstoneStarts,
  whenCornerstoneStops,
  cornerstoneIfStarted,
} from "@/engine/cornerstoneLink";
import { Enums, ToolsEnums as csToolsEnums } from "@/engine/enums";
import createImageIdsAndCacheMetaData from "./lib/createImageIdsAndCacheMetaData";
import { useSearchParams } from "react-router-dom";

import { describeError } from "@/lib/describeError";
import { ApiError, requestJSON } from "@/lib/http";
import { messages } from "@/lib/messages";
import { notify } from "@/lib/notify";
import { startLoadingProgress, toPercent } from "@/lib/loadingProgress";
import { focusExamDownloads } from "@/lib/examDownloads";
import { rememberExamFiles } from "@/lib/examFiles";
import { streamDicomFile, trackFramesArrived } from "@/lib/dicomFileStreams";
import { appBytesCounted, subscribeAppMemory } from "@/lib/appMemory";
import {
  PAGE_CEILING_BYTES,
  getMemoryLimit,
  pixelCeilingBytes,
  subscribeMemoryLimit,
} from "@/lib/cacheSizing";
import { getSavingOptions, subscribeSavingOptions } from "@/lib/savingOptions";
import {
  examBytes,
  examMemoryInUse,
  fileUrlsOf,
  hasKeptTexture,
  isStackShown,
  isVolumeShown,
  keepsFiles,
  releaseFiles,
  releaseKeptTexture,
} from "@/lib/examMemory";
import { appPath, getPageHeader } from "@/lib/pageHeader";
import { fileViewsNow } from "@/lib/viewportMemory";
import { queueDownload } from "@/lib/examDownloads";
import {
  ExamNotReadError,
  NOT_READ_REASONS,
  loadNativeVolume,
  releaseNativeVolume,
  setDownloadQueue,
} from "@/engine/dicom/volumeLoader";
import { fetchOrder } from "@/engine/dicom/imageId";
import { announceToApp, metaData as engineMetaData } from "@/engine";
import {
  isNativeStackImage,
  loadNativeStack,
  releaseNativeImages,
} from "@/engine/stack/stackLoader";
import {
  createSelection,
  removeAllSelections,
} from "@/engine/selection/selectionStore";
import {
  addLabelLayer,
  removeAllLabelLayers,
} from "@/engine/labels/labelLayers";
import { readSeg } from "@/engine/labels/segReader";
import { EVENTS as ENGINE_EVENTS, nativeEventTarget } from "@/engine/events";
import {
  getVolume as getNativeVolume,
  heldVolumes as nativeVolumes,
} from "@/engine/nativeStore";

const { volumeLoader, imageLoader, metaData } = cornerstone;
const { segmentation: csToolsSegmentation } = cornerstoneTools;
const { Cornerstone3D } = cornerstoneAdapters.adaptersSEG;

import dcmjs from "dcmjs";

// Cornerstone's image cache, and the volumes in it, while Cornerstone is
// started. With the Mirabelle engine it may never be: then it holds nothing,
// and the exam cache below looks after Mirabelle's own exams alone.
const cornerstoneCache = () => cornerstoneIfStarted()?.core.cache;
const cornerstoneVolumes = () => cornerstoneCache()?.getVolumes() ?? [];

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { eventTarget, triggerEvent } = cornerstone;

function withTimeout(promise, ms, label = 'operation') {
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(`Timed out after ${ms}ms: ${label}`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timeoutId));
}

export function getCoordsForStackSeg(imageIds) {
  let imin = Infinity,
    jmin = Infinity,
    kmin = Infinity;
  let imax = -Infinity,
    jmax = -Infinity,
    kmax = -Infinity;

  imageIds.forEach((imageId, k) => {
    const image = cornerstone.cache.getImage(imageId);
    const pixelData = image.getPixelData();
    const { rows, columns } = image;

    let sliceHasData = false;

    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < columns; i++) {
        const index = j * columns + i;
        if (pixelData[index] > 0) {
          sliceHasData = true;
          if (i < imin) imin = i;
          if (i > imax) imax = i;
          if (j < jmin) jmin = j;
          if (j > jmax) jmax = j;
        }
      }
    }

    if (sliceHasData) {
      if (k < kmin) kmin = k;
      if (k > kmax) kmax = k;
    }
  });

  if (imin === Infinity) {
    return null; // No segmentation found
  }

  return {
    i: { min: imin, max: imax },
    j: { min: jmin, max: jmax },
    k: { min: kmin, max: kmax },
  };
}

/**
 * A generic distance calucaltion between two (3D) points
 */
export function calculateDistance(point1, point2) {
  const dx = point2[0] - point1[0];
  const dy = point2[1] - point1[1];
  const dz = point2[2] - point1[2];

  const distance = Math.sqrt(dx ** 2 + dy ** 2 + dz ** 2);

  return distance;
}

/*
 * Bounding box (IJK min/max per axis) of the painted voxels in a segmentation,
 * or null if nothing is painted.
 *
 * This reads the voxel manager's tracked bounds, which cornerstone narrows as
 * voxels are painted (setAtIndex/setAtIJK call addBounds). It's O(1) — no
 * scanning of the scalar data. The bounds start at [Infinity, -Infinity], so an
 * untouched min of Infinity means nothing has been drawn.
 */
export function getLabelmapBounds(segmentationId) {
  const voxelManager = cornerstone.cache.getVolume(segmentationId)?.voxelManager;
  if (!voxelManager) {
    return null;
  }

  const [[imin, imax], [jmin, jmax], [kmin, kmax]] = voxelManager.boundsIJK;
  if (imin === Infinity) {
    return null;
  }

  return {
    i: { min: imin, max: imax },
    j: { min: jmin, max: jmax },
    k: { min: kmin, max: kmax },
  };
}

/*
 * Return true if the given segmentation is
 * empty or flat (exists in only one plane / 2 dimensions)
 */
export function isSegFlat(segmentationId) {
  const segmentationVolume = cornerstone.cache.getVolume(segmentationId);
  const { dimensions, voxelManager } = segmentationVolume;

  const bounds = voxelManager.getBoundsIJK();

  const { flat } = isFlat(bounds);
  return flat;
}

function isFlat(bounds, eps = 1e-6) {
  const [[imin, imax], [jmin, jmax], [kmin, kmax]] = bounds;

  // Normalize (handle reversed min/max)
  const iExtent = Math.abs(imax - imin);
  const jExtent = Math.abs(jmax - jmin);
  const kExtent = Math.abs(kmax - kmin);

  const extents = [iExtent, jExtent, kExtent];

  const zeroI = iExtent <= eps;
  const zeroJ = jExtent <= eps;
  const zeroK = kExtent <= eps;

  let plane = null;
  if (zeroI && !zeroJ && !zeroK) plane = "i";
  else if (!zeroI && zeroJ && !zeroK) plane = "j";
  else if (!zeroI && !zeroJ && zeroK) plane = "k";
  else if (zeroI || zeroJ || zeroK) {
    // Degenerate cases (line or point): still "flat"
    plane = zeroI ? "i" : zeroJ ? "j" : "k";
  }

  return { flat: zeroI || zeroJ || zeroK, plane, extents };
}

export async function getUsername() {
  const details = await requestJSON(`/papi/v1/other/testme`);
  return details.username;
}

export async function getFiles(iec) {
  const details = await requestJSON(`/papi/v1/iecs/${iec}/files`);
  return details.file_ids;
}

/**
 * Get the file list for an IEC, or the reviewfiles list
 */
async function fetchFrameList(iec, mask_review) {
  const url = mask_review
    ? `/papi/v1/masking/${iec}/reviewfiles`
    : `/papi/v1/iecs/${iec}/frames`;
  try {
    return await requestJSON(url, undefined, {
      errorMessage: messages.errors.loadImage,
    });
  } catch (error) {
    // No masked images yet is a normal state for an exam, not a failure.
    if (mask_review && error.status === 404) return { frames: [] };
    throw error;
  }
}

export async function getIECInfo(
  iec,
  mask_review = false,
  decimate_count = 2000,
) {
  const fileInfo = await fetchFrameList(iec, mask_review);
  // The image ids below keep only each file's path; the DICOM dump needs its id.
  rememberExamFiles(iec, fileInfo.frames);
  const { volumetric } = fileInfo;
  let frames = [];

  for (let file of fileInfo.frames) {
    for (let i = 0; i < file.num_of_frames; i++) {
      if (file.num_of_frames > 1) {
        // The DICOM loader numbers frames from 1 (see its parseImageId).
        frames.push(`wadouri:/files/${file.path}?frame=${i + 1}`);
      } else {
        frames.push(`wadouri:/files/${file.path}`);
      }
    }
  }

  // Kept so the tools panel can tell the curator when slices were skipped
  const total = frames.length;
  const indexInSeries = new Map(frames.map((frame, index) => [frame, index]));
  frames = decimateFrames(frames, decimate_count);
  const frameCounts = { shown: frames.length, total };
  // Each kept frame's index in the full series, so a mask selection drawn at
  // one Decimate value can be put back on the same slices at another.
  const sourceIndices = frames.map((frame) => indexInSeries.get(frame));

  return { volumetric, frames, frameCounts, sourceIndices };
}

function decimateFrames(imageIds, maxFrames = 2000) {
  // Decimate Z if too many frames
  let usedImageIds = imageIds;
  if (Array.isArray(imageIds) && maxFrames > 0 && imageIds.length > maxFrames) {
    const step = Math.ceil(imageIds.length / maxFrames);
    const decimated = [];
    for (let i = 0; i < imageIds.length; i += step) {
      decimated.push(imageIds[i]);
    }
    // Ensure last slice is included
    if (decimated[decimated.length - 1] !== imageIds[imageIds.length - 1]) {
      decimated.push(imageIds[imageIds.length - 1]);
    }
    usedImageIds = decimated;
    console.warn(
      `Decimating volume along Z: ${imageIds.length} -> ${usedImageIds.length} frames (step=${step})`,
    );
  }

  return usedImageIds;
}

export async function getIECsForDicomVR(visual_review_id) {
  return requestJSON(
    `/papi/v1/visualreviews/${visual_review_id}/iecs`,
    undefined,
    { errorMessage: messages.filters.loadFailed },
  );
}

export async function getFilteredIECsForDicomVR(
  visual_review_id,
  review_status = "*",
  dicom_file_type = "*",
  processing_status = "*",
) {
  // Accept 'All' from URL/UI and translate to '*' for the API.
  // Also treat the literal string 'undefined' (from stale URLs) as 'All'.
  const mapAllToStar = (v) =>
    v == null || v === "" || v === "All" || v === "undefined" ? "*" : v;
  // Special-case review status: 'Unreviewed' must be null in the API payload
  const mapReviewStatus = (v) => {
    if (v === "Unreviewed") return null;
    return mapAllToStar(v);
  };
  const _review_status = mapReviewStatus(review_status);
  const _dicom_file_type = mapAllToStar(dicom_file_type);
  const _processing_status = mapAllToStar(processing_status);

  const payload = {
    dicom_file_type: _dicom_file_type,
    processing_status: _processing_status,
    review_status: _review_status,
  };

  return requestJSON(
    `/papi/v1/visualreviews/${visual_review_id}/filter`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    },
    // A POST only to send the filter: it saves nothing.
    { errorMessage: messages.filters.loadFailed, savesChanges: false },
  );
}

export async function getValuesForDicomVR(visual_review_id) {
  return requestJSON(`/papi/v1/visualreviews/${visual_review_id}/values`);
}

export async function getValuesForMaskVR(visual_review_id) {
  return requestJSON(
    `/papi/v1/masking/visualreview/${visual_review_id}/values`,
  );
}

export async function getFilteredIECsForMaskVR(
  visual_review_id,
  masking_status = "*",
  dicom_file_type = "*",
) {
  // Accept 'All' from URL/UI and translate to '*' (wildcard) for the API.
  // Also treat the literal string 'undefined' (from stale URLs) as 'All'.
  const mapAllToStar = (v) =>
    v == null || v === "" || v === "All" || v === "undefined" ? "*" : v;

  const payload = {
    masking_status: mapAllToStar(masking_status),
    dicom_file_type: mapAllToStar(dicom_file_type),
  };

  return requestJSON(
    `/papi/v1/masking/visualreview/${visual_review_id}/filter`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    },
    // A POST only to send the filter: it saves nothing.
    { errorMessage: messages.filters.loadFailed, savesChanges: false },
  );
}

// The mask-review route fetches the same way as the mask route; the old
// awaiting-review scoping is gone — users narrow by masking status instead.
export async function getFilteredIECsForMaskReviewVR(
  visual_review_id,
  masking_status = "*",
  dicom_file_type = "*",
) {
  return getFilteredIECsForMaskVR(
    visual_review_id,
    masking_status,
    dicom_file_type,
  );
}

export async function getOtherIECsForFOR(iec) {
  const iecs = await requestJSON(`/papi/v1/iecs/${iec}/other_iecs_in_for`);
  // The server returns every other series sharing the frame of reference,
  // including other SEG objects. A SEG can't serve as the base image to
  // overlay a segmentation onto, so drop them here. If that leaves nothing,
  // the caller sees an empty list just as it would if no siblings existed.
  if (!Array.isArray(iecs)) return iecs;
  return iecs.filter((item) => item.modality !== "SEG");
}

export async function getFilesForNiftiVR(nifti_visual_review_id) {
  return requestJSON(
    `/papi/v1/nifti/visualreview/${nifti_visual_review_id}`,
    undefined,
    { errorMessage: messages.filters.loadFailed },
  );
}

export async function loadIECVolumeAndSegmentation(
  iec,
  volumeId,
  segmentationId,
) {
  let imageIds;
  try {
    imageIds = await createImageIdsAndCacheMetaData({
      StudyInstanceUID: `iec:${iec}`,
      SeriesInstanceUID: "any",
      wadoRsRoot: "/papi/v1/wadors",
    });
  } catch (error) {
    console.log(describeError(error));
    return;
  }

  if (!imageIds || imageIds.length === 0) {
    console.log("No imageIds found for IEC:", iec);
    return;
  }

  return await loadVolumeAndSegmentation(imageIds, volumeId, segmentationId);
}

// ————— Exam cache management —————
//
// Previously visited exams stay cached so navigating back to them is instant.
// All exam data (source slices and labelmap slices) lives in Cornerstone's
// fixed-size image cache — and because this app loads `wadouri:` imageIds,
// every source slice is pinned there (the loader sets a sharedCacheKey),
// which makes it invisible to Cornerstone's own eviction: once pinned bytes
// fill the cache, every further load throws CACHE_SIZE_EXCEEDED and nothing
// recovers. So we do the evicting ourselves, at whole-exam granularity,
// before each load: least-recently-viewed exams go first, and an exam is
// always evicted completely (volume exams with their derived labelmaps,
// stack exams with all their slices) so nothing is ever left half-cached.
//
// The room is measured against the curator's memory limit (lib/cacheSizing),
// and counts everything a cached exam holds, which is about three times its
// decoded pixels (lib/examMemory). The limit decides how many exams stay
// cached; the exam on screen loads whatever its size.

// Exam key -> Date.now() of the last visit; drives LRU eviction order.
// Volume exams are keyed by volumeId, stack exams by their first imageId
// (stable across visits, unlike the per-visit random segmentationId).
const examLastVisited = new Map();

// Exam key -> the app address it was last opened at, for the Memory panel's
// list of cached exams (components/CachePanel).
const examPaths = new Map();

// Stack exam key -> the source imageIds cached for it. Stack slices belong
// to no volume, so without this registry they could never be evicted.
const stackExamImageIds = new Map();

// What the latest exam load asked to keep: the exam on screen, or on its way
// there. Evictions between loads keep it too (see examsInUse).
let onScreenKeys = [];

// A cached exam can outgrow the estimate made before its first file arrived,
// so the limit is checked again as images arrive, at most this often.
const TRIM_DELAY_MS = 500;

function stackExamKey(imageIds) {
  return `stack:${imageIds[0]}`;
}

// `hasOwnPage` is false for a series loaded beside the exam on screen: the
// address is that exam's, not its own.
function recordVisit(examKey, hasOwnPage = true) {
  examLastVisited.set(examKey, Date.now());
  examPaths.set(examKey, hasOwnPage ? appPath() : null);
}

function forgetExam(examKey) {
  examLastVisited.delete(examKey);
  examPaths.delete(examKey);
}

/**
 * Fully remove a cached volume and its backing images.
 *
 * Cornerstone's removeSegmentation()/removeAllSegmentations() only drop tool
 * state — the labelmap volume and its per-slice derived images stay in the
 * cache. cache.removeVolumeLoadObject() alone isn't enough either: it unpins
 * the volume's images (clears their sharedCacheKey) but leaves them counted
 * against the cache limit. So remove the volume first (releasing the pin),
 * then force-remove each backing image.
 */
export function decacheVolume(volumeId) {
  // First, while its panes can still tell where they are: a Reload or a
  // change of viewer drops the exam before its panes go.
  fileViewsNow();
  forgetExam(volumeId);
  // One loaded by Mirabelle's own engine is held there, not in Cornerstone.
  releaseNativeVolume(volumeId);
  const volume = cornerstoneCache()?.getVolume(volumeId);
  if (!volume) return;
  const imageIds = volume.imageIds ?? [];
  cornerstoneCache().removeVolumeLoadObject(volumeId);
  removeCachedImages(imageIds);
}

export function removeCachedImages(imageIds) {
  // Those Mirabelle's own engine holds, and the download of their stack.
  releaseNativeImages(imageIds);
  const cache = cornerstoneCache();
  // Without Cornerstone there are none of its images to remove.
  if (!cache) return;
  imageIds.forEach((imageId) => {
    // Skip images that were never loaded or are already gone.
    if (cache.getImage(imageId)) {
      cache.removeImageLoadObject(imageId, { force: true });
    }
  });
  releaseFilesNoExamUses(imageIds);
}

// The files every exam still cached is read from.
function fileUrlsOfCachedExams() {
  const urls = new Set();
  const addFilesOf = (imageIds) =>
    fileUrlsOf(imageIds).forEach((url) => urls.add(url));
  cornerstoneVolumes().forEach((volume) =>
    addFilesOf(volume?.imageIds ?? []),
  );
  stackExamImageIds.forEach(addFilesOf);
  return urls;
}

// Removing an exam's images leaves a few of its files in memory (see
// releaseFiles). Let them go, unless another cached exam is read from them:
// the same series at another decimation, say.
function releaseFilesNoExamUses(imageIds) {
  const urls = fileUrlsOf(imageIds);
  if (urls.size === 0) return;
  const stillUsed = fileUrlsOfCachedExams();
  releaseFiles([...urls].filter((url) => !stillUsed.has(url)));
}

function decacheStackExam(examKey) {
  const imageIds = stackExamImageIds.get(examKey) ?? [];
  // Off the registry before its images go, or its files would count as used.
  stackExamImageIds.delete(examKey);
  forgetExam(examKey);
  removeCachedImages(imageIds);
}

/**
 * Per-frame geometry of an exam, from the already-cached DICOM metadata, or
 * null where there is none yet: wadouri metadata only exists once the file
 * is parsed, so a fresh exam has none.
 */
function getFrameGeometry(imageIds) {
  const middleImageId = imageIds[Math.floor(imageIds.length / 2)];
  // From whichever engine has read the file's header.
  const pixelModule =
    engineMetaData.get("imagePixelModule", middleImageId) ?? {};
  const planeModule =
    engineMetaData.get("imagePlaneModule", middleImageId) ?? {};
  const rows = planeModule.rows ?? pixelModule.rows;
  const columns = planeModule.columns ?? pixelModule.columns;
  if (!rows || !columns) return null;
  const bytesPerPixel =
    ((pixelModule.bitsAllocated ?? 16) / 8) *
    (pixelModule.samplesPerPixel ?? 1);
  return { rows, columns, bytesPerPixel };
}

// A full CT frame: what a mask is sized by while its exam's own isn't known.
const USUAL_FRAME = Object.freeze({ rows: 512, columns: 512 });

/**
 * Bytes of memory to make room for before an exam loads: its source slices
 * (unless already cached from a previous visit) plus, where it gets one, a
 * Uint8 labelmap of the same dimensions. A slice read from a DICOM file is in
 * memory twice, as the file and as its decoded pixels, unless files are cut
 * to their headers once decoded (lib/fileTrimming), and a volume once more as
 * a 3D texture (lib/examMemory). The 10% margin absorbs estimate slack
 * (metadata gaps, per-image overhead).
 *
 * The source slices count only where their size is known. A fresh exam's
 * isn't before its first file is in, and room used to be made for a guess (a
 * 512 × 512, 16-bit frame for every slice, and a texture) by evicting exams
 * that were in memory. With a low limit that was the exam the curator had
 * just left, whole or half loaded, at every Next and Previous. Its slices
 * are counted as they arrive instead (trimExamCacheSoon), so cached exams
 * make way only when the memory is really needed.
 */
function estimateExamBytes(
  imageIds,
  sourceAlreadyCached,
  { isVolume, hasLabelmap },
) {
  const knownFrame = getFrameGeometry(imageIds);
  const { rows, columns } = knownFrame ?? USUAL_FRAME;
  const frameBytes = rows * columns;
  const textureCopies = isVolume ? 1 : 0;
  const fileCopies =
    keepsFiles(imageIds) && !getSavingOptions().dropFiles ? 1 : 0;
  const sourceCopies = 1 + fileCopies + textureCopies;
  const sourceBytes =
    sourceAlreadyCached || !knownFrame
      ? 0
      : imageIds.length * frameBytes * knownFrame.bytesPerPixel * sourceCopies;
  const labelmapBytes = hasLabelmap
    ? imageIds.length * frameBytes * (1 + textureCopies)
    : 0;
  return Math.ceil((sourceBytes + labelmapBytes) * 1.1);
}

/**
 * All evictable exams, least-recently-viewed first: cached volumes (derived
 * labelmaps ride along with their parent; orphaned ones are evicted
 * directly) plus registered stack exams. Exams never recorded in
 * examLastVisited sort as oldest.
 */
function listEvictableExams(keepKeys) {
  const volumeExams = cornerstoneVolumes()
    .filter((volume) => volume && !keepKeys.includes(volume.volumeId))
    .filter(
      (volume) =>
        !volume.referencedVolumeId ||
        !cornerstoneCache().getVolume(volume.referencedVolumeId),
    )
    .map((volume) => ({ key: volume.volumeId, kind: "volume" }));
  // Volumes of Mirabelle's own engine count as volume exams too:
  // decacheVolume lets either kind go.
  const nativeExams = nativeVolumes()
    .filter((volume) => !keepKeys.includes(volume.volumeId))
    .map((volume) => ({ key: volume.volumeId, kind: "volume" }));
  const stackExams = Array.from(stackExamImageIds.keys())
    .filter((key) => !keepKeys.includes(key))
    .map((key) => ({ key, kind: "stack" }));

  return [...volumeExams, ...nativeExams, ...stackExams].sort(
    (a, b) =>
      (examLastVisited.get(a.key) ?? 0) - (examLastVisited.get(b.key) ?? 0),
  );
}

function evictExam({ key, kind }) {
  if (kind === "volume") {
    // Not cache.filterVolumesByReferenceId: that reads .referencedVolumeId
    // off every cache entry unguarded, and entries whose load promise hasn't
    // resolved yet (common during fast IEC navigation) still have an
    // undefined volume — it throws and fails the whole exam load.
    cornerstoneVolumes()
      .filter((volume) => volume?.referencedVolumeId === key)
      .forEach((derived) => decacheVolume(derived.volumeId));
    decacheVolume(key);
  } else {
    decacheStackExam(key);
  }
}

// Room left under the memory limit; negative once the cached exams are past it.
// With the whole app counted (lib/appMemory), what the app holds besides its
// exams takes its share of the limit first.
function bytesAvailable() {
  return (
    getMemoryLimit().limitBytes - appBytesCounted() - examMemoryInUse().total
  );
}

// Room left under what the browser lets one page hold (PAGE_CEILING_BYTES).
// 3D textures are on the graphics card, so they take none of it.
function pageBytesAvailable() {
  const { pixels, files } = examMemoryInUse();
  return PAGE_CEILING_BYTES - pixels - files;
}

function hasRoomFor(bytesNeeded) {
  return (
    bytesAvailable() >= bytesNeeded && pageBytesAvailable() >= bytesNeeded
  );
}

// The 3D textures the Native renderer keeps for exams that aren't on screen
// go before any exam does, least recently viewed first. Without its texture
// an exam comes back a moment slower (its slices are sent to the graphics
// card again). Without its slices it has to be downloaded again.
// Letting them go makes room under the memory limit only, not in the page.
function releaseTexturesFor(bytesNeeded, exams) {
  for (const { key, kind } of exams) {
    if (bytesAvailable() >= bytesNeeded) return;
    if (kind === "volume") releaseKeptTexture(getNativeVolume(key));
  }
}

// Make room for `bytesNeeded`, least recently viewed first: by the kept 3D
// textures of the exams not in keepKeys, then by evicting those exams, until
// only the ones in keepKeys are left.
function evictFor(bytesNeeded, keepKeys) {
  if (hasRoomFor(bytesNeeded)) return;
  const exams = listEvictableExams(keepKeys);
  releaseTexturesFor(bytesNeeded, exams);
  for (const exam of exams) {
    if (hasRoomFor(bytesNeeded)) return;
    evictExam(exam);
  }
}

function makeRoom(bytesNeeded, keepKeys) {
  onScreenKeys = keepKeys;
  evictFor(bytesNeeded, keepKeys);
  // Still not enough room: this exam is larger than the limit by itself. It
  // loads anyway, as the only exam cached. Past what Cornerstone will hold
  // (the pixel ceiling in lib/cacheSizing), Cornerstone reports the failure.
}

function isExamShown({ key, kind }) {
  return kind === "volume"
    ? isVolumeShown(key)
    : isStackShown(stackExamImageIds.get(key) ?? []);
}

// An exam page keeps what its load asked for, from before the exam reaches a
// pane. Once the curator is elsewhere (home, the Explorer) that load is over.
function isExamPageOpen() {
  return getPageHeader(appPath()).showsImages;
}

function isExamInUse(exam) {
  return (
    isExamShown(exam) || (isExamPageOpen() && onScreenKeys.includes(exam.key))
  );
}

function examsInUse() {
  return listEvictableExams([]).filter(isExamInUse);
}

function keysInUse() {
  const keys = examsInUse().map(({ key }) => key);
  return isExamPageOpen() ? [...keys, ...onScreenKeys] : keys;
}

/**
 * Evict exams the curator isn't looking at, least recently viewed first,
 * until the cached exams fit the memory limit again.
 */
export function trimExamCache() {
  if (hasRoomFor(0)) return;
  evictFor(0, keysInUse());
}

let trimTimer = null;

function trimExamCacheSoon() {
  if (trimTimer !== null) return;
  trimTimer = setTimeout(() => {
    trimTimer = null;
    trimExamCache();
  }, TRIM_DELAY_MS);
}

// Cornerstone announces its images on its own target, once it is started.
whenCornerstoneStarts(() =>
  eventTarget.addEventListener(
    Enums.Events.IMAGE_CACHE_IMAGE_ADDED,
    trimExamCacheSoon,
  ),
);
// Cornerstone has been shut down (the curator picked the Native renderer),
// and the exams it had cached went with it. Its volumes were listed from its
// own cache, which is empty now. A stack it held is taken off the list here.
whenCornerstoneStops(() => {
  stackExamImageIds.forEach((imageIds, examKey) => {
    if (isNativeStackImage(imageIds[0])) return;
    stackExamImageIds.delete(examKey);
    forgetExam(examKey);
  });
});
// Mirabelle's own engine announces its images on a target of its own.
nativeEventTarget.addEventListener(
  ENGINE_EVENTS.IMAGE_CACHE_IMAGE_ADDED,
  trimExamCacheSoon,
);
// Its downloads wait their exam's turn in the same queue as Cornerstone's,
// so leaving an exam holds the rest of its download either way.
setDownloadQueue(queueDownload);
subscribeMemoryLimit(trimExamCache);
// A new reading of the whole app, or the switch for counting it, can leave the
// exams past the limit.
subscribeAppMemory(trimExamCache);
subscribeSavingOptions(trimExamCache);

function describeCachedExam(exam) {
  const { key, kind } = exam;
  const volume =
    kind === "volume"
      ? (getNativeVolume(key) ?? cornerstoneCache()?.getVolume(key))
      : null;
  const labelmaps = cornerstoneVolumes().filter(
    (cached) => cached?.referencedVolumeId === key,
  );
  const imageIds = volume?.imageIds ?? stackExamImageIds.get(key) ?? [];
  return {
    key,
    kind,
    bytes: examBytes({ imageIds, volume, labelmaps }),
    lastVisited: examLastVisited.get(key) ?? null,
    path: examPaths.get(key) ?? null,
    inUse: isExamInUse(exam),
    has3dReady: hasKeptTexture(volume),
  };
}

/**
 * The cached exams, most recently viewed first, for the Memory panel.
 *
 * @returns {{ key: string, kind: "volume" | "stack", bytes: number, lastVisited: number | null, path: string | null, inUse: boolean, has3dReady: boolean }[]}
 *   `bytes` is the memory the exam holds, `path` the app address it was last
 *   opened at, `inUse` whether it is on screen (it can't be freed), and
 *   `has3dReady` whether the Native renderer holds its 3D texture, so its 3D
 *   picture shows at once
 */
export function listCachedExams() {
  return listEvictableExams([]).map(describeCachedExam).reverse();
}

/**
 * Free one cached exam, unless the curator is looking at it.
 *
 * @param {string} key from listCachedExams
 */
export function freeCachedExam(key) {
  const exam = listEvictableExams([]).find((each) => each.key === key);
  if (exam && !isExamInUse(exam)) evictExam(exam);
}

/** Free every cached exam the curator isn't looking at. */
export function freeUnusedExams() {
  listEvictableExams(keysInUse()).forEach(evictExam);
}

/**
 * Record a visit to a volume exam and evict least-recently-viewed exams
 * until it fits in the cache, as far as its size is known (estimateExamBytes
 * says what happens while it isn't). Exams in keepVolumeIds are never
 * evicted.
 *
 * `hasLabelmap` reserves room for the exam's mask as well, for the pages that
 * make one as the exam opens.
 */
export function makeRoomForExam(
  imageIds,
  keepVolumeIds,
  { hasLabelmap = false } = {},
) {
  // Every exam load starts here, before its first image request: resume this
  // exam's downloads and hold the others'.
  focusExamDownloads(imageIds);
  const [volumeId] = keepVolumeIds;
  recordVisit(volumeId);
  const sourceAlreadyCached = Boolean(
    getNativeVolume(volumeId) ?? cornerstoneCache()?.getVolume(volumeId),
  );
  const bytesNeeded = estimateExamBytes(imageIds, sourceAlreadyCached, {
    isVolume: true,
    hasLabelmap,
  });
  makeRoom(bytesNeeded, keepVolumeIds);
}

/**
 * Stack counterpart of makeRoomForExam. Registers the exam's source
 * imageIds so the eviction can free them later — stack slices belong to no
 * volume, and as pinned wadouri images Cornerstone itself never evicts them.
 */
export function makeRoomForStackExam(imageIds, { hasLabelmap = false } = {}) {
  // Every stack exam load starts here, before its first image request:
  // resume this exam's downloads and hold the others'.
  focusExamDownloads(imageIds);
  registerStackExam(imageIds, [], { hasLabelmap });
}

function registerStackExam(
  imageIds,
  otherKeepKeys,
  { hasLabelmap = false } = {},
) {
  const examKey = stackExamKey(imageIds);
  recordVisit(examKey, otherKeepKeys.length === 0);
  // A stack kept from an earlier visit, all of it or the part that had
  // arrived when the curator left: like a volume left half loaded, the rest
  // is counted as it arrives, and no cached exam makes way for it ahead.
  const sourceAlreadyCached = stackExamImageIds.has(examKey);
  stackExamImageIds.set(examKey, imageIds);
  const bytesNeeded = estimateExamBytes(imageIds, sourceAlreadyCached, {
    isVolume: false,
    hasLabelmap,
  });
  makeRoom(bytesNeeded, [examKey, ...otherKeepKeys]);
}

/**
 * Load a second stack to show beside the exam on screen (the Tomo view's linked
 * series). Unlike the exam's own load, it leaves that exam's downloads running,
 * can't evict it to make room, and leaves the loading indicator to it.
 *
 * @param {string[]} imageIds the second stack
 * @param {string[]} onScreenImageIds the exam on screen
 * @returns {Promise<PromiseSettledResult[]>}
 */
export function loadStackAlongside(imageIds, onScreenImageIds) {
  focusExamDownloads([...onScreenImageIds, ...imageIds]);
  registerStackExam(imageIds, [stackExamKey(onScreenImageIds)]);
  return Promise.allSettled(imageIds.map(loadStreamedStackImage));
}

/**
 * loadStackAlongside with Mirabelle's own engine, for a second stack beside
 * an exam that engine shows.
 *
 * @param {string[]} imageIds the second stack
 * @param {string[]} onScreenImageIds the exam on screen
 * @returns {Promise<void>} once the first image is in
 * @throws {ExamNotReadError} for a stack that loader can't read
 */
export function loadStackAlongsideNatively(imageIds, onScreenImageIds) {
  focusExamDownloads([...onScreenImageIds, ...imageIds]);
  registerStackExam(imageIds, [stackExamKey(onScreenImageIds)]);
  return loadNativeStack(imageIds, { mostVideoBytes: pixelCeilingBytes() });
}

// Monotonic token for the most recent exam load. Rapid navigation abandons
// loads mid-flight, but their async completions — volume.load callbacks,
// awaited image loads — still fire afterward, and used to stomp the current
// exam's segmentation state (or throw, if the abandoned volume had been
// LRU-evicted in the meantime). Each loader captures the token and bails out
// of any completion that is no longer the latest load.
let examLoadGeneration = 0;

/**
 * Clone per-frame metadata onto frames whose download failed (e.g. a backend
 * 504). wadouri metadata only exists once a file is parsed, and building the
 * derived labelmap reads rows/columns for every frame of the volume — so a
 * single failed frame used to sink the whole exam's labelmap ("reading
 * 'rows'") and leave it un-maskable. The nearest loaded frame's modules are
 * close enough: the labelmap's geometry comes from the volume itself, and
 * the failed slice simply stays black in the source.
 */
function backfillMissingFrameMetadata(imageIds) {
  const MODULES = [
    "imagePlaneModule",
    "imagePixelModule",
    "generalSeriesModule",
  ];
  const isLoaded = (imageId) =>
    Boolean(metaData.get("imagePlaneModule", imageId));

  const loadedIndices = [];
  imageIds.forEach((imageId, index) => {
    if (isLoaded(imageId)) loadedIndices.push(index);
  });
  if (loadedIndices.length === 0 || loadedIndices.length === imageIds.length) {
    return;
  }

  imageIds.forEach((imageId, index) => {
    if (isLoaded(imageId)) return;
    const donorIndex = loadedIndices.reduce((best, candidate) =>
      Math.abs(candidate - index) < Math.abs(best - index) ? candidate : best,
    );
    console.warn(
      `Frame ${index} failed to load; borrowing metadata from frame ${donorIndex}`,
    );
    MODULES.forEach((type) => {
      const metadata = metaData.get(type, imageIds[donorIndex]);
      if (metadata) {
        cornerstone.utilities.genericMetadataProvider.add(imageId, {
          type,
          metadata,
        });
      }
    });
  });
}

/**
 * An empty labelmap for a volume, needing only its geometry, so it can be made
 * before the volume's pixels have arrived.
 *
 * @param {object} volume the volume it labels
 * @param {string} segmentationId
 * @returns {object} the labelmap volume
 */
export function createEmptyLabelmap(volume, segmentationId) {
  const labelmap = volumeLoader.createLocalLabelmapVolume(
    {
      metadata: volume.metadata,
      dimensions: volume.dimensions,
      spacing: volume.spacing,
      origin: volume.origin,
      direction: volume.direction,
    },
    segmentationId,
  );
  // Parity with the derived-labelmap path, which stamps the reference back to
  // the source volume — some segmentation code paths read it.
  labelmap.referencedVolumeId = volume.volumeId;
  return labelmap;
}

/**
 * Load a volume, create its mask segmentation as soon as the volume's geometry
 * exists ("MaskSegmentationReady"), and announce the finished load with
 * "VolumeReallyLoaded".
 *
 * `isCurrent` should return false once the caller no longer wants this
 * segmentation (the curator moved to another exam). Loading continues in the
 * background, so without it a slow volume could finish into whatever exam is
 * on screen by then.
 */
export async function loadVolumeAndSegmentation(
  imageIds,
  volumeId,
  segmentationId,
  { isCurrent = () => true } = {},
) {
  const generation = ++examLoadGeneration;

  // Not in memory twice: a copy Mirabelle's own engine loaded goes first.
  releaseNativeVolume(volumeId);
  // Keep previously visited exams cached (instant back-navigation), but evict
  // the least-recently-viewed ones if this exam and its mask wouldn't fit.
  makeRoomForExam(imageIds, [volumeId, segmentationId], { hasLabelmap: true });

  let volume = cornerstone.cache.getVolume(volumeId);
  if (!volume) {
    console.log("Volume didn't already exist, creating it");
    volume = await volumeLoader.createAndCacheVolume(volumeId, {
      imageIds,
    });
  } else {
    console.log("Volume already existed, not creating it");
  }

  // That await is wide, not a microtask: for wadouri the streaming loader
  // downloads three frames before it resolves. A newer exam can be fully
  // installed in that window — including a cached one, which reaches the
  // segmentation setup below without awaiting anything. Everything past this
  // point mutates GLOBAL segmentation state, so an abandoned load resuming
  // here would wipe the exam the curator is actually looking at. The caller's
  // isCurrent is the same check from its side: its load request can be
  // superseded or cancelled without a newer load ever starting here.
  if (generation !== examLoadGeneration || !isCurrent()) {
    console.log("Skipping stale volume setup for", volumeId);
    return volume;
  }

  // Create the segmentation as soon as the volume's geometry exists — before
  // any pixels have streamed in. The labelmap only needs dimensions/spacing,
  // and having it this early is what lets a saved draft or the submitted-mask
  // seed apply (and its selection box draw) while the anatomy is still
  // loading. "MaskSegmentationReady" announces that moment; the full-load
  // "VolumeReallyLoaded" below keeps its meaning for the consumers that need
  // pixels (scissors enablement, the 3D glass fill).
  csToolsSegmentation.removeAllSegmentations();
  csToolsSegmentation.removeAllSegmentationRepresentations();

  // Create a segmentation of the same resolution as the source data for the
  // CT volume. It is built as a LOCAL volume from the parent volume's
  // geometry rather than with createAndCacheDerivedLabelmapVolume: the
  // derived version creates one derived image per source frame, which reads
  // each frame's imagePlaneModule — metadata that, for wadouri, exists only
  // once that frame's file has been fetched, i.e. not until the volume has
  // finished streaming (the loader prefetches just 3 frames up front). The
  // local version needs only dimensions/spacing/origin/direction, all known
  // the moment the volume object exists — which is what makes this pre-load
  // creation possible at all.
  createEmptyLabelmap(volume, segmentationId);

  csToolsSegmentation.addSegmentations([    {
      segmentationId,
      representation: {
        // The type of segmentation
        type: csToolsEnums.SegmentationRepresentations.Labelmap,
        // The actual segmentation data, in the case of labelmap this is a
        // reference to the source volume of the segmentation.
        data: {
          volumeId: segmentationId,
        },
      },
    },
  ]);
  triggerEvent(eventTarget, "MaskSegmentationReady", {
    volumeId,
    segmentationId,
  });

  // Set the volume to load. startVolumeLoad (not volume.load directly) so the
  // completion callback still fires when the volume is mid-stream from a
  // previous visit — volume.load would silently drop it, leaving the exam with
  // no "VolumeReallyLoaded" and the loading spinner stuck.
  startVolumeLoad(volume, () => {
    if (generation !== examLoadGeneration || !isCurrent()) {
      console.log("Skipping stale volume load completion for", volumeId);
      return;
    }
    if (!cornerstone.cache.getVolume(volumeId)) {
      console.log("Volume evicted before load completed:", volumeId);
      return;
    }

    try {
      // Frames that failed to download have no metadata; borrow it from their
      // nearest loaded neighbor so one bad frame can't sink the consumers that
      // read per-frame geometry once the volume is loaded.
      backfillMissingFrameMetadata(volume.imageIds ?? imageIds);

      triggerEvent(eventTarget, "VolumeReallyLoaded", {
        volumeId,
        segmentationId,
      });

      console.log("Volume loaded:", volumeId);
    } catch (error) {
      console.error(
        "Failed to finish loading volume",
        volumeId,
        describeError(error),
      );
      notify.error(error, messages.errors.loadImage);
      // "VolumeReallyLoaded" won't fire for this exam, so anything gated on it
      // (scissors enablement, the 3D glass fill) waits forever with no way to
      // tell a slow load from a dead one. Nothing subscribes to this yet — the
      // toast above is what the curator sees — but it is the only signal that
      // distinguishes the two, so consumers that need it have one to use.
      triggerEvent(eventTarget, "VolumeLoadFailed", { volumeId });
    }
  });
  return volume;
}

/**
 * This is a version of loadVolume that returns a Promise that resolves
 * only when the volume is fully loaded.
 *
 * This would allow you to `await loadVolumeAsync(...)` and pause until
 * the volume is loaded.
 */
export function loadVolumeAsync(
  imageIds,
  volumeId,
  segmentationId,
  callback = null,
) {
  return new Promise((resolve, reject) => {
    loadVolume(imageIds, volumeId, segmentationId, (result) => {
      resolve(result);
    }).catch(reject);
  });
}

/**
 * Start (or join) a volume's pixel-data load and invoke onLoaded exactly once
 * when every frame has streamed in — immediately if it already has.
 *
 * volume.load(cb) alone is not enough: when the volume is still mid-stream
 * from a previous visit (common during fast back-and-forth navigation) it
 * returns without registering the callback, which would strand anything
 * waiting on it. Cornerstone does fire IMAGE_VOLUME_LOADING_COMPLETED in that
 * path, so listen for it as the fallback. Returns a cancel function.
 *
 * Also shows the share of frames loaded in the loading indicator, unless
 * `reportProgress` is false (NIfTI reports its download instead).
 */
export function startVolumeLoad(
  volume,
  onLoaded,
  { reportProgress = true } = {},
) {
  const completedEvent =
    Enums.Events.IMAGE_VOLUME_LOADING_COMPLETED;
  let finished = false;
  const stopProgress = reportProgress
    ? watchVolumeLoadProgress(volume)
    : () => {};
  const onCompleted = (evt) => {
    if (evt.detail?.volumeId === volume.volumeId) finish();
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    eventTarget.removeEventListener(completedEvent, onCompleted);
    stopProgress();
    onLoaded();
  };
  eventTarget.addEventListener(completedEvent, onCompleted);
  volume.load(finish);
  return () => {
    finished = true;
    eventTarget.removeEventListener(completedEvent, onCompleted);
    stopProgress();
  };
}

// Reports frames loaded out of the volume's total to the loading indicator.
// `announcer` is where the engine that loads it says so. Returns a function
// that stops.
function watchVolumeLoadProgress(volume, announcer = eventTarget) {
  const totalFrames = volume.imageIds?.length;
  if (!totalFrames) return () => {};
  const report = startLoadingProgress({ what: "Exam volume", unit: "slices" });
  const reportFrames = (frames) =>
    report(toPercent(frames, totalFrames), {
      done: frames,
      total: totalFrames,
    });
  reportFrames(volume.framesProcessed ?? 0);

  const modifiedEvent = Enums.Events.IMAGE_VOLUME_MODIFIED;
  const onModified = (evt) => {
    const { volumeId, framesProcessed } = evt.detail ?? {};
    if (volumeId !== volume.volumeId || framesProcessed === undefined) return;
    reportFrames(framesProcessed);
  };
  announcer.addEventListener(modifiedEvent, onModified);
  return () => announcer.removeEventListener(modifiedEvent, onModified);
}

/**
 * Show in the loading indicator how much of a volume kept from an earlier
 * visit is in memory, at once: before the page has heard back from the
 * server, which is when the volume's own load starts reporting. Coming back
 * to an exam left half loaded, the indicator then starts where the load had
 * got to, not from nothing. Does nothing for a volume that isn't held.
 *
 * Call it after the load's `setLoading(true)`, which clears the percentage.
 *
 * @param {string} volumeId
 */
export function showHeldVolumeProgress(volumeId) {
  const volume =
    getNativeVolume(volumeId) ?? cornerstoneCache()?.getVolume(volumeId);
  const totalFrames = volume?.imageIds?.length;
  if (!totalFrames) return;
  const framesHere = volume.loadStatus?.loaded
    ? totalFrames
    : volume.framesProcessed;
  if (framesHere === undefined) return;
  startLoadingProgress({ what: "Exam volume", unit: "slices" })(
    toPercent(framesHere, totalFrames),
    { done: framesHere, total: totalFrames },
  );
}

/**
 * Load a volume via WADO-URI
 *
 * @param {Array<string>} imageIds
 * @param {string} volumeId
 * @param {string} segmentationId
 * @param {function} callback invoked once the volume has fully loaded
 * @returns
 */
export async function loadVolume(
  imageIds,
  volumeId,
  segmentationId,
  callback = null,
) {
  // Not in memory twice: a copy Mirabelle's own engine loaded goes first.
  releaseNativeVolume(volumeId);
  // Same cache policy as loadVolumeAndSegmentation: keep old exams for
  // instant revisits, evict least-recently-viewed ones when out of room.
  makeRoomForExam(imageIds, [volumeId, segmentationId].filter(Boolean));

  let volume = cornerstone.cache.getVolume(volumeId);
  if (!volume) {
    console.log("Volume didn't already exist, creating it:", volumeId);
    volume = await volumeLoader.createAndCacheVolume(volumeId, {
      imageIds,
    });
  } else {
    console.log("Volume already existed, not creating it");
  }

  if (callback) {
    startVolumeLoad(volume, callback);
  } else {
    volume.load();
  }

  return volume;
}

/**
 * Load a volume with Mirabelle's own engine (src/engine), with no Cornerstone:
 * the same cache policy, download queue and loading indicator as loadVolume.
 *
 * @param {Array<string>} imageIds
 * @param {string} volumeId
 * @param {function} [callback] invoked once the volume has fully loaded
 * @returns {Promise<object>} the volume, as soon as it can be shown
 * @throws {ExamNotReadError} (engine/dicom/volumeLoader) for an exam that
 *   loader can't read, which loadVolume may
 */
export async function loadVolumeNatively(imageIds, volumeId, callback = null) {
  // Not in memory twice: a copy Cornerstone loaded earlier goes first.
  if (cornerstoneCache()?.getVolume(volumeId)) decacheVolume(volumeId);
  makeRoomForExam(imageIds, [volumeId]);

  let loaded = false;
  let stopProgress = () => {};
  const volume = await loadNativeVolume(volumeId, imageIds, () => {
    loaded = true;
    stopProgress();
    callback?.();
  });
  if (!loaded) stopProgress = watchVolumeLoadProgress(volume, nativeEventTarget);
  return volume;
}

/**
 * loadVolumeAndSegmentation with Mirabelle's own engine: the volume is read by
 * its own loader, and the mask selection is a plain box (engine/selection)
 * with no labelmap behind it. The same two moments are announced under the
 * same names, "MaskSegmentationReady" once the selection exists and
 * "VolumeReallyLoaded" once every slice is in, so the Mask page follows
 * either engine's load.
 *
 * @param {Array<string>} imageIds
 * @param {string} volumeId
 * @param {string} segmentationId the new selection's id
 * @param {object} [options]
 * @param {() => boolean} [options.isCurrent] false once the caller no longer
 *   wants this exam (see loadVolumeAndSegmentation)
 * @returns {Promise<object>} the volume, as soon as it can be shown
 * @throws {ExamNotReadError} (engine/dicom/volumeLoader) for an exam that
 *   loader can't read
 */
export async function loadVolumeAndSelectionNatively(
  imageIds,
  volumeId,
  segmentationId,
  { isCurrent = () => true } = {},
) {
  const generation = ++examLoadGeneration;
  const isWanted = () => generation === examLoadGeneration && isCurrent();
  // A volume kept from an earlier visit is loaded before its selection is
  // made, so the announcement waits for whichever comes last.
  let hasLoaded = false;
  let hasSelection = false;
  const announceLoaded = () => {
    if (!isWanted() || !getNativeVolume(volumeId)) return;
    announceToApp("VolumeReallyLoaded", { volumeId, segmentationId });
  };

  const volume = await loadVolumeNatively(imageIds, volumeId, () => {
    hasLoaded = true;
    if (hasSelection) announceLoaded();
  });
  if (!isWanted()) {
    console.log("Skipping stale volume setup for", volumeId);
    return volume;
  }

  removeAllSelections();
  createSelection(segmentationId, volume);
  hasSelection = true;
  announceToApp("MaskSegmentationReady", { volumeId, segmentationId });
  if (hasLoaded) announceLoaded();
  return volume;
}

export async function loadVolumeSegmentation(
  imageIds,
  volumeId,
  segmentationId,
) {
  csToolsSegmentation.removeAllSegmentations();
  csToolsSegmentation.removeAllSegmentationRepresentations();

  // Create a segmentation of the same resolution as the source data for the CT volume
  volumeLoader.createAndCacheDerivedLabelmapVolume(volumeId, {
    volumeId: segmentationId,
  });

  csToolsSegmentation.addSegmentations([
    {
      segmentationId,
      representation: {
        // The type of segmentation
        type: csToolsEnums.SegmentationRepresentations.Labelmap,
        // The actual segmentation data, in the case of labelmap this is a
        // reference to the source volume of the segmentation.
        data: {
          volumeId: segmentationId,
        },
      },
    },
  ]);
}

/**
 * Download every frame of a stack exam in the background, so the stack
 * viewport can scroll through frames that are already in instead of fetching
 * each one as it is reached, and show the share of frames in so far in the
 * loading indicator. Resolves (never rejects) once every frame has loaded or
 * failed, with Promise.allSettled's results.
 *
 * The first frame (the one setStack shows) downloads on its own, and the rest
 * are requested, in stack order, once it is in. Requested together, the
 * downloads in flight split the bandwidth evenly, so on a slow link the first
 * frame arrived no sooner than the seven after it, and a small stack showed
 * nothing until all of it was in. The middle frame leads the rest (fetchOrder).
 *
 * Each file is streamed (lib/dicomFileStreams), so the stack viewport can
 * draw a frame while its file is still arriving (lib/stackFramePreview), and
 * the percentage counts the share of each file in so far, so it moves while
 * a large file arrives.
 *
 * @param {string[]} imageIds
 * @returns {Promise<PromiseSettledResult[]>}
 */
export async function streamStackImages(imageIds) {
  if (!imageIds?.length) return [];
  const reportProgress = startLoadingProgress({
    what: "Exam images",
    unit: "images",
  });
  reportProgress(0, { done: 0, total: imageIds.length });
  const arrived = trackFramesArrived(imageIds, (framesArrived) =>
    reportProgress(toPercent(framesArrived, imageIds.length), {
      done: framesArrived,
      total: imageIds.length,
    }),
  );
  const loadFrame = (imageId) =>
    loadStreamedStackImage(imageId).finally(() =>
      arrived.frameSettled(imageId),
    );

  const [firstImageId, ...otherImageIds] = fetchOrder(imageIds);
  const loads = new Map([[firstImageId, loadFrame(firstImageId)]]);
  await Promise.allSettled(loads.values());
  otherImageIds.forEach((imageId) => loads.set(imageId, loadFrame(imageId)));
  const results = await Promise.allSettled(
    imageIds.map((imageId) => loads.get(imageId)),
  );
  arrived.stop();
  return results;
}

// Load a stack frame, its file streamed so the frame can be drawn as it
// arrives.
function loadStreamedStackImage(imageId) {
  streamDicomFile(imageId);
  return cornerstone.imageLoader.loadAndCacheImage(imageId);
}

/**
 * Load a stack exam with Mirabelle's own engine (src/engine), with no
 * Cornerstone: the same cache policy, download queue and loading indicator
 * as streamStackImages.
 *
 * @param {string[]} imageIds
 * @param {function} [onLoaded] invoked once every image has arrived or failed
 * @returns {Promise<void>} once the first image is in, and the stack can be
 *   shown
 * @throws {ExamNotReadError} (engine/dicom/volumeLoader) for an exam that
 *   loader can't read, which Cornerstone may
 */
export async function loadStackNatively(imageIds, onLoaded = null) {
  // Not in memory twice: copies Cornerstone loaded earlier go first.
  if (cornerstoneCache()?.getImage(imageIds[0])) removeCachedImages(imageIds);
  makeRoomForStackExam(imageIds);
  const reportProgress = startLoadingProgress({
    what: "Exam images",
    unit: "images",
  });
  reportProgress(0, { done: 0, total: imageIds.length });
  await loadNativeStack(imageIds, {
    onProgress: (settled, total) =>
      reportProgress(toPercent(settled, total), { done: settled, total }),
    onLoaded: () => onLoaded?.(),
    // A video's frames decoded can be far more than the computer holds.
    mostVideoBytes: pixelCeilingBytes(),
  });
}

/**
 * loadStackSegmentation with Mirabelle's own engine: the stack is read by its
 * own loader, and the mask selection is a plain box (engine/selection) with
 * no labelmap behind it. "MaskSegmentationReady" is announced once the
 * selection exists (the first image is in), and "StackSegmentationReady"
 * once every image is, as the Cornerstone path announces it.
 *
 * @param {string[]} imageIds
 * @param {string} segmentationId the new selection's id
 * @param {object} [options]
 * @param {() => boolean} [options.isCurrent] false once the caller no longer
 *   wants this exam
 * @returns {Promise<void>} once the first image is in
 * @throws {ExamNotReadError} for an exam that loader can't read
 */
export async function loadStackAndSelectionNatively(
  imageIds,
  segmentationId,
  { isCurrent = () => true } = {},
) {
  const generation = ++examLoadGeneration;
  const isWanted = () => generation === examLoadGeneration && isCurrent();
  // A stack kept from an earlier visit is loaded before its selection is
  // made, so the announcement waits for whichever comes last.
  let hasLoaded = false;
  let hasSelection = false;
  const announceLoaded = () => {
    if (isWanted()) announceToApp("StackSegmentationReady", { segmentationId });
  };

  await loadStackNatively(imageIds, () => {
    hasLoaded = true;
    if (hasSelection) announceLoaded();
  });
  if (!isWanted()) {
    console.log("Skipping stale stack selection for", segmentationId);
    return;
  }

  removeAllSelections();
  // A stack's images needn't share a size, so its selection has no bounds
  // of its own to be held to: each rectangle is held to the image it is
  // drawn on.
  createSelection(segmentationId, {});
  hasSelection = true;
  announceToApp("MaskSegmentationReady", { segmentationId });
  if (hasLoaded) announceLoaded();
}

export async function loadStackSegmentation(imageIds, segmentationId) {
  const generation = ++examLoadGeneration;

  // Same cache policy as loadVolumeAndSegmentation: keep old exams for
  // instant revisits, evict least-recently-viewed ones when out of room.
  // Room for the labelmap images made below.
  makeRoomForStackExam(imageIds, { hasLabelmap: true });

  csToolsSegmentation.removeAllSegmentations();
  csToolsSegmentation.removeAllSegmentationRepresentations();

  const results = await streamStackImages(imageIds);

  // A newer exam load took over while the frames were loading (rapid
  // navigation); don't create a segmentation for this abandoned one.
  if (generation !== examLoadGeneration) {
    console.log("Skipping stale stack segmentation for", segmentationId);
    return;
  }

  // Create a segmentation of the same resolution as the source data for the CT volume
  const segImages =
    await imageLoader.createAndCacheDerivedLabelmapImages(imageIds);

  if (generation !== examLoadGeneration) {
    console.log("Skipping stale stack segmentation for", segmentationId);
    return;
  }

  csToolsSegmentation.addSegmentations([
    {
      segmentationId,
      representation: {
        // The type of segmentation
        type: csToolsEnums.SegmentationRepresentations.Labelmap,
        // The actual segmentation data, in the case of labelmap this is a
        // reference to the source volume of the segmentation.
        data: {
          imageIds: segImages.map((it) => it.imageId),
        },
      },
    },
  ]);

  // Signal that the segmentation now exists so the stack viewport can add (and
  // activate) its representation — mirrors loadVolumeAndSegmentation. Adding the
  // representation before this point would race ahead of the segmentation. We
  // use a stack-specific event (not "VolumeReallyLoaded") so a leftover volume
  // viewport listener can't react to it and add a representation to a gone
  // viewport (which renders null and throws).
  triggerEvent(eventTarget, "StackSegmentationReady", { segmentationId });
}

function parseSegMetadata(arrayBuffer) {
  const dicomDict = dcmjs.data.DicomMessage.readFile(arrayBuffer);
  const dataset = dcmjs.data.DicomMetaDictionary.naturalizeDataset(
    dicomDict.dict,
  );
  const segments = dataset.SegmentSequence;
  const frames = dataset.PerFrameFunctionalGroupsSequence;
  return { dataset, segments, frames };
}

function cielabToRGBA(color) {
  if (!color) {
    return [0, 0, 0, 255]; // Default to black if no color is provided
  }
  const [L, a, b] = color;
  return dcmjs.data.Colors.dicomlab2RGB([L, a, b]).map((val) =>
    Math.round(val * 255),
  );
}

export async function loadSEGSegmentation(
  arrayBuffer,
  referenceImageIds,
  segmentationId,
) {
  csToolsSegmentation.removeAllSegmentations();
  csToolsSegmentation.removeAllSegmentationRepresentations();

  // Parse the DICOM SEG metadata using adapterSEG
  let adapterRet;
  try {
    adapterRet = await withTimeout(
      Cornerstone3D.Segmentation.createFromDICOMSegBuffer(
        referenceImageIds,
        arrayBuffer,
        { metadataProvider: metaData },
      ),
      15000, // 15 seconds
      'createFromDICOMSegBuffer'
    );
  } catch (err) {
    // Surface a clean error to the user, and log its kind (not its contents)
    console.error("SEG load failed or timed out:", describeError(err));
    notify.imageError(messages.errors.segLoadError);

    // Return an empty segmentation object to avoid breaking the app
    return {
      segments: [],
      segmentationIds: [],
    };
  }


  const { labelMapImages } = adapterRet;

  const segmentList = listSegments(adapterRet.segMetadata.data);

  // Create a new segmentation object for each entry
  // in the labelMapImages
  const segmentationList = labelMapImages.map((labelMapImage, i) => {
    // Create a segmentation for each labelMapImage
    const newSegmentationId = `${segmentationId}-${i}`;
    csToolsSegmentation.addSegmentations([
      {
        segmentationId: newSegmentationId,
        representation: {
          type: csToolsEnums.SegmentationRepresentations.Labelmap,
          data: { imageIds: labelMapImage.map((image) => image.imageId) },
        },
        config: {
          segments: segmentList,
        },
      },
    ]);
    return newSegmentationId;
  });

  return {
    segments: segmentList,
    segmentationIds: segmentationList,
  };
}

// The SEG's segments as the Segments panel takes them, from what the SEG
// says of each (the reader's segMetadata.data, in either engine).
function listSegments(segMetadataData) {
  // Array.from, not map: Cornerstone 5 leaves a number no segment has (0, or
  // a gap in the numbering) out of its list altogether, and map passes over
  // what isn't there.
  return Array.from(segMetadataData, (seg, i) => {
    if (!seg) {
      // NOTE: This might not always be the case, but in testing
      // so far, DICOM SEG objects seem to have an empty segment
      // at the beginning. This code could fail if the empty segment
      // is somewhere else, not sure.
      //
      // skip is set so in the SegPanel we can skip rendering
      return {
        segmentIndex: i,
        label: `Empty Segment ${i}`,
        description: "Empty Segment",
        visible: false,
        skip: true, // will use this in SegPanel to skip rendering
      };
    }
    let segment = {
      segmentIndex: seg.SegmentNumber ?? i + 1,
      label: seg.SegmentLabel ?? `Segment ${i + 1}`,
      description: seg.SegmentDescription ?? "", // optional, unused?
      color: cielabToRGBA(seg.RecommendedDisplayCIELabValue),
      visible: true,
    };
    return segment;
  });
}

/**
 * loadSEGSegmentation with Mirabelle's own engine: the SEG is read into label
 * layers (engine/labels) over a volume that engine loaded, with no
 * Cornerstone. Each layer takes the place of one Cornerstone segmentation,
 * under the same id.
 *
 * @param {ArrayBuffer} arrayBuffer the SEG file
 * @param {object} volume the volume it is drawn over, every slice of it in
 * @param {string} segmentationId the ids' stem
 * @returns {{segments: object[], segmentationIds: string[]}} as
 *   loadSEGSegmentation gives them
 * @throws {ExamNotReadError} for a SEG that engine's reader doesn't take,
 *   which Cornerstone's may
 */
export function loadSEGSegmentationNatively(
  arrayBuffer,
  volume,
  segmentationId,
) {
  removeAllLabelLayers();
  let seg;
  try {
    seg = readSeg(arrayBuffer, volume);
  } catch (err) {
    // Not a dead end: the page says the Native renderer can't read the exam
    // and offers Cornerstone, whose reader takes more kinds of SEG. The
    // error's kind is logged, not its contents.
    console.error("SEG not read natively:", describeError(err));
    throw new ExamNotReadError(NOT_READ_REASONS.segmentation);
  }
  const segmentationIds = seg.layers.map((slices, i) => {
    const layerId = `${segmentationId}-${i}`;
    addLabelLayer(layerId, {
      volumeId: volume.volumeId,
      dimensions: volume.dimensions,
      slices,
    });
    return layerId;
  });
  return { segments: listSegments(seg.segments), segmentationIds };
}

/**
 * loadVolumeNatively as a Promise that resolves only when the volume is
 * fully loaded, as loadVolumeAsync does for Cornerstone.
 *
 * @param {Array<string>} imageIds
 * @param {string} volumeId
 * @returns {Promise<object>} the volume
 * @throws {ExamNotReadError} for an exam Mirabelle's own loader can't read
 */
export function loadVolumeNativelyAsync(imageIds, volumeId) {
  return new Promise((resolve, reject) => {
    let volume = null;
    let hasLoaded = false;
    loadVolumeNatively(imageIds, volumeId, () => {
      hasLoaded = true;
      if (volume) resolve(volume);
    })
      .then((created) => {
        volume = created;
        if (hasLoaded) resolve(volume);
      })
      .catch(reject);
  });
}

export async function getImageIdsFromIEC(iec) {
  let imageIds;
  try {
    imageIds = await createImageIdsAndCacheMetaData({
      StudyInstanceUID: `iec:${iec}`,
      SeriesInstanceUID: "any",
      wadoRsRoot: "/papi/v1/wadors",
    });
  } catch (error) {
    console.log(describeError(error));
    return;
  }

  return imageIds;
}

export function toAbsoluteURL(relative_url) {
  // There are a few functions in Cornerstone that expect an absolute URL
  // even when they really sould be able to accept a relative one.
  // This is a hacky way to generate an absolute URL from a relative

  let url = new URL(window.location);

  return url.origin + relative_url;
}

export async function getDicomDump(file_id) {
  const url = `/papi/v1/dump/${file_id}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new ApiError(messages.errors.loadDump, {
      status: response.status,
      url,
    });
  }
  return response.text();
}

export function get3dViewports(renderingEngine) {
  // return all the viewports that have a 3D volume type

  // Get all viewports from the rendering engine
  const viewports = renderingEngine.getViewports();

  // Find 3D viewports
  return viewports.find((viewport) => {
    return viewport.type === Enums.ViewportType.VOLUME_3D;
  });
}

export function fetchFileAsArrayBuffer(fileId) {
  // Fetch a file from the server and return it as an ArrayBuffer
  return fetch(`/papi/v1/files/${fileId}/data`).then((response) => {
    if (!response.ok) {
      throw new Error(`Failed to fetch file: ${response.statusText}`);
    }
    return response.arrayBuffer();
  });
}

/**
 * Converts IJK (index) coordinates to World (physical) coordinates
 * @param {Array} ijkCoords - Array of [i, j, k] coordinates
 * @param {Object} volume - Volume object containing dimensions, origin, spacing, and direction
 * @returns {Array} World coordinates [x, y, z] in physical space
 */
export function ijkToWorld(ijkCoords, volume) {
  const [i, j, k] = ijkCoords;
  const { origin, spacing, direction } = volume;

  // Convert the flat 9-element direction array to a 3x3 matrix
  const directionMatrix = [
    [direction[0], direction[1], direction[2]],
    [direction[3], direction[4], direction[5]],
    [direction[6], direction[7], direction[8]],
  ];

  // Scale by spacing first
  const scaledCoords = [i * spacing[0], j * spacing[1], k * spacing[2]];

  // Apply direction matrix transformation
  const worldCoords = [
    directionMatrix[0][0] * scaledCoords[0] +
      directionMatrix[0][1] * scaledCoords[1] +
      directionMatrix[0][2] * scaledCoords[2] +
      origin[0],
    directionMatrix[1][0] * scaledCoords[0] +
      directionMatrix[1][1] * scaledCoords[1] +
      directionMatrix[1][2] * scaledCoords[2] +
      origin[1],
    directionMatrix[2][0] * scaledCoords[0] +
      directionMatrix[2][1] * scaledCoords[1] +
      directionMatrix[2][2] * scaledCoords[2] +
      origin[2],
  ];

  return worldCoords;
}

/**
 * Converts World (physical) coordinates to IJK (index) coordinates
 * @param {Array} worldCoords - Array of [x, y, z] world coordinates
 * @param {Object} volume - Volume object containing dimensions, origin, spacing, and direction
 * @returns {Array} IJK coordinates [i, j, k] in index space
 */
export function worldToIjk(worldCoords, volume) {
  const [x, y, z] = worldCoords;
  const { origin, spacing, direction } = volume;

  // Convert the flat 9-element direction array to a 3x3 matrix
  const directionMatrix = [
    [direction[0], direction[1], direction[2]],
    [direction[3], direction[4], direction[5]],
    [direction[6], direction[7], direction[8]],
  ];

  // Subtract origin first
  const translatedCoords = [x - origin[0], y - origin[1], z - origin[2]];

  // Apply inverse direction matrix transformation
  // For orthogonal matrices, inverse = transpose
  const physicalCoords = [
    directionMatrix[0][0] * translatedCoords[0] +
      directionMatrix[1][0] * translatedCoords[1] +
      directionMatrix[2][0] * translatedCoords[2],
    directionMatrix[0][1] * translatedCoords[0] +
      directionMatrix[1][1] * translatedCoords[1] +
      directionMatrix[2][1] * translatedCoords[2],
    directionMatrix[0][2] * translatedCoords[0] +
      directionMatrix[1][2] * translatedCoords[1] +
      directionMatrix[2][2] * translatedCoords[2],
  ];

  // Scale by inverse spacing
  const ijkCoords = [
    physicalCoords[0] / spacing[0],
    physicalCoords[1] / spacing[1],
    physicalCoords[2] / spacing[2],
  ];

  return ijkCoords;
}

/**
 * Scans the exam on screen, slice by slice, as its images arrive.
 *
 * It only looks at what the viewer has already loaded and asks the server for
 * nothing, so it can't slow a download down or change what gets fetched. Pixels
 * go to a worker, one or two slices at a time, so the viewer stays smooth; headers
 * are quick and are read here. The pixels and everything found stay in this tab.
 */

import { cache, Enums, eventTarget, metaData } from "@cornerstonejs/core";
import { wadouri } from "@cornerstonejs/dicom-image-loader";

import { messages } from "@/lib/messages";

import { scanDicomHeader } from "./dicomHeaderRules";
import { findFaceZone, headFromBodyPart, sampleVolume } from "./headZone";
import { scanNiftiHeader } from "./nameFieldRules";
import {
  addHeaderFindings,
  addTextResult,
  areProjectionsChecked,
  clearFailedSlices,
  ensureExam,
  isFaceChecked,
  isFileScanned,
  isSliceFailed,
  isSliceScanned,
  markScanFailed,
  markSliceFailed,
  setExamFrames,
  setFaceResult,
  setImageSize,
  setProjectionFindings,
} from "./phiStore";
import {
  createProjections,
  cropPicture,
  pictureBoxToVoxels,
  viewPicture,
} from "./volumeProjections";

// Slices with the worker at once: one in hand and one ready, so it's never idle.
const MAX_IN_FLIGHT = 2;
// How often to look for newly arrived slices.
const BUSY_POLL_MS = 60;
const IDLE_POLL_MS = 300;
// Headers read per poll, so a long series never holds up a frame.
const MAX_HEADERS_PER_POLL = 16;
// Flattening a volume runs here, so it goes in short turns between frames.
const PROJECTION_TURN_MS = 6;
const PROJECTION_GAP_MS = 16;
// The flattened views are busier than a slice, so a hit needs to be surer.
const MIN_PROJECTION_SCORE = 0.8;
const LIKELY_PROJECTION_SCORE = 0.9;
const PROJECTION_ID_CELL = 32;

let worker = null;
let workerFailed = false;
let nextRequestId = 1;
const pendingRequests = new Map();
// The scan running now: there's one exam on screen at a time.
let running = null;

// With no worker, the pixel scan stops for the session and each exam says so;
// the headers can still be read.
function workerStopped() {
  workerFailed = true;
  worker = null;
  const waiting = [...pendingRequests.values()];
  pendingRequests.clear();
  waiting.forEach(({ onFailed }) => onFailed());
}

function isPending(examKey, imageId) {
  return [...pendingRequests.values()].some(
    (request) => request.examKey === examKey && request.imageId === imageId,
  );
}

function startWorker() {
  const started = new Worker(
    new URL("./burnedInText.worker.js", import.meta.url),
  );
  started.onmessage = ({ data: { id, boxes, error } }) => {
    const request = pendingRequests.get(id);
    pendingRequests.delete(id);
    if (!request) return;
    if (error) {
      console.warn("[phiScanner] a picture couldn't be scanned:", error);
      request.onFailed();
      return;
    }
    request.onBoxes(boxes);
  };
  started.onerror = (event) => {
    console.error("[phiScanner] the scan worker failed:", event.message);
    workerStopped();
  };
  return started;
}

function scanWorker() {
  if (!worker) worker = startWorker();
  return worker;
}

/**
 * Look for text in a picture, off the main thread.
 *
 * @param {object} picture
 * @param {ArrayLike<number>} picture.pixels handed over, so don't use it after
 * @param {number} picture.width
 * @param {number} picture.height
 * @param {number} [picture.samplesPerPixel]
 * @param {object} callbacks
 * @param {(boxes: object[]) => void} callbacks.onBoxes
 * @param {() => void} callbacks.onFailed
 * @param {object} [callbacks.tag] kept on the request, for isPending
 */
export function detectTextInWorker(
  { pixels, width, height, samplesPerPixel = 1 },
  { onBoxes, onFailed, tag },
) {
  if (workerFailed) {
    onFailed();
    return;
  }
  const id = nextRequestId;
  nextRequestId += 1;
  pendingRequests.set(id, { ...tag, onBoxes, onFailed });
  try {
    scanWorker().postMessage({ id, pixels, width, height, samplesPerPixel }, [
      pixels.buffer,
    ]);
  } catch (error) {
    console.error("[phiScanner] couldn't reach the scan worker", error);
    pendingRequests.delete(id);
    workerStopped();
    onFailed();
  }
}

// A copy goes to the worker: the viewer keeps using the original.
function sendSliceToWorker(examKey, imageId, image, onSettled) {
  const pixels = image.getPixelData();
  const count = image.rows * image.columns;
  const samplesPerPixel = count > 0 ? pixels.length / count : 0;
  if (!Number.isInteger(samplesPerPixel) || samplesPerPixel < 1) {
    throw new Error(`Unexpected pixel data: ${pixels.length} samples`);
  }
  detectTextInWorker(
    {
      pixels: pixels.slice(),
      width: image.columns,
      height: image.rows,
      samplesPerPixel,
    },
    {
      tag: { examKey, imageId },
      onBoxes: (boxes) => {
        addTextResult(examKey, imageId, boxes);
        onSettled();
      },
      onFailed: () => {
        markScanFailed(examKey);
        markSliceFailed(examKey, imageId);
        onSettled();
      },
    },
  );
}

function dicomDataSetOf(imageId, image) {
  if (image.data?.elements) return image.data;
  if (!imageId.startsWith("wadouri:")) return null;
  const { url } = wadouri.parseImageId(imageId);
  return wadouri.dataSetCacheManager.isLoaded(url)
    ? wadouri.dataSetCacheManager.get(url)
    : null;
}

function fileUrlOf(imageId) {
  return imageId.startsWith("wadouri:")
    ? wadouri.parseImageId(imageId).url
    : imageId.split("?")[0];
}

function scanHeaderOf(examKey, imageId, image) {
  const url = fileUrlOf(imageId);
  if (isFileScanned(examKey, url)) return false;
  const dataSet = dicomDataSetOf(imageId, image);
  if (dataSet) {
    addHeaderFindings(examKey, url, scanDicomHeader(dataSet));
    return true;
  }
  const nifti = metaData.get("niftiHeader", imageId);
  addHeaderFindings(examKey, url, scanNiftiHeader(nifti?.header));
  return true;
}

function faceFinding(zone, bodyPartSays) {
  if (zone) {
    return {
      id: "face:zone",
      source: "image",
      kind: "face",
      severity: bodyPartSays === "head" ? "likely" : "possible",
      title: messages.phi.face.title,
      detail: messages.phi.face.detail,
      voxelBox: zone.box,
    };
  }
  if (bodyPartSays === "head") {
    return {
      id: "face:bodypart",
      source: "image",
      kind: "face-note",
      severity: "possible",
      title: messages.phi.face.title,
      detail: messages.phi.face.bodyPartOnly,
    };
  }
  return null;
}

// Reads one slice's pixels, so sampling a volume never goes through a per-voxel
// lookup: it would be asked for almost a million values.
function volumeSampler(imageIds, width) {
  let loadedSlice = -1;
  let pixels = null;
  return (i, j, k) => {
    if (k !== loadedSlice) {
      loadedSlice = k;
      pixels = cache.getImage(imageIds[k])?.getPixelData?.() ?? null;
    }
    return pixels ? pixels[j * width + i] : 0;
  };
}

function lookForFace(examKey, volume, bodyPart) {
  const bodyPartSays = headFromBodyPart(bodyPart);
  if (bodyPartSays === "other") {
    setFaceResult(examKey, null);
    return;
  }
  const { dimensions, spacing, direction, imageIds } = volume;
  const grid = sampleVolume(volumeSampler(imageIds, dimensions[0]), dimensions);
  const zone = findFaceZone({ grid, dimensions, spacing, direction });
  setFaceResult(examKey, faceFinding(zone, bodyPartSays));
}

/**
 * Stop scanning `examKey`, when it leaves the screen.
 *
 * @param {string} examKey
 */
export function stopPhiScan(examKey) {
  if (running?.examKey !== examKey) return;
  running.stop();
  running = null;
}

/**
 * Scan an exam until it leaves the screen. A slice already scanned on an earlier
 * visit isn't scanned again. Called from an exam's load, once its frames are
 * known: that's the one place sure of which exam they belong to, because a
 * route's state still holds the previous exam's frames for a while after it
 * moves on.
 *
 * @param {string} examKey
 * @param {object} exam
 * @param {string[]} exam.imageIds
 * @param {string} [exam.volumeId] for a volume, so slices follow its order
 * @param {{shown: number, total: number}} [exam.frameCounts]
 * @param {string} [exam.bodyPart] the exam's Body Part Examined
 */
export function scanExamForPhi(
  examKey,
  { imageIds, volumeId, frameCounts, bodyPart },
) {
  running?.stop();
  ensureExam(examKey);
  const hidden = frameCounts ? frameCounts.total - frameCounts.shown : 0;
  running = {
    examKey,
    stop: startScan({ examKey, imageIds, volumeId, hidden, bodyPart }),
  };
}

function projectionFinding(view, picture, box, volume) {
  const { key } = view;
  const column = Math.round((box.x + box.width / 2) / PROJECTION_ID_CELL);
  const row = Math.round((box.y + box.height / 2) / PROJECTION_ID_CELL);
  const { view3d } = messages.phi;
  return {
    id: `view3d:${key}:${column}:${row}`,
    source: "view3d",
    kind: "projection-text",
    severity: box.score >= LIKELY_PROJECTION_SCORE ? "likely" : "possible",
    title: view3d.textTitle,
    detail: view3d.seenFrom[key],
    score: box.score,
    view: key,
    voxelBox: pictureBoxToVoxels(view, picture, box, volume.dimensions),
    crop: cropPicture(picture, box),
  };
}

// Runs the three flattened views past the detector. A view that can't be read is
// left out, and the worker's failure is reported on the exam.
function checkProjections(examKey, projections, volume) {
  const findings = [];
  let waiting = projections.views.length;
  const settled = () => {
    waiting -= 1;
    if (waiting === 0) setProjectionFindings(examKey, findings);
  };
  for (const view of projections.views) {
    const picture = viewPicture(view, volume.spacing);
    // The detector takes the pixels away, and the crops need them afterwards.
    const kept = { ...picture, pixels: picture.pixels.slice() };
    detectTextInWorker(picture, {
      onBoxes: (boxes) => {
        for (const box of boxes) {
          if (box.score >= MIN_PROJECTION_SCORE) {
            findings.push(projectionFinding(view, kept, box, volume));
          }
        }
        settled();
      },
      onFailed: () => {
        markScanFailed(examKey);
        settled();
      },
    });
  }
}

function startScan({ examKey, imageIds, volumeId, hidden, bodyPart }) {
  let stopped = false;
  let timer = null;
  let inFlight = 0;
  let orderedIds = imageIds;
  let orderKnown = !volumeId;
  // The slices still to be read. Shrinks to nothing, and then polling stops.
  let remaining = imageIds;
  // The flattening of a volume, once all its slices are in.
  let projection = null;

  // A volume sorts its slices by position, which decides where a mark goes.
  function adoptVolumeOrder() {
    if (orderKnown) return;
    const volume = cache.getVolume(volumeId);
    if (!volume?.imageIds) return;
    orderKnown = true;
    orderedIds = volume.imageIds;
    setExamFrames(examKey, { imageIds: orderedIds, hidden, isVolume: true });
  }

  const isSliceDone = (imageId) =>
    isSliceFailed(examKey, imageId) ||
    (isSliceScanned(examKey, imageId) &&
      isFileScanned(examKey, fileUrlOf(imageId)));

  function isScanFinished() {
    return (
      remaining.length === 0 &&
      orderKnown &&
      (!volumeId || (isFaceChecked(examKey) && areProjectionsChecked(examKey)))
    );
  }

  // Takes a short turn at flattening the volume. True while there's more to do,
  // so the next turn comes soon.
  function advanceProjections() {
    if (!volumeId || remaining.length > 0 || areProjectionsChecked(examKey)) {
      return false;
    }
    const volume = cache.getVolume(volumeId);
    if (!volume?.imageIds) return false;
    if (!projection) {
      projection = { builder: createProjections(volume), nextSlice: 0 };
    }
    const { builder } = projection;
    const sliceCount = volume.imageIds.length;
    const deadline = performance.now() + PROJECTION_TURN_MS;
    while (projection.nextSlice < sliceCount && performance.now() < deadline) {
      const k = projection.nextSlice;
      const pixels = cache.getImage(volume.imageIds[k])?.getPixelData?.();
      if (pixels) builder.addSlice(k, pixels);
      projection.nextSlice += 1;
    }
    if (projection.nextSlice < sliceCount) return true;
    if (!projection.sent) {
      projection.sent = true;
      checkProjections(examKey, builder, volume);
    }
    return false;
  }

  function finishVolumeChecks() {
    if (!volumeId || remaining.length > 0 || isFaceChecked(examKey)) return;
    const volume = cache.getVolume(volumeId);
    if (!volume?.imageIds) return;
    try {
      lookForFace(examKey, volume, bodyPart);
    } catch (error) {
      console.error("[phiScanner] the face check failed", error);
      setFaceResult(examKey, null);
    }
  }

  function trySendSlice(imageId, image) {
    if (workerFailed || inFlight >= MAX_IN_FLIGHT) return false;
    if (isSliceScanned(examKey, imageId) || isPending(examKey, imageId)) {
      return false;
    }
    inFlight += 1;
    sendSliceToWorker(examKey, imageId, image, () => {
      inFlight -= 1;
      schedule(0);
    });
    return true;
  }

  // One slice that can't be read shouldn't stop the scan of the rest.
  function readSlice(imageId, image, canReadHeader) {
    let readHeader = false;
    let sentPixels = false;
    try {
      setImageSize(examKey, { width: image.columns, height: image.rows });
      readHeader = canReadHeader && scanHeaderOf(examKey, imageId, image);
      sentPixels = trySendSlice(imageId, image);
    } catch (error) {
      console.error("[phiScanner] couldn't read a slice:", error);
      markSliceFailed(examKey, imageId);
    }
    return { readHeader, sentPixels };
  }

  // Looks over the slices that have arrived, and hands out as much as this round
  // can take. True if there was anything to do.
  function readArrivedSlices() {
    let headersLeft = MAX_HEADERS_PER_POLL;
    let didWork = false;
    for (const imageId of remaining) {
      if (headersLeft === 0 && (workerFailed || inFlight >= MAX_IN_FLIGHT)) {
        break;
      }
      const image = cache.getImage(imageId);
      if (!image?.getPixelData) continue;
      const { readHeader, sentPixels } = readSlice(
        imageId,
        image,
        headersLeft > 0,
      );
      if (readHeader) headersLeft -= 1;
      if (readHeader || sentPixels) didWork = true;
    }
    return didWork;
  }

  function poll() {
    timer = null;
    if (stopped) return;
    adoptVolumeOrder();
    const didWork = readArrivedSlices();
    remaining = remaining.filter((imageId) => !isSliceDone(imageId));
    finishVolumeChecks();
    const moreToFlatten = advanceProjections();
    if (isScanFinished()) return;
    if (moreToFlatten) schedule(PROJECTION_GAP_MS);
    else schedule(didWork ? BUSY_POLL_MS : IDLE_POLL_MS);
  }

  function schedule(delay) {
    if (stopped) return;
    if (timer !== null) {
      if (delay > 0) return;
      clearTimeout(timer);
    }
    timer = setTimeout(poll, delay);
  }

  const onImageLoadFailed = ({ detail }) => {
    if (orderedIds.includes(detail?.imageId)) {
      markSliceFailed(examKey, detail.imageId);
    }
  };
  eventTarget.addEventListener(
    Enums.Events.IMAGE_LOAD_FAILED,
    onImageLoadFailed,
  );

  clearFailedSlices(examKey);
  setExamFrames(examKey, { imageIds, hidden, isVolume: Boolean(volumeId) });
  if (workerFailed) markScanFailed(examKey);
  poll();

  return () => {
    stopped = true;
    clearTimeout(timer);
    eventTarget.removeEventListener(
      Enums.Events.IMAGE_LOAD_FAILED,
      onImageLoadFailed,
    );
  };
}

/**
 * Scans the exam on screen, slice by slice, as its images arrive.
 *
 * It only looks at what the viewer has already loaded and asks the server for
 * nothing, so it can't slow a download down or change what gets fetched. Pixels
 * go to a worker, one or two slices at a time, so the viewer stays smooth; headers
 * are quick and are read here. The pixels and everything found stay in this tab.
 */

import { dicomImageLoader } from "@/engine/cornerstoneLink";

// The exam's images, headers and announcements, from whichever engine loaded
// it: Cornerstone or Mirabelle's own (src/engine).
import { EVENTS, cache, dataSets, eventTarget, metaData } from "@/engine";
import { parseImageId } from "@/engine/dicom/imageId";

import { describeError } from "@/lib/describeError";
import { messages } from "@/lib/messages";

import { scanDicomHeader } from "./dicomHeaderRules";
import {
  evenedStack,
  findFaceZone,
  headFromBodyPart,
  sampleVolume,
} from "./headZone";
import { scanNiftiHeader } from "./nameFieldRules";
import {
  addHeaderFindings,
  addTextResult,
  areProjectionsChecked,
  unmarkSliceFailed,
  ensureExam,
  getPhiSnapshot,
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
  setTextKind,
  startExamLoad,
  subscribe,
} from "./phiStore";
import { shownRangeOf, takesSoftLooks } from "./shownRange";
import { softenedRound } from "./softLettering";
import { patchNumbers, strokePatchesIn } from "./stitchedLettering";
import { readTextKind } from "./textReading";
import {
  boxAroundObjects,
  hitsWorthFlagging,
  MIN_SURE_SIDEWAYS_VIEW_CHARACTERS,
  MIN_SURE_VIEW_CHARACTERS,
  objectsInOuterLayer,
  roundThingsInOuterLayer,
} from "./viewHits";
import {
  createProjections,
  cropPicture,
  paddedPicture,
  pictureBoxToVoxels,
  pictureTiles,
  reliefPicture,
  viewPicture,
  viewRayAt,
  withTallLettering,
} from "./volumeProjections";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { wadors } = dicomImageLoader;

// Slices with the worker at once: one in hand and one ready, so it's never idle.
const MAX_IN_FLIGHT = 2;
// Arrivals wake the scan as they happen. Polling is only for whatever that misses.
const BUSY_POLL_MS = 60;
const IDLE_POLL_MS = 1000;
// Headers read per poll, so a long series never holds up a frame.
const MAX_HEADERS_PER_POLL = 16;
// Flattening a volume runs here, so it goes in short turns between frames.
const PROJECTION_TURN_MS = 6;
const PROJECTION_GAP_MS = 16;
// A flattened view of a text-free volume has very few hits above this: 1 in 108 real
// volumes, and it's the same one at 0.8. Below it they multiply.
const MIN_PROJECTION_SCORE = 0.7;
const LIKELY_PROJECTION_SCORE = 0.9;
const PROJECTION_ID_CELL = 32;
const MAX_VIEW_READING_MS = 20000;
// The most text regions read on one exam. A region is read again when a later
// slice shows it better, and a series full of look-alikes has a hundred of them:
// past this the rest stay as they are, flagged and unread.
const MAX_REGION_READINGS = 200;
// How what only a soft-lettering look found has to read before it's text.
const SOFT_TEXT_READING = {
  minSureCharacters: 4,
  minSureSeveralWays: 4,
  minEverydayCharacters: 2,
  plainShapesCount: false,
};
// The picture a view's hit is on, when it isn't the view's brightest voxels.
const OUTER_LAYER = "outer";
const RELIEF_LAYER = "relief";
const STITCHED_LAYER = "stitched";
// How many patches of strokes are kept for the numbers readout, longest first.
const MAX_PATCHES_KEPT = 300;
// Two patches of strokes found at different density levels are the same
// lettering when one covers this share of the other.
const MIN_SAME_PLACE_SHARE = 0.3;

// What the stitched-lettering rule made of the last exam it saw, as numbers,
// for the readout (phiNumbers.js).
let lastStitchingFacts = null;

/** @returns {object | null} the last exam's patches of strokes, in numbers */
export function stitchingFactsOf(examKey) {
  return lastStitchingFacts?.examKey === examKey ? lastStitchingFacts : null;
}
// The detector shrinks a picture longer than this a side (MAX_SIDE in
// textShapes.js), and small lettering with it, so the relief picture is cut
// into tiles of this size, sharing enough that a label on a seam is whole in one.
const MAX_TILE_SIDE = 1024;
const TILE_OVERLAP = 256;
// The DICOM loader's event for a file's dataset coming and going. It isn't in
// Cornerstone's Enums.
const DATASET_CACHE_CHANGED = "datasetscachechanged";
// A made-up picture for a new worker. Real requests count up from 1, so its answer
// matches none of them and is dropped.
const WARM_UP_REQUEST_ID = 0;
const WARM_UP_SIZE = 256;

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
  started.onmessage = ({ data: { id, boxes, weakerBoxes, error } }) => {
    if (id === WARM_UP_REQUEST_ID) {
      if (error)
        console.warn("[phiScanner] the warm-up failed:", describeError(error));
      return;
    }
    const request = pendingRequests.get(id);
    pendingRequests.delete(id);
    if (!request) return;
    if (error) {
      console.warn(
        "[phiScanner] a picture couldn't be scanned:",
        describeError(error),
      );
      request.onFailed();
      return;
    }
    request.onBoxes(boxes, weakerBoxes);
  };
  started.onerror = (event) => {
    console.error("[phiScanner] the scan worker failed:", describeError(event));
    workerStopped();
  };
  return started;
}

function scanWorker() {
  if (!worker) worker = startWorker();
  return worker;
}

// Noise with a row of bright blocks, so every stage of the detector has work.
function warmUpPicture() {
  const pixels = new Int16Array(WARM_UP_SIZE * WARM_UP_SIZE);
  let seed = 1;
  for (let i = 0; i < pixels.length; i += 1) {
    seed = (Math.imul(seed, 1103515245) + 12345) | 0;
    pixels[i] = ((seed >>> 16) % 41) - 20;
  }
  for (let block = 0; block < 8; block += 1) {
    for (let y = 20; y < 30; y += 1) {
      for (let x = 20 + block * 9; x < 26 + block * 9; x += 1) {
        pixels[y * WARM_UP_SIZE + x] = 3000;
      }
    }
  }
  return pixels;
}

// A worker takes a moment to start, and its first picture most of a second more
// while the detector is compiled. Both are better spent before the first slice
// lands than after, so a new worker gets a made-up picture straight away.
function warmScanWorker() {
  if (workerFailed || worker) return;
  try {
    const pixels = warmUpPicture();
    scanWorker().postMessage(
      {
        id: WARM_UP_REQUEST_ID,
        pixels,
        width: WARM_UP_SIZE,
        height: WARM_UP_SIZE,
        withWeaker: true,
      },
      [pixels.buffer],
    );
  } catch (error) {
    console.error(
      "[phiScanner] couldn't start the scan worker",
      describeError(error),
    );
    workerStopped();
  }
}

/**
 * Look for text in a picture, off the main thread.
 *
 * @param {object} picture
 * @param {ArrayLike<number>} picture.pixels handed over, so don't use it after
 * @param {number} picture.width
 * @param {number} picture.height
 * @param {number} [picture.samplesPerPixel]
 * @param {boolean} [picture.isRendered] a 3D rendering rather than a slice
 * @param {boolean} [picture.withWeaker] also answer with what the detector turned
 *   down, for black-outs
 * @param {boolean} [picture.withSideways] look again with the picture turned a
 *   quarter each way, for text lying on its side. Not with `withWeaker`
 * @param {object} callbacks
 * @param {(boxes: object[], weakerBoxes?: object[]) => void} callbacks.onBoxes
 * @param {() => void} callbacks.onFailed
 * @param {object} [callbacks.tag] kept on the request, for isPending
 */
export function detectTextInWorker(
  {
    pixels,
    width,
    height,
    samplesPerPixel = 1,
    isRendered = false,
    withWeaker = false,
    withSideways = false,
    shownRange = null,
    withSoftLooks = false,
  },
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
    scanWorker().postMessage(
      {
        id,
        pixels,
        width,
        height,
        samplesPerPixel,
        isRendered,
        withWeaker,
        withSideways,
        shownRange,
        withSoftLooks,
      },
      [pixels.buffer],
    );
  } catch (error) {
    console.error(
      "[phiScanner] couldn't reach the scan worker",
      describeError(error),
    );
    pendingRequests.delete(id);
    workerStopped();
    onFailed();
  }
}

// A copy goes to the worker: the viewer keeps using the original. `looks` says
// how else the image is looked at, beyond its own range of values.
function sendSliceToWorker(
  examKey,
  imageId,
  image,
  looks,
  onSettled,
  onUnreadable,
) {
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
      withWeaker: true,
      ...looks,
    },
    {
      tag: { examKey, imageId },
      onBoxes: (boxes, weakerBoxes) => {
        addTextResult(examKey, imageId, boxes, weakerBoxes);
        onSettled();
      },
      onFailed: () => {
        markScanFailed(examKey);
        markSliceFailed(examKey, imageId);
        onUnreadable();
        onSettled();
      },
    },
  );
}

function dicomDataSetOf(imageId, image) {
  if (image.data?.elements) return image.data;
  if (!imageId.startsWith("wadouri:")) return null;
  return dataSets.get(parseImageId(imageId).url) ?? null;
}

function fileUrlOf(imageId) {
  return imageId.startsWith("wadouri:")
    ? parseImageId(imageId).url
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

// A file's header can be read before its pixels are decoded. If it can't be read
// yet, its slice tries again when it arrives, and says so if that fails too.
function scanDataSetHeader(examKey, url) {
  if (isFileScanned(examKey, url)) return;
  try {
    const dataSet = dataSets.get(url);
    addHeaderFindings(examKey, url, scanDicomHeader(dataSet));
  } catch (error) {
    console.warn(
      "[phiScanner] couldn't read a file's header yet:",
      describeError(error),
    );
  }
}

// A NIfTI's header comes with its image ids, before any of its slices.
function scanNiftiHeaderIfHere(examKey, imageId) {
  if (!imageId || imageId.startsWith("wadouri:")) return;
  const url = fileUrlOf(imageId);
  if (isFileScanned(examKey, url)) return;
  try {
    const header = metaData.get("niftiHeader", imageId)?.header;
    if (header) addHeaderFindings(examKey, url, scanNiftiHeader(header));
  } catch (error) {
    console.warn(
      "[phiScanner] couldn't read a file's header yet:",
      describeError(error),
    );
  }
}

// The header's body part is often wrong, so a skull or a face's own anatomy in the
// image outweighs one that rules a head out, and counts as much as one that says
// it's a head. A NIfTI says nothing of the body part, so a head-sized top could be
// anything: without the top of a head, a skull or a face's own anatomy, it gets a
// note, with no box.
function faceFinding(
  zone,
  bodyPartSays,
  { isNifti = false, isCt = false } = {},
) {
  const isHead =
    bodyPartSays === "head" || zone?.skullInView || zone?.faceInView;
  const isUnsure = isNifti && !isHead && !zone?.crownInView;
  // On CT the top of a head in view outweighs a header that rules one out too: a
  // head bent far forward can hide its skull and its face from the other checks.
  const isCrownOnCt = isCt && Boolean(zone?.crownInView);
  if (zone && isUnsure) {
    return {
      id: "face:bodypart",
      source: "image",
      kind: "face-note",
      severity: "possible",
      title: messages.phi.face.title,
      detail: messages.phi.face.niftiUnsure,
    };
  }
  if (zone && (isHead || bodyPartSays !== "other" || isCrownOnCt)) {
    return {
      id: "face:zone",
      source: "image",
      kind: "face",
      severity: isHead ? "likely" : "possible",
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

// NAC in a series' name: as a word of its own, or "non-AC", "no AC",
// "uncorrected".
const NAC_WORDING =
  /(?<![a-z])(?:nac|non[-_ ]?ac|no[-_ ]?ac|uncorrected)(?![a-z])/i;

// Whether a PET series says it's attenuation-corrected: not when its name says
// NAC; else when its Corrected Image (0028,0051) names ATTN, and not when that's
// there without it. Undefined when it can't be told. The DICOMweb metadata
// keeps every value of Corrected Image; the loader's own module for it would
// give only the first, so that one is read raw.
function attenuationCorrectedOf(imageId) {
  const name = metaData.get("generalSeriesModule", imageId)?.seriesDescription;
  if (typeof name === "string" && NAC_WORDING.test(name)) return false;
  let values;
  if (imageId?.startsWith("wadouri:")) {
    const corrected = metaData.get("petSeriesModule", imageId)?.correctedImage;
    values = typeof corrected === "string" ? corrected.split("\\") : [];
  } else if (imageId?.startsWith("wadors:")) {
    values = wadors.metaDataManager.get(imageId)?.["00280051"]?.Value ?? [];
  } else {
    return undefined;
  }
  const named = values.map((value) => String(value).trim().toUpperCase());
  if (!named.some(Boolean)) return undefined;
  return named.includes("ATTN");
}

// The volume's modality, or else its first image's. A NIfTI has none.
const modalityOf = ({ metadata, imageIds }) =>
  metadata?.Modality ??
  metaData.get("generalSeriesModule", imageIds[0])?.modality;

// Whether a volume's slices are in colour (three numbers a voxel): the
// Native renderer's volume says so, and Cornerstone's first image does.
const isColourVolume = (volume) =>
  Boolean(volume.isColour || cache.getImage(volume.imageIds[0])?.color);

// Looked for even when the header rules a head out: a skull in the image can
// overrule it. The skull check reads the slices again, more finely than the
// grid, and is left out when the header already says it's a head. The modality
// is the volume's, or else its first image's: a NIfTI has none, a DICOM series
// its own. A PET, or a volume with no modality whose field of view is a PET's, is
// searched a second time, and from its brain too when it isn't
// attenuation-corrected. A stack whose slices lie much closer than its pixels is
// read about a pixel apart (see evenedStack), and the box put back on its slices.
function lookForFace(examKey, volume, bodyPart) {
  const { dimensions, spacing, direction, imageIds } = volume;
  const modality = modalityOf(volume);
  const bodyPartSays = headFromBodyPart(bodyPart);
  const stack = evenedStack({ dimensions, spacing, direction, modality });
  const stackReader = () => {
    const readVoxel = volumeSampler(imageIds, dimensions[0]);
    return (i, j, k) => readVoxel(i, j, stack.sliceAt(k));
  };
  const grid = sampleVolume(stackReader(), stack.dimensions);
  const zone = findFaceZone({
    grid,
    dimensions: stack.dimensions,
    spacing: stack.spacing,
    direction,
    valueAt: stackReader(),
    lookForSkull: bodyPartSays !== "head",
    modality,
    attenuationCorrected:
      modality === "PT" ? attenuationCorrectedOf(imageIds[0]) : undefined,
  });
  setFaceResult(
    examKey,
    faceFinding(
      zone && { ...zone, box: stack.boxInVolume(zone.box) },
      bodyPartSays,
      {
        isNifti: examKey.startsWith("nifti:"),
        isCt: modality === "CT",
      },
    ),
  );
}

// Each text region on the exam on screen is read once, from its best slice, one
// at a time: the reader is slow next to the detector. By exam, the regions asked
// for already.
const readTextAsked = new Map();
let readingDone = Promise.resolve();

// Runs a reading once those before it are done. A reading that fails resolves to
// null, which never counts as a verdict.
function queueReading(read) {
  const reading = readingDone.then(read).catch((error) => {
    console.warn("[phiScanner] couldn't read text:", describeError(error));
    return null;
  });
  readingDone = reading;
  return reading;
}

// A view's hit, read with the longer word a view asks for. A reading that takes
// longer than this counts as none, so a stuck reader can't hold up the check of
// a view. The time runs from when the reading starts: the reader takes seconds
// to start up and reads one hit at a time, so the wait in the queue says
// nothing about the hit.
function readTextWithin(picture, box) {
  return queueReading(() => {
    let timer;
    const waited = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), MAX_VIEW_READING_MS);
    });
    const reading = readTextKind(picture, box, {
      minSureCharacters: MIN_SURE_VIEW_CHARACTERS,
      minSureSeveralWays: MIN_SURE_SIDEWAYS_VIEW_CHARACTERS,
      plainShapesCount: false,
    });
    return Promise.race([reading, waited]).finally(() => clearTimeout(timer));
  });
}

/**
 * What the reader makes of each hit on a picture, in the same order: see
 * readTextKind. null for one it couldn't get to.
 *
 * @param {{pixels: ArrayLike<number>, width: number, height: number,
 *   samplesPerPixel?: number}} picture as the detector had it
 * @param {object[]} boxes the detector's hits on it
 * @returns {Promise<(string | null)[]>} never rejects
 */
export function readKinds(picture, boxes) {
  return Promise.all(boxes.map((box) => readTextWithin(picture, box)));
}

// What only a soft-lettering look found is read with its glow taken out, as the
// look saw it, and has to read as a word of some length: on real anatomy with no
// text, about one such box in a thousand did.
function readSoftText(picture, box, radius) {
  const softened = softenedRound(picture, box, radius);
  return readTextKind(softened.picture, softened.box, SOFT_TEXT_READING);
}

async function readTextRegion(
  examKey,
  { readingKey, bestImageId, bestBox, softRadius },
) {
  const image = cache.getImage(bestImageId);
  const pixels = image?.getPixelData?.();
  const count = image ? image.rows * image.columns : 0;
  if (!pixels || count === 0) return;
  const picture = {
    pixels,
    width: image.columns,
    height: image.rows,
    samplesPerPixel: pixels.length / count,
  };
  const kind =
    softRadius === undefined
      ? await readTextKind(picture, bestBox)
      : await readSoftText(picture, bestBox, softRadius);
  if (kind) setTextKind(examKey, readingKey, kind);
}

function readNewTextRegions() {
  const { active, examKey, findings, textToRead = [] } = getPhiSnapshot();
  if (!active || !examKey) return;
  if (!readTextAsked.has(examKey)) readTextAsked.set(examKey, new Set());
  const asked = readTextAsked.get(examKey);
  const listed = findings
    .filter((finding) => finding.kind === "burned-in-text")
    // The row for the rest stands for regions of its own, each read like any other.
    .flatMap((finding) => finding.restRegions ?? [finding]);
  // What only a soft-lettering look found isn't listed until it's been read.
  const regions = [...listed, ...textToRead];
  for (const region of regions) {
    if (asked.size >= MAX_REGION_READINGS) return;
    if (
      !region.bestImageId ||
      !region.bestBox ||
      asked.has(region.readingKey)
    ) {
      continue;
    }
    asked.add(region.readingKey);
    queueReading(() => readTextRegion(examKey, region));
  }
}

subscribe(readNewTextRegions);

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
 * A route has started loading an exam. The check starts here too, before there's
 * anything to read: the chip says so from now on, and the worker is ready for the
 * first thing that arrives.
 *
 * @param {string} examKey
 */
export function beginPhiCheck(examKey) {
  running?.stop();
  running = null;
  startExamLoad(examKey);
  warmScanWorker();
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
 * @param {Promise<{volumeId?: string, bodyPart?: string} | null>} [exam.examFacts]
 *   in place of volumeId and bodyPart, for frames that got here before the
 *   details saying what they are. Null means these aren't the frames to show
 *   after all, and the route will start another scan.
 */
export function scanExamForPhi(
  examKey,
  { imageIds, volumeId, frameCounts, bodyPart, examFacts },
) {
  running?.stop();
  ensureExam(examKey);
  const hidden = frameCounts ? frameCounts.total - frameCounts.shown : 0;
  running = {
    examKey,
    stop: startScan({
      examKey,
      imageIds,
      hidden,
      examFacts: examFacts ?? { volumeId, bodyPart },
    }),
  };
}

function detailOfLayer(layer, key) {
  const { view3d } = messages.phi;
  if (layer === STITCHED_LAYER) return view3d.stitchedFrom[key];
  return (layer === RELIEF_LAYER ? view3d.raisedFrom : view3d.seenFrom)[key];
}

// `layer` is which picture of the view the hit is on, when it isn't its
// brightest voxels: OUTER_LAYER for what lies before the body, RELIEF_LAYER for
// what stands proud of the surface, STITCHED_LAYER for a patch of strokes
// found there without a character to go by (it has no score).
function projectionFinding(view, picture, box, volume, layer) {
  const { key } = view;
  const column = Math.round((box.x + box.width / 2) / PROJECTION_ID_CELL);
  const row = Math.round((box.y + box.height / 2) / PROJECTION_ID_CELL);
  // Stitching can score as high as print without being lettering at all.
  const isByShapeAlone = layer === RELIEF_LAYER || layer === STITCHED_LAYER;
  return {
    id: `view3d:${layer ? `${layer}:` : ""}${key}:${column}:${row}`,
    source: "view3d",
    kind: "projection-text",
    severity:
      !isByShapeAlone && box.score >= LIKELY_PROJECTION_SCORE
        ? "likely"
        : "possible",
    title:
      layer === STITCHED_LAYER
        ? messages.phi.view3d.stitchedTitle
        : messages.phi.view3d.textTitle,
    detail: detailOfLayer(layer, key),
    score: box.score ?? null,
    view: key,
    voxelBox: pictureBoxToVoxels(view, picture, box, volume.dimensions),
    crop: cropPicture(picture, box),
  };
}

// Both looks at a view's picture, as it is and padded (see paddedPicture), and
// what's worth reporting from them once they're in. `failed` says a look
// couldn't be had.
function detectInView(picture, kept, onDone) {
  const looks = [picture, paddedPicture(kept)].filter(Boolean);
  const found = [];
  let waiting = looks.length;
  let failed = false;
  const answered = () => {
    waiting -= 1;
    if (waiting > 0) return;
    onDone(withTallLettering(found[0] ?? [], found[1] ?? [], kept), failed);
  };
  looks.forEach((look, index) => {
    detectTextInWorker(
      { ...look, withSideways: true },
      {
        onBoxes: (boxes) => {
          found[index] = boxes.filter(
            (box) => box.score >= MIN_PROJECTION_SCORE,
          );
          answered();
        },
        onFailed: () => {
          failed = true;
          answered();
        },
      },
    );
  });
}

// The things worn or lying on the patient, as one flag for a look at them: a
// name patch, a label or an engraving on them isn't something a check can read.
function objectsFinding(view, picture, objects, volume) {
  const box = boxAroundObjects(view, picture, objects);
  const { objects: wording } = messages.phi;
  return {
    id: `object:${view.key}`,
    source: "view3d",
    kind: "object",
    severity: "possible",
    title: wording.title,
    detail: wording.detail(objects.length),
    view: view.key,
    voxelBox: pictureBoxToVoxels(view, picture, box, volume.dimensions),
    crop: cropPicture(picture, box),
  };
}

const middleOf = ({ min, max }) => (min + max) / 2;

// A patch of strokes as the readout tells of it, with the density level it
// was found at and where its middle is in the volume, so the readout can say
// which patches the 3D pane is showing.
function patchFacts(patch, view, dimensions) {
  const voxels = pictureBoxToVoxels(view, patch.relief, patch, dimensions);
  return {
    levelHu: patch.levelHu,
    ...patchNumbers(patch, patch.relief),
    voxelMiddle: [voxels.i, voxels.j, voxels.k].map(middleOf),
  };
}

function keepStitchingFacts(examKey, view, volume, levelsHu, patches) {
  const longestFirst = [...patches].sort((a, b) => b.inkMm - a.inkMm);
  lastStitchingFacts = {
    examKey,
    // The levels a relief could be drawn at: none on voxels too coarse for one.
    levelsHu,
    patchCount: patches.length,
    letteringCount: patches.filter((patch) => !patch.turnedDownBy).length,
    patches: longestFirst
      .slice(0, MAX_PATCHES_KEPT)
      .map((patch) => patchFacts(patch, view, volume.dimensions)),
  };
}

// The patches of strokes on one of the outer layer's lettering surfaces, each
// with the level it's from and the relief picture it's on.
function strokePatchesOn(outerLayer, volume, { levelHu, relief }) {
  const pitchMm = volume.spacing[outerLayer.across.axis] / relief.widen;
  const densestAt = (x, y) =>
    outerLayer.values[viewRayAt(outerLayer, relief, x, y)];
  return strokePatchesIn(relief, pitchMm, densestAt, levelHu).map((patch) => ({
    ...patch,
    levelHu,
    relief,
  }));
}

const areaOf = (box) => box.width * box.height;

// How much of the smaller of two boxes on a picture the other covers.
function shareOfSmaller(a, b) {
  const across = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const down = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (across <= 0 || down <= 0) return 0;
  return (across * down) / Math.min(areaOf(a), areaOf(b));
}

// Lettering that shows at more than one level is one finding: of the patches
// that share a place, the largest.
function largestAtEachPlace(patches) {
  const kept = [];
  for (const patch of [...patches].sort((a, b) => areaOf(b) - areaOf(a))) {
    const isRepeat = kept.some(
      (other) => shareOfSmaller(patch, other) >= MIN_SAME_PLACE_SHARE,
    );
    if (!isRepeat) kept.push(patch);
  }
  return kept;
}

// Lettering the detector has no separate character to find in: joined-up script
// that's stitched, or print standing proud. It shows as a patch of strokes on
// the relief of a surface taken where the lettering is denser than what it's on,
// which is a different density for thread than for print, so each level is
// looked at (stitchedLettering.js).
function stitchedFindings(examKey, outerLayer, volume) {
  const surfaces = outerLayer.letteringSurfaces
    .map(({ levelHu, fromCamera }) => ({
      levelHu,
      relief: reliefPicture(outerLayer, volume.spacing, fromCamera),
    }))
    .filter(({ relief }) => relief);
  const patches = surfaces.flatMap((surface) =>
    strokePatchesOn(outerLayer, volume, surface),
  );
  const levelsHu = surfaces.map(({ levelHu }) => levelHu);
  keepStitchingFacts(examKey, outerLayer, volume, levelsHu, patches);
  return largestAtEachPlace(
    patches.filter((patch) => patch.turnedDownBy === null),
  ).map((patch) =>
    projectionFinding(outerLayer, patch.relief, patch, volume, STITCHED_LAYER),
  );
}

const AXIS_NAMES = ["i", "j", "k"];

// How much of the smaller of two boxes in the volume the other covers, seen
// along `depthAxis`.
function shareSeenAlong(depthAxis, a, b) {
  const sides = AXIS_NAMES.filter((_, axis) => axis !== depthAxis);
  const lengthOf = (range) => range.max - range.min + 1;
  const shared = sides.map(
    (side) =>
      Math.min(a[side].max, b[side].max) -
      Math.max(a[side].min, b[side].min) +
      1,
  );
  if (shared.some((length) => length <= 0)) return 0;
  const areaOf = (box) => lengthOf(box[sides[0]]) * lengthOf(box[sides[1]]);
  return (shared[0] * shared[1]) / Math.min(areaOf(a), areaOf(b));
}

// Stitching the detector made out as text as well is one finding, the text's:
// that one was read or scored, so it says more.
function withoutStitchingFoundAsText(findings, outerLayer) {
  if (!outerLayer) return findings;
  const isStitched = (finding) =>
    finding.id.startsWith(`view3d:${STITCHED_LAYER}:`);
  const texts = findings.filter(
    (finding) =>
      finding.kind === "projection-text" &&
      finding.view === outerLayer.key &&
      !isStitched(finding),
  );
  const isFoundAsText = (stitched) =>
    texts.some(
      (text) =>
        shareSeenAlong(
          outerLayer.depth.axis,
          stitched.voxelBox,
          text.voxelBox,
        ) > 0.5,
    );
  return findings.filter(
    (finding) => !isStitched(finding) || !isFoundAsText(finding),
  );
}

// A hit found again in the next tile is one hit: the surer of the two stays.
function withoutRepeats(boxes) {
  const overlapOfSmaller = (a, b) => {
    const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const height =
      Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    if (width <= 0 || height <= 0) return 0;
    return (width * height) / Math.min(a.width * a.height, b.width * b.height);
  };
  const kept = [];
  for (const box of [...boxes].sort((a, b) => b.score - a.score)) {
    if (!kept.some((other) => overlapOfSmaller(box, other) > 0.5)) {
      kept.push(box);
    }
  }
  return kept;
}

// The relief picture is larger than the detector takes at full size, so it goes
// past in tiles, and each tile's hits are put back where they lie on it.
function detectInTiles(picture, onDone) {
  const tiles = pictureTiles(picture, MAX_TILE_SIDE, TILE_OVERLAP);
  const found = [];
  let waiting = tiles.length;
  let failed = false;
  const answered = () => {
    waiting -= 1;
    if (waiting === 0) onDone(withoutRepeats(found), failed);
  };
  for (const tile of tiles) {
    detectTextInWorker(
      {
        pixels: tile.pixels,
        width: tile.width,
        height: tile.height,
        withSideways: true,
      },
      {
        onBoxes: (boxes) => {
          for (const box of boxes) {
            if (box.score < MIN_PROJECTION_SCORE) continue;
            found.push({ ...box, x: box.x + tile.x, y: box.y + tile.y });
          }
          answered();
        },
        onFailed: () => {
          failed = true;
          answered();
        },
      },
    );
  }
}

// Runs the flattened views past the detector, and for a CT with fine voxels
// the relief of its outer layer too, where stitched lettering is looked for
// as well. A look that can't be had is left out, and the worker's failure is
// reported on the exam.
function checkProjections(examKey, projections, volume) {
  const outerLayer = projections.views.find((view) => view.isOuterLayer);
  const findings = outerLayer
    ? stitchedFindings(examKey, outerLayer, volume)
    : [];
  const relief = outerLayer ? reliefPicture(outerLayer, volume.spacing) : null;
  let waiting = projections.views.length + (relief ? 1 : 0);
  const settled = () => {
    waiting -= 1;
    if (waiting === 0) {
      setProjectionFindings(
        examKey,
        withoutStitchingFoundAsText(findings, outerLayer),
        volume.volumeId,
      );
    }
  };
  const worn = outerLayer
    ? {
        objects: objectsInOuterLayer(outerLayer, volume.spacing),
        roundThings: roundThingsInOuterLayer(outerLayer, volume.spacing),
      }
    : { objects: [], roundThings: [] };
  const flagHits = async (view, picture, boxes, failed, layer) => {
    // The front view looks the way the outer layer does, so what's worn is in
    // the same places on it.
    const wornInView = view.key === outerLayer?.key ? worn : undefined;
    const hits = await hitsWorthFlagging(
      view,
      picture,
      boxes,
      readKinds,
      wornInView,
    );
    for (const box of hits) {
      findings.push(projectionFinding(view, picture, box, volume, layer));
    }
    if (failed) markScanFailed(examKey);
    settled();
  };
  for (const view of projections.views) {
    const picture = viewPicture(view, volume.spacing);
    // The detector takes the pixels away, and the crops need them afterwards.
    const kept = { ...picture, pixels: picture.pixels.slice() };
    if (view.isOuterLayer && worn.objects.length > 0) {
      findings.push(objectsFinding(view, kept, worn.objects, volume));
    }
    const layer = view.isOuterLayer ? OUTER_LAYER : undefined;
    detectInView(picture, kept, (boxes, failed) =>
      flagHits(view, kept, boxes, failed, layer),
    );
  }
  if (relief) {
    detectInTiles(relief, (boxes, failed) =>
      flagHits(outerLayer, relief, boxes, failed, RELIEF_LAYER),
    );
  }
}

function startScan({ examKey, imageIds, hidden, examFacts }) {
  let stopped = false;
  let timer = null;
  let isDueNow = false;
  let inFlight = 0;
  const wantedIds = new Set(imageIds);
  const wantedFiles = new Set(imageIds.map(fileUrlOf));
  let orderedIds = imageIds;
  // Unknown until learnExamFacts. The volume checks wait for it, and so does the
  // end of the scan.
  let volumeId;
  let bodyPart;
  let orderKnown = false;
  // The slices still to be read, or to arrive. Polling stops once it's only those
  // that came but can't be read.
  let remaining = imageIds;
  const unreadable = new Set();
  // The flattening of a volume, once all its slices are in.
  let projection = null;

  // Until now slices could be read, but the exam's record keeps what it had: these
  // may not be the frames it shows, since a SEG shows its base series'.
  function learnExamFacts(facts) {
    if (stopped || !facts) return;
    // An exam with no images, one never masked say, has no volume to wait for.
    volumeId = imageIds.length > 0 ? facts.volumeId : undefined;
    bodyPart = facts.bodyPart;
    orderKnown = !volumeId;
    setExamFrames(examKey, {
      imageIds,
      hidden,
      isVolume: Boolean(volumeId),
      volumeId: volumeId ?? null,
    });
    // A volume cached on an earlier visit has its own order already. Taking it
    // before anything redraws keeps flags off the frame list's slices. One made
    // of other slices, an earlier mask's say, may be on its way out: the route
    // replaces it, so the next poll takes whatever's there then.
    if (isVolumeOfTheseSlicesCached()) adoptVolumeOrder();
    schedule(0);
  }

  function isVolumeOfTheseSlicesCached() {
    const cachedIds = volumeId ? cache.getVolume(volumeId)?.imageIds : null;
    return (
      cachedIds?.length === imageIds.length &&
      cachedIds.every((imageId) => wantedIds.has(imageId))
    );
  }

  // A volume sorts its slices by position, which decides where a mark goes.
  function adoptVolumeOrder() {
    if (orderKnown || !volumeId) return;
    const volume = cache.getVolume(volumeId);
    if (!volume?.imageIds) return;
    orderKnown = true;
    orderedIds = volume.imageIds;
    setExamFrames(examKey, {
      imageIds: orderedIds,
      hidden,
      isVolume: true,
      volumeId,
    });
  }

  const isSliceDone = (imageId) =>
    isSliceScanned(examKey, imageId) &&
    isFileScanned(examKey, fileUrlOf(imageId));

  // A failed slice can still arrive later, say on a retry, but nothing waits for it.
  const hasSlicesToWaitFor = () =>
    remaining.some((imageId) => !isSliceFailed(examKey, imageId));

  // A slice still on its way: neither here, nor read already, nor failed.
  const isStillToCome = (imageId) =>
    wantedIds.has(imageId) &&
    !isSliceFailed(examKey, imageId) &&
    !isSliceDone(imageId) &&
    !cache.getImage(imageId)?.getPixelData;

  // The volume checks need the voxels, not the text scan, so they don't wait
  // for it: only for every slice to be here.
  const hasSlicesToArrive = () => remaining.some(isStillToCome);

  function isScanFinished() {
    return (
      !hasSlicesToWaitFor() &&
      orderKnown &&
      (!volumeId || (isFaceChecked(examKey) && areProjectionsChecked(examKey)))
    );
  }

  // Takes a short turn at flattening the volume, slice by slice in its order, as
  // far as the slices have come: it keeps up while they stream in. True while
  // there's more it can do now, so the next turn comes soon.
  function advanceProjections() {
    if (!volumeId || areProjectionsChecked(examKey)) return false;
    const volume = cache.getVolume(volumeId);
    if (!volume?.imageIds) return false;
    // Nothing to flatten in a colour volume: these views are made of one
    // value a voxel. Its slices are still read for text, each as a picture.
    if (isColourVolume(volume)) {
      setProjectionFindings(examKey, [], volume.volumeId);
      return false;
    }
    if (!projection) {
      projection = {
        builder: createProjections(volume, {
          withOuterLayer: modalityOf(volume) === "CT",
        }),
        nextSlice: 0,
      };
    }
    const { builder } = projection;
    const sliceCount = volume.imageIds.length;
    const deadline = performance.now() + PROJECTION_TURN_MS;
    while (projection.nextSlice < sliceCount && performance.now() < deadline) {
      const k = projection.nextSlice;
      const imageId = volume.imageIds[k];
      const pixels = cache.getImage(imageId)?.getPixelData?.();
      // Carried on from here once it's come.
      if (!pixels && isStillToCome(imageId)) return false;
      if (pixels) builder.addSlice(k, pixels);
      projection.nextSlice += 1;
    }
    if (projection.nextSlice < sliceCount) return true;
    // A coronal stack's outer layer is made now, with every slice in.
    if (!builder.finish(deadline)) return true;
    if (!projection.sent) {
      projection.sent = true;
      checkProjections(examKey, builder, volume);
    }
    return false;
  }

  function finishVolumeChecks() {
    if (!volumeId || hasSlicesToArrive() || isFaceChecked(examKey)) return;
    const volume = cache.getVolume(volumeId);
    if (!volume?.imageIds) return;
    // The face check reads a surface out of one value a voxel, too.
    if (isColourVolume(volume)) {
      setFaceResult(examKey, null);
      return;
    }
    try {
      lookForFace(examKey, volume, bodyPart);
    } catch (error) {
      console.error("[phiScanner] the face check failed", describeError(error));
      setFaceResult(examKey, null);
    }
  }

  function trySendSlice(imageId, image) {
    if (inFlight >= MAX_IN_FLIGHT) return false;
    if (isSliceScanned(examKey, imageId) || isPending(examKey, imageId)) {
      return false;
    }
    inFlight += 1;
    try {
      sendSliceToWorker(
        examKey,
        imageId,
        image,
        {
          shownRange: shownRangeOf(image, imageId, imageIds.length),
          withSoftLooks: takesSoftLooks(image, imageIds.length),
        },
        () => {
          inFlight -= 1;
          schedule(0);
        },
        () => unreadable.add(imageId),
      );
    } catch (error) {
      inFlight -= 1;
      throw error;
    }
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
      console.error(
        "[phiScanner] couldn't read a slice:",
        describeError(error),
      );
      markSliceFailed(examKey, imageId);
      unreadable.add(imageId);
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
      if (!image?.getPixelData || unreadable.has(imageId)) continue;
      unmarkSliceFailed(examKey, imageId);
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
    clearTimeout(timer);
    timer = null;
    if (stopped) return;
    adoptVolumeOrder();
    const didWork = readArrivedSlices();
    remaining = remaining.filter((imageId) => !isSliceDone(imageId));
    finishVolumeChecks();
    const moreToFlatten = advanceProjections();
    const canStillArrive = remaining.some((id) => !unreadable.has(id));
    if (isScanFinished() && !canStillArrive) return;
    if (moreToFlatten) schedule(PROJECTION_GAP_MS);
    else schedule(didWork ? BUSY_POLL_MS : IDLE_POLL_MS);
  }

  function schedule(delay) {
    if (stopped) return;
    if (timer !== null) {
      if (delay > 0 || isDueNow) return;
      clearTimeout(timer);
    }
    isDueNow = delay === 0;
    timer = setTimeout(poll, delay);
  }

  // A slice in the cache goes straight to the worker if it has room. If it hasn't,
  // the scan wakes again when the worker hands a slice back.
  const onImageCached = ({ detail }) => {
    if (inFlight < MAX_IN_FLIGHT && wantedIds.has(detail?.image?.imageId)) {
      schedule(0);
    }
  };

  const onDataSetCacheChanged = ({ detail }) => {
    if (detail?.action === "loaded" && wantedFiles.has(detail.uri)) {
      scanDataSetHeader(examKey, detail.uri);
    }
  };

  const onImageLoadFailed = ({ detail }) => {
    if (orderedIds.includes(detail?.imageId)) {
      markSliceFailed(examKey, detail.imageId);
      schedule(0);
    }
  };
  eventTarget.addEventListener(DATASET_CACHE_CHANGED, onDataSetCacheChanged);
  eventTarget.addEventListener(EVENTS.IMAGE_CACHE_IMAGE_ADDED, onImageCached);
  eventTarget.addEventListener(EVENTS.IMAGE_LOAD_FAILED, onImageLoadFailed);

  // The route reports details that fail: the exam didn't load. Only the error's
  // kind is logged: the server's reply it carries can hold PHI.
  Promise.resolve(examFacts).then(learnExamFacts, (error) => {
    console.warn(
      "[phiScanner] the exam's details didn't arrive:",
      error?.name,
      error?.status,
    );
  });
  if (workerFailed) markScanFailed(examKey);
  scanNiftiHeaderIfHere(examKey, imageIds[0]);
  poll();

  return () => {
    stopped = true;
    clearTimeout(timer);
    eventTarget.removeEventListener(
      DATASET_CACHE_CHANGED,
      onDataSetCacheChanged,
    );
    eventTarget.removeEventListener(
      EVENTS.IMAGE_CACHE_IMAGE_ADDED,
      onImageCached,
    );
    eventTarget.removeEventListener(
      EVENTS.IMAGE_LOAD_FAILED,
      onImageLoadFailed,
    );
  };
}

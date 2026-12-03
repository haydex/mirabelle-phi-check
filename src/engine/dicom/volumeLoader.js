/**
 * Loads a DICOM volume without Cornerstone: downloads its files, reads them
 * (dicomFile.js) and builds the volume, announcing each slice as it arrives
 * so the panes can show it filling in.
 *
 * Like Cornerstone, it first fetches the first, middle and last slice: those
 * three say where the volume lies and what its values are. The volume exists
 * from then on, and the rest of its slices stream into it.
 *
 * A series usually keeps one slice a file. Some keep every slice as a frame
 * of one file (an "enhanced" CT or MR, a nuclear medicine scan): such a file
 * is downloaded once and its frames read from it, each placed and scaled by
 * its own frame's facts (frameDataSet.js).
 */
import { EVENTS, announce } from "../events";
import { isMadeImage, madeImageMetadata } from "../madeImages";
import { extraMetadata } from "../metadataStore";
import { isNiftiImageId, niftiMetadata } from "../nifti/niftiGeometry";
import {
  getHeader,
  getImage,
  getVolume,
  headerReader,
  heldVolumes,
  putHeader,
  putImage,
  putVolume,
  removeHeader,
  removeImage,
  removeVolume,
} from "../nativeStore";
import { createNativeVolume } from "../volume/nativeVolume";
import {
  NoVolumeGeometryError,
  volumeGeometryOf,
} from "../volume/volumeGeometry";
import { frameValues, isColour } from "./colour";
import {
  UNREADABLE_REASONS,
  UnreadableDicomError,
  headerOnly,
  parseDicomFile,
  pixelFactsOf,
  unreadableReason,
} from "./dicomFile";
import { metadataOf } from "./dicomMetadata";
import { isSameImageList, parseImageId } from "./imageId";
import { createNativeImage, scalingOf, volumeDataType } from "./nativeImage";

// As many files as a browser fetches from one place at a time.
const FILES_AT_ONCE = 6;
// As many slices of one file as there are decoders to read them.
const SLICES_AT_ONCE = 4;

export const NOT_READ_REASONS = Object.freeze({
  noGeometry: "no slice positions",
  mixedColour: "some slices in colour and others not",
  mixedSizes: "slices of different sizes",
  segmentation: "a segmentation of a kind its reader doesn't take",
});

/**
 * An exam Mirabelle's own loader can't read. `reason` is a fixed phrase
 * (NOT_READ_REASONS, or dicomFile's UNREADABLE_REASONS), never anything
 * from the files.
 */
export class ExamNotReadError extends Error {
  constructor(reason) {
    super(`Exam not read by Mirabelle's own loader: ${reason}`);
    this.name = "ExamNotReadError";
    this.reason = reason;
  }
}

// The files are read, but don't make one volume. Each image can still be
// shown by itself.
const NOT_ONE_VOLUME = new Set([
  NOT_READ_REASONS.noGeometry,
  NOT_READ_REASONS.mixedColour,
  NOT_READ_REASONS.mixedSizes,
]);

/**
 * Whether a volume's load failed because the exam's images don't make one
 * volume: a page that only shows the exam can show it as a stack instead.
 */
export const isNotOneVolume = (error) =>
  error instanceof ExamNotReadError && NOT_ONE_VOLUME.has(error.reason);

// Cornerstone's decoders and its segmentation reader are other code than
// Mirabelle's, so they may get past these. Nothing else on either list is
// something it reads: it has no decoder Mirabelle lacks, and no volume
// without slice positions.
const CORNERSTONE_MAY_READ = new Set([
  UNREADABLE_REASONS.notDecoded,
  UNREADABLE_REASONS.pixelFormat,
  NOT_READ_REASONS.segmentation,
]);

/** Whether Cornerstone may read an exam refused for this reason. */
export const cornerstoneMayRead = (reason) => CORNERSTONE_MAY_READ.has(reason);

/** A file that couldn't be downloaded. Carries the reply's status only. */
export class FileDownloadError extends Error {
  constructor(status) {
    super(`A file of the exam couldn't be downloaded (${status})`);
    this.name = "FileDownloadError";
    this.status = status;
  }
}

// Runs a file's download. The app puts its own queue here, which holds the
// downloads of an exam the curator has left (lib/examDownloads).
let queued = (url, download) => download();

/**
 * Send every file download through a queue of the app's.
 *
 * @param {(url: string, download: () => Promise<Uint8Array>) =>
 *   Promise<Uint8Array>} queue Runs `download` when it is the file's turn,
 *   and settles as it does.
 */
export function setDownloadQueue(queue) {
  queued = queue;
}

async function downloadFile(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new FileDownloadError(response.status);
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * A DICOM file's bytes, downloaded in its turn in the app's queue.
 * @throws {FileDownloadError}
 */
export const downloadDicomFile = (url, signal) =>
  queued(url, () => downloadFile(url, signal));

async function fetchDataSet(url, signal) {
  const dataSet = await parseDicomFile(await downloadDicomFile(url, signal));
  putHeader(url, dataSet);
  return dataSet;
}

/**
 * An image's facts by Cornerstone's module names, from what Mirabelle's own
 * engine knows of it: what the app has set for it, else what made it says
 * (an image the app made, madeImages.js), else its NIfTI file's header, else
 * its DICOM file's, once that has arrived.
 */
export function nativeMetadata(type, imageId) {
  const extra = extraMetadata(type, imageId);
  if (extra !== undefined) return extra;
  if (isMadeImage(imageId)) return madeImageMetadata(type, imageId);
  if (isNiftiImageId(imageId)) return niftiMetadata(type, imageId);
  const { url, frame } = parseImageId(imageId);
  const dataSet = getHeader(url);
  return dataSet ? metadataOf(type, dataSet, frame) : undefined;
}

// What the series says of itself, under the names Cornerstone keeps on a
// volume. `frame` is the frame its first slice is, in a file of many.
function seriesFactsOf(dataSet, frame) {
  const pixel = metadataOf("imagePixelModule", dataSet, frame);
  const plane = metadataOf("imagePlaneModule", dataSet, frame);
  const series = metadataOf("generalSeriesModule", dataSet, frame);
  const window = metadataOf("voiLutModule", dataSet, frame);
  const widths = window.windowWidth ?? [undefined];
  return {
    BitsAllocated: pixel.bitsAllocated,
    BitsStored: pixel.bitsStored,
    SamplesPerPixel: pixel.samplesPerPixel,
    HighBit: pixel.highBit,
    PhotometricInterpretation: pixel.photometricInterpretation,
    PixelRepresentation: pixel.pixelRepresentation,
    Modality: series.modality,
    ImageOrientationPatient: plane.imageOrientationPatient,
    PixelSpacing: plane.pixelSpacing,
    FrameOfReferenceUID: plane.frameOfReferenceUID,
    Columns: plane.columns,
    Rows: plane.rows,
    voiLut: widths.map((windowWidth, index) => ({
      windowWidth,
      windowCenter: window.windowCenter?.[index],
    })),
    VOILUTFunction: window.voiLUTFunction,
    SeriesInstanceUID: series.seriesInstanceUID,
  };
}

const urlOf = (imageId) => parseImageId(imageId).url;

// Slices by the file each is in, files in the order they are first named:
// one slice a file for most series, every slice in one file for some.
function slicesByFile(imageIds) {
  const files = new Map();
  imageIds.forEach((imageId) => {
    const url = urlOf(imageId);
    if (!files.has(url)) files.set(url, []);
    files.get(url).push(imageId);
  });
  return [...files];
}

// A file's pixel bytes are let go once the slices wanted of it are read:
// from then on only its header is kept, unless the volume has gone.
function keepHeaderOnly(volume, url, dataSet) {
  if (getVolume(volume.volumeId) !== volume) return;
  putHeader(url, headerOnly(dataSet));
}

// Reads one slice out of its file into the volume. A compressed slice takes
// a moment to decode: one of a volume let go meanwhile is dropped.
async function addSlice(volume, imageId, dataSet, signal) {
  const { url, frame } = parseImageId(imageId);
  const { rows, columns } = pixelFactsOf(dataSet);
  const [volumeColumns, volumeRows] = volume.dimensions;
  if (rows !== volumeRows || columns !== volumeColumns) {
    throw new UnreadableDicomError(NOT_READ_REASONS.mixedSizes);
  }
  // Greys as the file stores them, colours as red, green and blue.
  const stored = await frameValues(dataSet, frame, { signal });
  if (signal?.aborted || getVolume(volume.volumeId) !== volume) return;
  putImage(
    createNativeImage({
      imageId,
      dataSet,
      stored,
      dataType: volume.dataType,
      header: headerReader(url),
    }),
  );
  volume.framesProcessed += 1;
  announce(EVENTS.IMAGE_VOLUME_MODIFIED, {
    volumeId: volume.volumeId,
    imageId,
    framesProcessed: volume.framesProcessed,
    numberOfFrames: volume.imageIds.length,
  });
}

function finishLoading(volume) {
  volume.loadStatus.loading = false;
  volume.loadStatus.loaded = true;
  announce(EVENTS.IMAGE_VOLUME_LOADING_COMPLETED, {
    volumeId: volume.volumeId,
    framesFailed: volume.framesFailed,
  });
  const callbacks = volume.loadCallbacks.splice(0);
  callbacks.forEach((callback) => callback());
}

// One bad slice leaves a gap, not a failed exam. Only the kind of error is
// noted: a reply or a file can hold patient details.
function leaveOut(volume, imageId, error) {
  volume.framesFailed += 1;
  console.warn("[engine] a slice didn't load:", error?.name, error?.status);
  announce(EVENTS.IMAGE_LOAD_FAILED, { imageId });
}

// The file itself, downloaded once however many slices it holds: the one
// kept in hand from placing the volume, if it is that file.
async function fileOfSlices(volume, url, signal) {
  const inHand = volume.filesInHand?.get(url);
  volume.filesInHand?.delete(url);
  return inHand ?? fetchDataSet(url, signal);
}

// Reads one file's slices into the volume, a few at a time (compressed ones
// take a moment each), then lets the file's pixel bytes go.
async function fetchSlicesOfFile(volume, [url, imageIds], signal) {
  let dataSet;
  try {
    dataSet = await fileOfSlices(volume, url, signal);
  } catch (error) {
    if (!signal.aborted) {
      imageIds.forEach((imageId) => leaveOut(volume, imageId, error));
    }
    return;
  }
  try {
    for (let from = 0; from < imageIds.length; from += SLICES_AT_ONCE) {
      if (signal.aborted) return;
      const few = imageIds.slice(from, from + SLICES_AT_ONCE);
      await Promise.all(
        few.map((imageId) =>
          addSlice(volume, imageId, dataSet, signal).catch((error) => {
            if (!signal.aborted) leaveOut(volume, imageId, error);
          }),
        ),
      );
    }
  } finally {
    keepHeaderOnly(volume, url, dataSet);
  }
}

// Fetches every slice not here yet, a few files at a time.
async function streamMissingSlices(volume) {
  const controller = new AbortController();
  volume.cancelLoading = () => {
    volume.loadStatus.loading = false;
    volume.loadStatus.cancelled = true;
    controller.abort();
  };
  volume.loadStatus.loading = true;
  volume.loadStatus.cancelled = false;
  volume.framesFailed = 0;

  const missing = volume.imageIds.filter((imageId) => !getImage(imageId));
  // Counted from what is here: slices can be in from an earlier visit, or
  // from the same series opened at another Decimate.
  volume.framesProcessed = volume.imageIds.length - missing.length;
  const waiting = slicesByFile(missing);
  const fetchNext = async () => {
    while (waiting.length > 0 && !controller.signal.aborted) {
      await fetchSlicesOfFile(volume, waiting.shift(), controller.signal);
    }
  };
  await Promise.all(Array.from({ length: FILES_AT_ONCE }, fetchNext));
  if (!controller.signal.aborted) finishLoading(volume);
}

// Whether the volume is in colour: every one of its files, or none. Its
// slices are then kept as red, green and blue for each voxel (dicom/colour).
function isColourVolume(wholeFiles) {
  const inColour = wholeFiles.filter((dataSet) =>
    isColour(pixelFactsOf(dataSet)),
  );
  const isMixed = inColour.length > 0 && inColour.length < wholeFiles.length;
  if (isMixed) throw new ExamNotReadError(NOT_READ_REASONS.mixedColour);
  return inColour.length > 0;
}

// The first, middle and last slice, each once.
function placingSlices(imageIds) {
  const picks = [0, Math.floor(imageIds.length / 2), imageIds.length - 1];
  return [...new Set(picks)].map((index) => imageIds[index]);
}

// Once the volume's first slices are read, a file that placed it is kept in
// hand if more of the volume's slices are in it (a file of many frames), so
// it isn't downloaded a second time for them. Any other has given all it
// had, and keeps its header only.
function keepFilesWithMoreSlices(volume, files) {
  volume.filesInHand = new Map();
  for (const [url, dataSet] of files) {
    const hasMore = volume.imageIds.some(
      (imageId) => urlOf(imageId) === url && !getImage(imageId),
    );
    if (hasMore) volume.filesInHand.set(url, dataSet);
    else keepHeaderOnly(volume, url, dataSet);
  }
}

// Builds the volume from the files that place it: `files` is each of them
// by its address, whole. Throws for an exam this loader can't read.
async function volumeFromPlacingFiles(volumeId, imageIds, placing, files) {
  const wholeFiles = [...files.values()];
  const unreadable = wholeFiles.map(unreadableReason).find(Boolean);
  if (unreadable) throw new ExamNotReadError(unreadable);
  const inColour = isColourVolume(wholeFiles);
  // Each placing slice's file, and which of its frames the slice is.
  const dataSets = placing.map((imageId) => files.get(urlOf(imageId)));
  const frames = placing.map((imageId) => parseImageId(imageId).frame);
  const scalings = dataSets.map((dataSet, index) =>
    scalingOf(dataSet, frames[index]),
  );

  let geometry;
  try {
    geometry = volumeGeometryOf(imageIds, (imageId) =>
      nativeMetadata("imagePlaneModule", imageId),
    );
  } catch (error) {
    if (error instanceof NoVolumeGeometryError) {
      throw new ExamNotReadError(NOT_READ_REASONS.noGeometry);
    }
    throw error;
  }

  const volume = createNativeVolume({
    volumeId,
    ...geometry,
    // Colours are kept as bytes, whatever the file's samples are.
    dataType: inColour ? "Uint8Array" : volumeDataType(dataSets[0], scalings),
    metadata: seriesFactsOf(dataSets[0], frames[0]),
    isColour: inColour,
  });
  volume.loadCallbacks = [];
  // Marked as loading while its first slices are read (compressed ones take
  // a moment), so a second call for the same volume meanwhile doesn't start
  // fetching the rest beside this one.
  volume.loadStatus.loading = true;
  putVolume(volume);
  // Read before the volume is handed over, so a slice that can't be read
  // (or decoded) says so for the whole exam.
  await Promise.all(
    placing.map((imageId, index) => addSlice(volume, imageId, dataSets[index])),
  );
  keepFilesWithMoreSlices(volume, files);
  volume.loadStatus.loading = false;
  return volume;
}

// Lets go of files fetched for a volume that wasn't made after all, unless
// a volume that is held reads them too.
function dropFilesOf(imageIds) {
  const stillRead = new Set(heldVolumes().flatMap((other) => other.imageIds));
  imageIds
    .filter((imageId) => !stillRead.has(imageId))
    .forEach((imageId) => removeHeader(parseImageId(imageId).url));
}

async function createVolume(volumeId, imageIds) {
  const placing = placingSlices(imageIds);
  // Each file is kept as it arrives, so a failure after that must let go of
  // them: Cornerstone, which may read the exam instead, fetches its own.
  try {
    // The files the placing slices are in, each fetched once: in a file of
    // many frames all three are the same file.
    const urls = [...new Set(placing.map(urlOf))];
    const files = new Map(
      await Promise.all(
        urls.map(async (url) => [url, await fetchDataSet(url)]),
      ),
    );
    return await volumeFromPlacingFiles(volumeId, imageIds, placing, files);
  } catch (error) {
    // A volume half made (its first files didn't fit together) goes too.
    releaseNativeVolume(volumeId);
    dropFilesOf(placing);
    if (error instanceof UnreadableDicomError) {
      throw new ExamNotReadError(error.reason);
    }
    throw error;
  }
}

// Volumes whose first files are on their way, by id: the images asked of
// each, and the promise of the volume.
const volumesBeingMade = new Map();

// Makes a volume once, however often it is asked for before it exists. A
// curator who leaves an exam while its first files are arriving, and comes
// back, waits for those same files. Asked for again, they were downloaded a
// second time from their first byte (the whole exam, where it is kept in one
// file), and the two volumes then took each other's place.
function createVolumeOnce(volumeId, imageIds) {
  const underWay = volumesBeingMade.get(volumeId);
  if (underWay && isSameImageList(underWay.imageIds, imageIds)) {
    return underWay.made;
  }
  const made = createVolume(volumeId, imageIds).finally(() => {
    if (volumesBeingMade.get(volumeId)?.made === made) {
      volumesBeingMade.delete(volumeId);
    }
  });
  volumesBeingMade.set(volumeId, { imageIds, made });
  return made;
}

/**
 * Load a volume, or carry on loading one left half way.
 *
 * @param {string} volumeId
 * @param {string[]} imageIds Its slices: "wadouri:<url>" for a file of one,
 *   with "?frame=N" for a frame of a file of many.
 * @param {() => void} [onLoaded] Called once, when every slice is in.
 * @returns {Promise<object>} The volume, as soon as it can be shown. Its
 *   slices keep arriving after that.
 * @throws {ExamNotReadError} when this loader can't read the exam.
 * @throws {FileDownloadError} when a file that places the volume won't
 *   download.
 */
export async function loadNativeVolume(volumeId, imageIds, onLoaded) {
  const volume =
    getVolume(volumeId) ?? (await createVolumeOnce(volumeId, imageIds));
  if (volume.loadStatus.loaded) {
    onLoaded?.();
    return volume;
  }
  if (onLoaded) volume.loadCallbacks.push(onLoaded);
  if (!volume.loadStatus.loading) {
    streamMissingSlices(volume).catch((error) => {
      console.error("[engine] the volume stopped loading:", error?.name);
    });
  }
  return volume;
}

/**
 * Let a volume go: stop its download, and free its slices and their files'
 * headers, except those another volume still reads (the same series at
 * another Decimate).
 *
 * @param {string} volumeId
 * @returns {boolean} Whether there was such a volume.
 */
export function releaseNativeVolume(volumeId) {
  const volume = getVolume(volumeId);
  if (!volume) return false;
  volume.cancelLoading?.();
  // What made the volume lets go of its own (a NIfTI file's download).
  volume.onRelease?.();
  removeVolume(volumeId);
  const stillRead = new Set(heldVolumes().flatMap((other) => other.imageIds));
  volume.imageIds.forEach((imageId) => {
    if (stillRead.has(imageId)) return;
    removeImage(imageId);
    removeHeader(parseImageId(imageId).url);
  });
  return true;
}

/**
 * Loads a DICOM volume without Cornerstone: downloads its files, reads them
 * (dicomFile.js) and builds the volume, announcing each slice as it arrives
 * so the panes can show it filling in.
 *
 * Like Cornerstone, it first fetches the first, middle and last file: those
 * three say where the volume lies and what its values are. The volume exists
 * from then on, and the rest of its slices stream into it.
 */
import { EVENTS, announce } from "../events";
import { isMadeImage, madeImageMetadata } from "../madeImages";
import { extraMetadata } from "../metadataStore";
import { isNiftiImageId, niftiMetadata } from "../nifti/niftiGeometry";
import {
  getHeader,
  getImage,
  getVolume,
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
import {
  UnreadableDicomError,
  headerOnly,
  parseDicomFile,
  pixelFactsOf,
  readFrame,
  unreadableReason,
} from "./dicomFile";
import { metadataOf } from "./dicomMetadata";
import { parseImageId } from "./imageId";
import { createNativeImage, scalingOf, volumeDataType } from "./nativeImage";

// As many files as a browser fetches from one place at a time.
const FILES_AT_ONCE = 6;

export const NOT_READ_REASONS = Object.freeze({
  multiFrame: "several slices in one file",
  noGeometry: "no slice positions",
  colour: "colour pixels",
  segmentation: "a segmentation of a kind its reader doesn't take",
});

/**
 * An exam Mirabelle's own loader can't read, which Cornerstone may. `reason`
 * is a fixed phrase (NOT_READ_REASONS, or dicomFile's UNREADABLE_REASONS),
 * never anything from the files.
 */
export class ExamNotReadError extends Error {
  constructor(reason) {
    super(`Exam not read by Mirabelle's own loader: ${reason}`);
    this.name = "ExamNotReadError";
    this.reason = reason;
  }
}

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
  const dataSet = getHeader(parseImageId(imageId).url);
  return dataSet ? metadataOf(type, dataSet) : undefined;
}

// What the series says of itself, under the names Cornerstone keeps on a
// volume.
function seriesFactsOf(dataSet) {
  const pixel = metadataOf("imagePixelModule", dataSet);
  const plane = metadataOf("imagePlaneModule", dataSet);
  const series = metadataOf("generalSeriesModule", dataSet);
  const window = metadataOf("voiLutModule", dataSet);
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

// Reads one slice out of its file into the volume, and lets the file's
// pixel bytes go. A compressed slice takes a moment to decode: one of a
// volume let go meanwhile is dropped.
async function addSlice(volume, imageId, dataSet, signal) {
  const { url, frame } = parseImageId(imageId);
  const { rows, columns } = pixelFactsOf(dataSet);
  const [volumeColumns, volumeRows] = volume.dimensions;
  if (rows !== volumeRows || columns !== volumeColumns) {
    throw new UnreadableDicomError("a slice of another size");
  }
  const { stored } = await readFrame(dataSet, frame, { signal });
  if (signal?.aborted || getVolume(volume.volumeId) !== volume) return;
  putImage(
    createNativeImage({
      imageId,
      dataSet,
      stored,
      dataType: volume.dataType,
      header: () => getHeader(url),
    }),
  );
  putHeader(url, headerOnly(dataSet));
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

async function fetchSlice(volume, imageId, signal) {
  try {
    const dataSet = await fetchDataSet(parseImageId(imageId).url, signal);
    await addSlice(volume, imageId, dataSet, signal);
  } catch (error) {
    if (signal.aborted) return;
    // One bad slice leaves a gap, not a failed exam. Only the kind of error
    // is noted: a reply or a file can hold patient details.
    volume.framesFailed += 1;
    console.warn("[engine] a slice didn't load:", error?.name, error?.status);
    announce(EVENTS.IMAGE_LOAD_FAILED, { imageId });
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

  const waiting = volume.imageIds.filter((imageId) => !getImage(imageId));
  // Counted from what is here: slices can be in from an earlier visit, or
  // from the same series opened at another Decimate.
  volume.framesProcessed = volume.imageIds.length - waiting.length;
  const fetchNext = async () => {
    while (waiting.length > 0 && !controller.signal.aborted) {
      await fetchSlice(volume, waiting.shift(), controller.signal);
    }
  };
  await Promise.all(Array.from({ length: FILES_AT_ONCE }, fetchNext));
  if (!controller.signal.aborted) finishLoading(volume);
}

// Greys only: the panes show one value a voxel, and a colour table (PALETTE
// COLOR) would need its colours looked up first.
function isGreyscale(dataSet) {
  const { samplesPerPixel, photometricInterpretation } = pixelFactsOf(dataSet);
  const isGreyKind =
    !photometricInterpretation ||
    photometricInterpretation.startsWith("MONOCHROME");
  return samplesPerPixel === 1 && isGreyKind;
}

// The first, middle and last slice, each once.
function placingSlices(imageIds) {
  const picks = [0, Math.floor(imageIds.length / 2), imageIds.length - 1];
  return [...new Set(picks)].map((index) => imageIds[index]);
}

// Builds the volume from the files that place it. Throws for an exam this
// loader can't read.
async function volumeFromPlacingFiles(volumeId, imageIds, placing, dataSets) {
  const unreadable = dataSets.map(unreadableReason).find(Boolean);
  if (unreadable) throw new ExamNotReadError(unreadable);
  if (!dataSets.every(isGreyscale)) {
    throw new ExamNotReadError(NOT_READ_REASONS.colour);
  }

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
    dataType: volumeDataType(dataSets[0], dataSets.map(scalingOf)),
    metadata: seriesFactsOf(dataSets[0]),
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
  const urls = imageIds.map((imageId) => parseImageId(imageId).url);
  if (new Set(urls).size !== imageIds.length) {
    throw new ExamNotReadError(NOT_READ_REASONS.multiFrame);
  }
  const placing = placingSlices(imageIds);
  // Each file is kept as it arrives, so a failure after that must let go of
  // them: Cornerstone, which may read the exam instead, fetches its own.
  try {
    const dataSets = await Promise.all(
      placing.map((imageId) => fetchDataSet(parseImageId(imageId).url)),
    );
    return await volumeFromPlacingFiles(volumeId, imageIds, placing, dataSets);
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

/**
 * Load a volume, or carry on loading one left half way.
 *
 * @param {string} volumeId
 * @param {string[]} imageIds Its slices, one file each ("wadouri:<url>").
 * @param {() => void} [onLoaded] Called once, when every slice is in.
 * @returns {Promise<object>} The volume, as soon as it can be shown. Its
 *   slices keep arriving after that.
 * @throws {ExamNotReadError} when this loader can't read the exam.
 * @throws {FileDownloadError} when a file that places the volume won't
 *   download.
 */
export async function loadNativeVolume(volumeId, imageIds, onLoaded) {
  const volume =
    getVolume(volumeId) ?? (await createVolume(volumeId, imageIds));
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

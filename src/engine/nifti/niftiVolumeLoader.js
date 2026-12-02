/**
 * Loads a NIfTI file as a volume, without Cornerstone. The file is streamed
 * and its first 3D volume handed out slice by slice, so the panes fill in
 * while the download runs. It does what Cornerstone's NIfTI loader does for
 * the app, under the same names:
 *
 *  - only the first volume of a 4D file is kept (the rest is still read to
 *    its end, so damage anywhere in the file is reported);
 *  - NIFTI_VOLUME_PROGRESS as it downloads, NIFTI_VOLUME_TRUNCATED for a
 *    damaged file (what it still holds is shown, the rest left black), and
 *    NIFTI_FILE_READ once it has been read to the end or has failed;
 *  - the download can be paused and carried on (pause/resumeNativeNifti).
 */
import { NiftiEnums } from "../enums";
import { EVENTS, announce } from "../events";
import { releaseNativeVolume } from "../dicom/volumeLoader";
import { dropExtraMetadata } from "../metadataStore";
import { getVolume, putImage, putVolume } from "../nativeStore";
import { createNativeVolume } from "../volume/nativeVolume";
import { volumeGeometryOf } from "../volume/volumeGeometry";
import {
  describeNiftiFile,
  forgetNiftiFile,
  parseNiftiImageId,
  rememberNiftiFile,
} from "./niftiGeometry";
import { NIFTI2_HEADER_BYTES, readNiftiHeader } from "./niftiHeader";
import { PAUSED, createNiftiStream } from "./niftiStream";
import { readValues, storedKind, valueArrayFor } from "./niftiValues";

const NIFTI_EVENTS = NiftiEnums.Events;

// The files being read, or read, by address.
const fileLoads = new Map();

/**
 * A volume too large to show. Its message is written for the curator: the
 * volume's size and the limit it is over, nothing from the file's content.
 */
export class NiftiTooLargeError extends Error {
  constructor(header, limit) {
    super(`This NIfTI volume (${describeVolume(header)}) is ${limit}.`);
    this.name = "NiftiTooLargeError";
  }
}

function formatBytes(bytes) {
  const gigabytes = bytes / 1e9;
  return gigabytes >= 1
    ? `${gigabytes.toFixed(1)} GB`
    : `${Math.ceil(bytes / 1e6)} MB`;
}

const firstVolumeVoxels = ({ dims: [, x, y, z] }) =>
  (x || 1) * (y || 1) * (z || 1);

function describeVolume(header) {
  const [, x, y, z] = header.dims;
  const { bytes, name } = storedKind(header);
  const size = formatBytes(firstVolumeVoxels(header) * bytes);
  return `${x} × ${y} × ${z}, ${name}, ${size}`;
}

// Every volume in the file: dims[1] through dims[dims[0]].
function imageByteLength(header) {
  const sizes = header.dims.slice(1, header.dims[0] + 1);
  const voxels = sizes.reduce((count, size) => count * (size || 1), 1);
  return voxels * storedKind(header).bytes;
}

function concatenated(chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/**
 * Takes the file's unzipped bytes, however they are chunked: reads the
 * header, then passes on each slice of the first volume as it fills. Bytes
 * past the first volume are only counted. It never throws: a failure is
 * kept, and ends the download.
 */
function createCollector({ onHeader, onSlice }) {
  let bytesSeen = 0;
  let headChunks = [];
  let header = null;
  let failure = null;
  let sliceBytes = null;
  let sliceCount = 0;
  let filled = 0;
  let slicesPassed = 0;

  function passSlice() {
    try {
      onSlice(slicesPassed, sliceBytes);
    } catch (error) {
      failure = error;
      return;
    }
    slicesPassed += 1;
    filled = 0;
  }

  function copyImageBytes(chunk, chunkStart) {
    const imageStart = header.vox_offset;
    const imageEnd = imageStart + sliceBytes.length * sliceCount;
    let from = Math.max(imageStart - chunkStart, 0);
    const to = Math.min(chunk.length, imageEnd - chunkStart);
    while (from < to && !failure) {
      const step = Math.min(to - from, sliceBytes.length - filled);
      sliceBytes.set(chunk.subarray(from, from + step), filled);
      filled += step;
      from += step;
      if (filled === sliceBytes.length) passSlice();
    }
  }

  function begin() {
    const head = concatenated(headChunks);
    headChunks = [];
    try {
      header = readNiftiHeader(head);
      onHeader(header);
    } catch (error) {
      failure = error;
      return;
    }
    const [, x, y, z] = header.dims;
    sliceBytes = new Uint8Array((x || 1) * (y || 1) * storedKind(header).bytes);
    sliceCount = z || 1;
    copyImageBytes(head, 0);
  }

  return {
    push(chunk) {
      if (failure) return;
      const chunkStart = bytesSeen;
      bytesSeen += chunk.length;
      if (header) {
        copyImageBytes(chunk, chunkStart);
        return;
      }
      headChunks.push(chunk);
      if (bytesSeen >= NIFTI2_HEADER_BYTES) begin();
    },
    // No more bytes are coming: read the header from whatever arrived, even
    // if that is less than a NIfTI-2 header's worth.
    end() {
      if (!header && !failure) begin();
    },
    // A damaged file's last slice, as far as it got, with the rest black.
    passPartSlice() {
      if (failure || filled === 0 || slicesPassed >= sliceCount) return;
      sliceBytes.fill(0, filled);
      passSlice();
    },
    failure: () => failure,
    header: () => header,
    slicesPassed: () => slicesPassed,
    // Every image byte the header declares, across all volumes, has arrived.
    isComplete: () =>
      header !== null &&
      bytesSeen >= header.vox_offset + imageByteLength(header),
    progress: () => ({
      decoded: bytesSeen,
      decodedTotal: header
        ? header.vox_offset + imageByteLength(header)
        : undefined,
    }),
    // The share of the declared image bytes, across all volumes, that came.
    recoveredFraction() {
      const imageBytes = imageByteLength(header);
      const recovered = Math.min(
        Math.max(bytesSeen - header.vox_offset, 0),
        imageBytes,
      );
      return imageBytes ? recovered / imageBytes : 0;
    },
  };
}

function rangeOf(values) {
  let min = Infinity;
  let max = -Infinity;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { min, max };
}

// One image of the file, shaped as Cornerstone's NIfTI loader shapes its own.
function createNiftiImage(imageId, file, pixels) {
  const plane = file.moduleOf("imagePlaneModule", 0);
  let range = null;
  const getMinMax = () => {
    range ??= rangeOf(pixels);
    return range;
  };
  return {
    imageId,
    dataType: pixels.constructor.name,
    columns: file.columns,
    rows: file.rows,
    width: file.columns,
    height: file.rows,
    columnPixelSpacing: plane.columnPixelSpacing,
    rowPixelSpacing: plane.rowPixelSpacing,
    invert: false,
    sizeInBytes: pixels.byteLength,
    getPixelData: () => pixels,
    get minPixelValue() {
      return getMinMax().min;
    },
    get maxPixelValue() {
      return getMinMax().max;
    },
    voxelManager: { getScalarData: () => pixels, getMinMax },
  };
}

// An image's pixels out of the volume's values. Along the file's third axis
// an image is one stored slice, and is read where it lies. Along another it
// takes a line from every stored slice, and is copied out.
function framePixels(file, values, frame) {
  const { columns, rows, sliceAxis } = file;
  const [dimI, dimJ] = file.dimensions;
  if (sliceAxis === 2) {
    return values.subarray(
      frame * columns * rows,
      (frame + 1) * columns * rows,
    );
  }
  const pixels = new values.constructor(columns * rows);
  for (let k = 0; k < rows; k += 1) {
    if (sliceAxis === 1) {
      const from = frame * dimI + k * dimI * dimJ;
      pixels.set(values.subarray(from, from + dimI), k * dimI);
    } else {
      for (let j = 0; j < columns; j += 1) {
        pixels[k * columns + j] = values[frame + j * dimI + k * dimI * dimJ];
      }
    }
  }
  return pixels;
}

// What Cornerstone keeps on a volume made from such images.
function volumeFactsOf(file) {
  const plane = file.moduleOf("imagePlaneModule", 0);
  const pixel = file.moduleOf("imagePixelModule", 0);
  return {
    BitsAllocated: pixel.bitsAllocated,
    BitsStored: pixel.bitsStored,
    SamplesPerPixel: 1,
    HighBit: pixel.highBit,
    PhotometricInterpretation: pixel.photometricInterpretation,
    PixelRepresentation: pixel.pixelRepresentation,
    // A NIfTI file names no modality.
    Modality: undefined,
    ImageOrientationPatient: plane.imageOrientationPatient,
    PixelSpacing: plane.pixelSpacing,
    FrameOfReferenceUID: plane.frameOfReferenceUID,
    Columns: plane.columns,
    Rows: plane.rows,
    voiLut: [],
  };
}

function createFileLoad(volumeId, url, { maxBytes, onImageIds }) {
  let state = "running";
  let running = null;
  let file = null;
  let values = null;
  let volume = null;
  let framesMade = 0;
  let settleVolume;
  const volumeReady = new Promise((resolve, reject) => {
    settleVolume = { resolve, reject };
  });
  // The page may have left by the time a failure comes: nothing awaits it.
  volumeReady.catch(() => {});

  function allocate(header) {
    const Values = valueArrayFor(header);
    const bytes = firstVolumeVoxels(header) * Values.BYTES_PER_ELEMENT;
    if (maxBytes && bytes > maxBytes) {
      const limit = `larger than the ${formatBytes(maxBytes)} memory limit`;
      throw new NiftiTooLargeError(header, limit);
    }
    try {
      return new Values(firstVolumeVoxels(header));
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      throw new NiftiTooLargeError(
        header,
        "more than the browser could allocate",
      );
    }
  }

  function makeVolume(header) {
    values = allocate(header);
    file = describeNiftiFile(url, header);
    rememberNiftiFile(file);
    const geometry = volumeGeometryOf(file.imageIds, (imageId) =>
      file.moduleOf("imagePlaneModule", parseNiftiImageId(imageId).frame),
    );
    volume = createNativeVolume({
      volumeId,
      ...geometry,
      dataType: values.constructor.name,
      metadata: volumeFactsOf(file),
    });
    volume.loadCallbacks = [];
    volume.loadStatus.loading = true;
    // Called when the volume is let go: the download stops with it.
    volume.onRelease = () => {
      state = "done";
      stream.pause();
      fileLoads.delete(url);
      forgetNiftiFile(url);
      dropExtraMetadata(file.imageIds);
    };
    putVolume(volume);
    // Before any slice is given out, so what watches them is in place.
    onImageIds?.(volume.imageIds);
    settleVolume.resolve(volume);
  }

  function putFrame(frame) {
    const imageId = file.imageIds[frame];
    putImage(createNiftiImage(imageId, file, framePixels(file, values, frame)));
    volume.framesProcessed += 1;
    announce(EVENTS.IMAGE_VOLUME_MODIFIED, {
      volumeId,
      imageId,
      framesProcessed: volume.framesProcessed,
      numberOfFrames: file.imageIds.length,
    });
  }

  // Images cut along the file's third axis show as their slice arrives. Cut
  // along another, each needs every stored slice, so they wait for the last.
  function makeFramesUpTo(storedSlices) {
    const isWhole = storedSlices >= file.dimensions[2];
    const upTo =
      file.sliceAxis === 2 ? storedSlices : isWhole ? file.imageIds.length : 0;
    for (; framesMade < upTo; framesMade += 1) putFrame(framesMade);
  }

  function takeSlice(slice, stored) {
    const voxelsPerSlice = file.dimensions[0] * file.dimensions[1];
    readValues(file.header, stored, values, slice * voxelsPerSlice);
    makeFramesUpTo(slice + 1);
  }

  const collector = createCollector({
    onHeader: makeVolume,
    onSlice: takeSlice,
  });
  const stream = createNiftiStream(url, {
    push: (bytes) => collector.push(bytes),
    onProgress: (counts) =>
      announce(NIFTI_EVENTS.NIFTI_VOLUME_PROGRESS, {
        data: { url, ...counts, ...collector.progress() },
      }),
  });

  function finishVolume() {
    volume.loadStatus.loading = false;
    volume.loadStatus.loaded = true;
    announce(EVENTS.IMAGE_VOLUME_LOADING_COMPLETED, {
      volumeId,
      framesFailed: 0,
    });
    volume.loadCallbacks.splice(0).forEach((callback) => callback());
  }

  // The file has been read to its end, whole or not.
  function finishFile(reason) {
    if (reason) {
      // Like MRIcro or Slicer, show whatever a damaged file still holds: the
      // part never filled stays black, and the page is told.
      collector.passPartSlice();
      makeFramesUpTo(file.dimensions[2]);
      const detail = {
        url,
        reason,
        recoveredFraction: collector.recoveredFraction(),
      };
      console.warn("Loaded a damaged NIfTI file partially:", reason);
      announce(NIFTI_EVENTS.NIFTI_VOLUME_TRUNCATED, detail);
    }
    state = "done";
    finishVolume();
    announce(NIFTI_EVENTS.NIFTI_FILE_READ, { url, error: null });
  }

  function fail(error) {
    state = "done";
    fileLoads.delete(url);
    // Before the volume goes, so the page can say why first.
    announce(NIFTI_EVENTS.NIFTI_FILE_READ, { url, error });
    settleVolume.reject(error);
    // A volume left half read would open blank on the next visit: let it
    // go, so the file is downloaded again.
    if (volume) releaseNativeVolume(volumeId);
  }

  async function run() {
    if (state !== "running") return;
    try {
      const reason = await stream.read(() => Boolean(collector.failure()));
      if (reason === PAUSED) return;
      collector.end();
      if (collector.failure()) throw collector.failure();
      const endedShort = collector.isComplete()
        ? null
        : "the file ends before its image data does";
      finishFile(reason ?? endedShort);
    } catch (error) {
      fail(error);
    }
  }

  return {
    volumeReady,
    start() {
      running = run();
    },
    pause() {
      if (state !== "running") return;
      state = "paused";
      stream.pause();
    },
    resume() {
      if (state !== "paused") return;
      state = "running";
      // After the paused read has unwound, so two reads never overlap.
      running = running.then(run);
    },
  };
}

/**
 * Load the NIfTI file at `url` as the volume `volumeId`, or carry on with a
 * load left half way.
 *
 * @param {string} volumeId
 * @param {string} url The file's address, which its image ids carry.
 * @param {object} [options]
 * @param {number} [options.maxBytes] The most memory the volume may take.
 * @param {(imageIds: string[]) => void} [options.onImageIds] Called once the
 *   header is read and the volume made, before any slice is given out.
 * @param {() => void} [options.onLoaded] Called once every slice is in.
 * @returns {Promise<object>} The volume, as soon as its header is read. Its
 *   slices keep arriving after that.
 * @throws {NotNiftiError | NiftiTooLargeError | NiftiDownloadError}
 */
export async function loadNativeNifti(volumeId, url, options = {}) {
  let volume = getVolume(volumeId);
  let load = fileLoads.get(url);
  if (!volume && !load) {
    load = createFileLoad(volumeId, url, options);
    fileLoads.set(url, load);
    load.start();
    volume = await load.volumeReady;
  } else {
    // Left half way on an earlier visit, perhaps before its header was in.
    load?.resume();
    volume ??= await load.volumeReady;
    options.onImageIds?.(volume.imageIds);
  }
  if (volume.loadStatus.loaded) options.onLoaded?.();
  else if (options.onLoaded) volume.loadCallbacks.push(options.onLoaded);
  return volume;
}

/**
 * Pause the download of the file at `url` (the curator moved to another
 * file), keeping everything read so far. loadNativeNifti or
 * resumeNativeNifti carries on from there.
 */
export function pauseNativeNifti(url) {
  fileLoads.get(url)?.pause();
}

export function resumeNativeNifti(url) {
  fileLoads.get(url)?.resume();
}

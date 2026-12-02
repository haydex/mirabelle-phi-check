/**
 * Loads a stack exam without Cornerstone: every image of every file, kept in
 * the engine's store and announced as it arrives.
 *
 * A stack's images need not fit together as a volume's do. Each is read as
 * itself: greys or colour, a file of its own or one frame of many in a
 * file. The first file is fetched alone, so its image shows as soon as it
 * can, and the rest follow a few files at a time.
 */
import { EVENTS, announce, nativeEventTarget } from "../events";
import {
  getHeader,
  getImage,
  heldVolumes,
  putHeader,
  putImage,
  removeHeader,
  removeImage,
} from "../nativeStore";
import {
  UnreadableDicomError,
  headerOnly,
  parseDicomFile,
} from "../dicom/dicomFile";
import { parseImageId } from "../dicom/imageId";
import { frameValues } from "../dicom/imageLoader";
import {
  createNativeImage,
  scalingOf,
  volumeDataType,
} from "../dicom/nativeImage";
import { ExamNotReadError, downloadDicomFile } from "../dicom/volumeLoader";

// As many files as a browser fetches from one place at a time.
const FILES_AT_ONCE = 6;

// The stacks held, by their first image: each one's images, what stops its
// download, and whether every image has arrived or failed.
const stacks = new Map();

/** An image that didn't load. Carries nothing of the file or the reply. */
export class ImageNotLoadedError extends Error {
  constructor() {
    super("The image didn't load");
    this.name = "ImageNotLoadedError";
  }
}

const urlOf = (imageId) => parseImageId(imageId).url;

// The stack's images by the file each is in, files in the order they are
// first named.
function imagesByFile(imageIds) {
  const files = new Map();
  imageIds.forEach((imageId) => {
    const url = urlOf(imageId);
    if (!files.has(url)) files.set(url, []);
    files.get(url).push(imageId);
  });
  return [...files];
}

// Reads the images asked for out of their file into the store.
function keepImages(url, imageIds, dataSet) {
  const dataType = volumeDataType(dataSet, [scalingOf(dataSet)]);
  imageIds.forEach((imageId) => {
    putImage(
      createNativeImage({
        imageId,
        dataSet,
        stored: frameValues(dataSet, parseImageId(imageId).frame),
        dataType,
        header: () => getHeader(url),
      }),
    );
  });
}

// Downloads a file and keeps those of its images that aren't here yet. The
// file's pixel bytes are let go once they are read, or can't be.
async function fetchFile(url, imageIds, signal) {
  const missing = imageIds.filter((imageId) => !getImage(imageId));
  if (missing.length === 0) return;
  const dataSet = parseDicomFile(await downloadDicomFile(url, signal));
  // The header is there before the images are announced, for what reads it
  // as they arrive (the PHI check).
  putHeader(url, dataSet);
  try {
    keepImages(url, missing, dataSet);
  } finally {
    putHeader(url, headerOnly(dataSet));
  }
}

// One of the files after the first: a file that won't load leaves its images
// out, and the stack carries on.
async function fetchLaterFile(stack, [url, imageIds]) {
  try {
    await fetchFile(url, imageIds, stack.controller.signal);
  } catch (error) {
    if (stack.controller.signal.aborted) return;
    // Only the kind of error is noted: a reply or a file can hold patient
    // details.
    console.warn("[engine] a stack file didn't load:", error?.name);
    imageIds.forEach((imageId) =>
      announce(EVENTS.IMAGE_LOAD_FAILED, { imageId }),
    );
  }
}

async function fetchLaterFiles(stack, files, onFileDone) {
  const waiting = [...files];
  const fetchNext = async () => {
    while (waiting.length > 0 && !stack.controller.signal.aborted) {
      const file = waiting.shift();
      await fetchLaterFile(stack, file);
      onFileDone(file);
    }
  };
  await Promise.all(Array.from({ length: FILES_AT_ONCE }, fetchNext));
}

function startStack(imageIds) {
  const key = imageIds[0];
  // A load left under way for the same exam is taken over.
  stacks.get(key)?.controller.abort();
  const stack = {
    imageIds,
    held: new Set(imageIds),
    controller: new AbortController(),
    loaded: false,
  };
  stacks.set(key, stack);
  return stack;
}

/**
 * Load a stack exam, or carry on loading one left half way.
 *
 * @param {string[]} imageIds Its images: "wadouri:<file url>", with
 *   "?frame=N" for a frame of a file that holds several.
 * @param {object} [options]
 * @param {(settled: number, total: number) => void} [options.onProgress]
 *   Called as images arrive or fail, with how many have.
 * @param {() => void} [options.onLoaded] Called once, when every image has
 *   arrived or failed.
 * @returns {Promise<void>} Resolves once the first file's images are in:
 *   the stack can be shown, and the rest keep arriving.
 * @throws {ExamNotReadError} when this loader can't read the first file.
 * @throws {FileDownloadError} when the first file won't download.
 */
export async function loadNativeStack(imageIds, { onProgress, onLoaded } = {}) {
  const stack = startStack(imageIds);
  const [firstFile, ...laterFiles] = imagesByFile(imageIds);
  let settled = 0;
  const countFile = ([, fileImageIds]) => {
    settled += fileImageIds.length;
    onProgress?.(settled, imageIds.length);
  };

  try {
    await fetchFile(firstFile[0], firstFile[1], stack.controller.signal);
  } catch (error) {
    stacks.delete(imageIds[0]);
    if (error instanceof UnreadableDicomError) {
      throw new ExamNotReadError(error.reason);
    }
    throw error;
  }
  countFile(firstFile);

  fetchLaterFiles(stack, laterFiles, countFile).then(() => {
    if (stack.controller.signal.aborted) return;
    stack.loaded = true;
    onLoaded?.();
  });
}

/** Whether every image of the stack that starts with this one is in. */
export const isNativeStackLoaded = (firstImageId) =>
  stacks.get(firstImageId)?.loaded === true;

/** Whether an image is one of a stack this loader holds or is fetching. */
export function isNativeStackImage(imageId) {
  for (const stack of stacks.values()) {
    if (stack.held.has(imageId)) return true;
  }
  return false;
}

/**
 * One of a held stack's images, once it has arrived.
 *
 * @param {string} imageId
 * @returns {Promise<object>} The image.
 * @throws {ImageNotLoadedError} when it fails to load, or its stack is let
 *   go first.
 */
export function nativeStackImage(imageId) {
  const here = getImage(imageId);
  if (here) return Promise.resolve(here);
  return new Promise((resolve, reject) => {
    const stopListening = () => {
      nativeEventTarget.removeEventListener(EVENTS.IMAGE_LOADED, onLoaded);
      nativeEventTarget.removeEventListener(EVENTS.IMAGE_LOAD_FAILED, onFailed);
    };
    function onLoaded(event) {
      if (event.detail.image.imageId !== imageId) return;
      stopListening();
      resolve(event.detail.image);
    }
    function onFailed(event) {
      if (event.detail.imageId !== imageId) return;
      stopListening();
      reject(new ImageNotLoadedError());
    }
    nativeEventTarget.addEventListener(EVENTS.IMAGE_LOADED, onLoaded);
    nativeEventTarget.addEventListener(EVENTS.IMAGE_LOAD_FAILED, onFailed);
  });
}

// Every image some other held stack or volume still reads.
function imagesReadElsewhere(key) {
  const elsewhere = [...stacks]
    .filter(([otherKey]) => otherKey !== key)
    .flatMap(([, other]) => other.imageIds);
  return new Set([
    ...elsewhere,
    ...heldVolumes().flatMap((volume) => volume.imageIds),
  ]);
}

/**
 * Let images go: stop the download of the stack they start, and free them
 * and their files' headers, except those another stack or a volume still
 * reads. Images this engine doesn't hold are passed over.
 *
 * @param {string[]} imageIds
 */
export function releaseNativeImages(imageIds) {
  const key = imageIds[0];
  const stack = stacks.get(key);
  stack?.controller.abort();
  stacks.delete(key);
  const stillRead = imagesReadElsewhere(key);
  const filesStillRead = new Set([...stillRead].map(urlOf));
  imageIds.forEach((imageId) => {
    if (stillRead.has(imageId)) return;
    // What was waiting for an image that now won't arrive is told so.
    if (stack && !getImage(imageId)) {
      announce(EVENTS.IMAGE_LOAD_FAILED, { imageId });
    }
    removeImage(imageId);
    const url = urlOf(imageId);
    if (!filesStillRead.has(url)) removeHeader(url);
  });
}

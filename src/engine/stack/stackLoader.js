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
  getImage,
  headerReader,
  heldVolumes,
  putHeader,
  putImage,
  removeHeader,
  removeImage,
} from "../nativeStore";
import {
  UnreadableDicomError,
  doneReadingFrames,
  headerOnly,
  parseDicomFile,
  pixelFactsOf,
  videoKindOfFile,
} from "../dicom/dicomFile";
import { fetchOrder, isSameImageList, parseImageId } from "../dicom/imageId";
import { frameValues } from "../dicom/colour";
import {
  createNativeImage,
  scalingOf,
  volumeDataType,
} from "../dicom/nativeImage";
import { ExamNotReadError, downloadDicomFile } from "../dicom/volumeLoader";

// As many files as a browser fetches from one place at a time.
const FILES_AT_ONCE = 6;
// As many frames of one file as there are decoders to read them.
const FRAMES_AT_ONCE = 4;
// A video's frames are kept as red, green and blue.
const VIDEO_BYTES_A_PIXEL = 3;

// The stacks held, by their first image: each one's images, what stops its
// download, whether every image has arrived or failed, and while they are
// still arriving how many have and who asked for them.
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

// Reads the images asked for out of their file into the store, in the
// stack's order, each as soon as it is read. Compressed frames take a
// moment to decode, so a few are read side by side: not all of a long file
// at once, which would hold a second copy of it while they wait. A stack
// that has been let go meanwhile keeps none of the rest. `onKept` is called
// as each image goes into the store.
async function keepImages(url, imageIds, dataSet, signal, onKept) {
  // The kind of numbers the file's images are kept as, by how the first of
  // them is scaled.
  const firstFrame = parseImageId(imageIds[0]).frame;
  const dataType = volumeDataType(dataSet, [scalingOf(dataSet, firstFrame)]);
  for (let from = 0; from < imageIds.length; from += FRAMES_AT_ONCE) {
    const few = imageIds.slice(from, from + FRAMES_AT_ONCE);
    const reading = few.map((imageId) =>
      frameValues(dataSet, parseImageId(imageId).frame, { signal }),
    );
    // A frame that fails is heard in its turn below, where the first stops
    // the file: none is left to fail unheard while an earlier one is waited
    // for.
    reading.forEach((frame) => frame.catch(() => {}));
    for (const [index, imageId] of few.entries()) {
      const stored = await reading[index];
      if (signal?.aborted) return;
      putImage(
        createNativeImage({
          imageId,
          dataSet,
          stored,
          dataType,
          header: headerReader(url),
        }),
      );
      onKept?.(imageId);
    }
  }
}

// Why a video is refused whose stack asks for more frames than fit in
// memory: with what the Decimation tool has to be set to. Numbers alone,
// nothing of the file.
const tooManyVideoFrames = (framesThatFit) =>
  `a video with more frames than fit in memory (set Decimation to ${framesThatFit} or lower to see it)`;

// A video is small as a file and large decoded: a stack that asks for more
// of its frames than `mostBytes` holds is refused before any is decoded.
// The whole stack is counted as if every image were one of this video's
// frames, which is what a video exam is.
function checkVideoFits(dataSet, stackImages, mostBytes) {
  if (!mostBytes || !videoKindOfFile(dataSet)) return;
  const { rows, columns } = pixelFactsOf(dataSet);
  const fit = Math.floor(mostBytes / (rows * columns * VIDEO_BYTES_A_PIXEL));
  if (stackImages <= fit) return;
  // Decimation keeps one image more than it is set to: the last.
  throw new UnreadableDicomError(tooManyVideoFrames(Math.max(1, fit - 1)));
}

// Downloads a file and keeps those of its images that aren't here yet. The
// file's pixel bytes are let go once they are read, or can't be. `checkFits`
// throws for a file whose images would take too much memory.
async function fetchFile(url, imageIds, signal, onKept, checkFits) {
  const missing = imageIds.filter((imageId) => !getImage(imageId));
  if (missing.length === 0) return;
  const dataSet = await parseDicomFile(await downloadDicomFile(url, signal));
  // The header is there before the images are announced, for what reads it
  // as they arrive (the PHI check).
  putHeader(url, dataSet);
  try {
    checkFits(dataSet);
    await keepImages(url, missing, dataSet, signal, onKept);
  } finally {
    doneReadingFrames(dataSet);
    putHeader(url, headerOnly(dataSet));
  }
}

// Counts images of the stack that have arrived or failed, and tells every
// call that asked for the stack how far it has got.
function countSettled(stack, images) {
  if (images === 0) return;
  stack.settled += images;
  stack.callers.forEach(({ onProgress }) =>
    onProgress?.(stack.settled, stack.imageIds.length),
  );
}

// The same, counting each of the file's images once: as it goes into the
// store, and at the end those that didn't (already here, or failed).
async function fetchCounted([url, imageIds], stack, onFirstKept) {
  let kept = 0;
  const onKept = () => {
    kept += 1;
    countSettled(stack, 1);
    if (kept === 1) onFirstKept?.();
  };
  const { signal } = stack.controller;
  try {
    await fetchFile(url, imageIds, signal, onKept, stack.checkFits);
  } finally {
    countSettled(stack, imageIds.length - kept);
  }
}

// A file some of whose images didn't load leaves those out, and the stack
// carries on. Only the kind of error is noted: a reply or a file can hold
// patient details.
function leaveOutUnloaded(stack, [, imageIds], error) {
  if (stack.controller.signal.aborted) return;
  console.warn("[engine] a stack file didn't load:", error?.name);
  imageIds
    .filter((imageId) => !getImage(imageId))
    .forEach((imageId) => announce(EVENTS.IMAGE_LOAD_FAILED, { imageId }));
}

async function fetchLaterFiles(stack, files) {
  const waiting = [...files];
  const fetchNext = async () => {
    while (waiting.length > 0 && !stack.controller.signal.aborted) {
      const file = waiting.shift();
      await fetchCounted(file, stack).catch((error) =>
        leaveOutUnloaded(stack, file, error),
      );
    }
  };
  await Promise.all(Array.from({ length: FILES_AT_ONCE }, fetchNext));
}

// The load of exactly these images that is still under way, if there is
// one: a curator left the exam before it was all in, and has come back.
function stackUnderWay(imageIds) {
  const stack = stacks.get(imageIds[0]);
  if (!stack || stack.loaded || stack.controller.signal.aborted) return null;
  return isSameImageList(stack.imageIds, imageIds) ? stack : null;
}

function startStack(imageIds, mostVideoBytes) {
  const key = imageIds[0];
  // A load left under way for other images that start with this one (the
  // exam at another Decimation) is taken over.
  stacks.get(key)?.controller.abort();
  const stack = {
    imageIds,
    held: new Set(imageIds),
    controller: new AbortController(),
    loaded: false,
    // How many images have arrived or failed, and the calls that asked for
    // the stack while it loads: each is told as more do.
    settled: 0,
    callers: [],
    checkFits: (dataSet) =>
      checkVideoFits(dataSet, imageIds.length, mostVideoBytes),
  };
  stacks.set(key, stack);
  return stack;
}

// Fetches a stack's first file alone, then the rest behind it. Resolves
// once the first file's first image is in: the stack can be shown.
async function fetchFirstThenRest(stack) {
  const { imageIds } = stack;
  const { signal } = stack.controller;
  const [firstFile, ...laterFiles] = fetchOrder(imagesByFile(imageIds));

  let showFirstImage;
  const firstImageIn = new Promise((resolve) => {
    showFirstImage = resolve;
  });
  const firstFileDone = fetchCounted(firstFile, stack, showFirstImage);
  try {
    // Whichever comes first: its first image, or the file failing (or
    // finishing with every image already here).
    await Promise.race([firstImageIn, firstFileDone]);
  } catch (error) {
    // Unless a newer load of the exam has taken this one's place.
    if (stacks.get(imageIds[0]) === stack) stacks.delete(imageIds[0]);
    if (error instanceof UnreadableDicomError) {
      throw new ExamNotReadError(error.reason);
    }
    throw error;
  }

  // The rest of the first file, then the other files, behind the stack that
  // is now on screen.
  firstFileDone
    .catch((error) => leaveOutUnloaded(stack, firstFile, error))
    .then(() => fetchLaterFiles(stack, laterFiles))
    .then(() => {
      if (signal.aborted) return;
      stack.loaded = true;
      stack.callers.forEach(({ onLoaded }) => onLoaded?.());
      // They have heard the last of it.
      stack.callers = [];
    });
}

/**
 * Load a stack exam, or carry on loading one left half way.
 *
 * A load of the same images that is still under way is joined, not started
 * again: its downloads carry on from where they are, and this call hears of
 * the rest. Starting again stopped every download in progress and fetched
 * those files from their first byte, the whole exam where it is one file.
 *
 * @param {string[]} imageIds Its images: "wadouri:<file url>", with
 *   "?frame=N" for a frame of a file that holds several.
 * @param {object} [options]
 * @param {(settled: number, total: number) => void} [options.onProgress]
 *   Called as images arrive or fail, with how many have.
 * @param {() => void} [options.onLoaded] Called once, when every image has
 *   arrived or failed.
 * @param {number} [options.mostVideoBytes] The most memory a video's
 *   frames may take. A stack that asks for more of them is refused.
 * @returns {Promise<void>} Resolves once the first file's first image is
 *   in: the stack can be shown, and the rest keep arriving (the file's
 *   other frames too, which take a while when they are compressed).
 * @throws {ExamNotReadError} when this loader can't read the first file.
 * @throws {FileDownloadError} when the first file won't download.
 */
export async function loadNativeStack(
  imageIds,
  { onProgress, onLoaded, mostVideoBytes } = {},
) {
  const underWay = stackUnderWay(imageIds);
  const stack = underWay ?? startStack(imageIds, mostVideoBytes);
  stack.callers.push({ onProgress, onLoaded });
  if (underWay) {
    // Where the load it joins has got to.
    onProgress?.(stack.settled, imageIds.length);
  } else {
    stack.shown = fetchFirstThenRest(stack);
  }
  await stack.shown;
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

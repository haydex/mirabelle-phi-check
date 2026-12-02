/**
 * Keeps only the header of a DICOM file once its image is decoded, while the
 * Memory panel's "Free downloaded files" switch is on (lib/savingOptions).
 *
 * The DICOM loader keeps each file it downloads, whole, for as long as its
 * image is cached, because the image's metadata is read from the file's
 * header. The rest of the file, its pixel data, is a second copy of the
 * decoded image: about a third of what a cached exam holds (lib/examMemory).
 * So once a file's image is in the cache, the file is swapped for a copy cut
 * off where its pixel data starts. Every other element is still there, at the
 * same place, so the metadata, the PHI check's header rules and the Explorer
 * read exactly what they read before.
 *
 * A file is left whole if it holds several frames, since its other frames
 * still decode from it, or if anything follows its pixel data, which the cut
 * would lose.
 *
 * A trimmed file can't decode its image again. So every DICOM image load goes
 * through loadImageFromWholeFile, which lets a trimmed file go first: the
 * loader then downloads it again, from the browser's cache when it can.
 */
import * as dicomParser from "dicom-parser";
import { cornerstone, dicomImageLoader } from "@/engine/cornerstoneLink";
import { Enums } from "@/engine/enums";

import { describeError } from "@/lib/describeError";
import { releaseFiles } from "@/lib/examMemory";
import { getSavingOptions, subscribeSavingOptions } from "@/lib/savingOptions";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { cache, eventTarget, imageLoader } = cornerstone;
const { wadouri } = dicomImageLoader;

const PIXEL_DATA = "x7fe00010";
const NUMBER_OF_FRAMES = "x00280008";
// Images arrive in bursts; their files are trimmed together, a moment later.
const TRIM_DELAY_MS = 250;

// The trimmed copies, to tell them from whole files.
const trimmedDataSets = new WeakSet();
// Images cached since the last pass, whose files may be trimmed. Kept while
// the switch is off, so turning it on trims the exams already cached.
const waitingImageIds = new Set();
let timer = null;

function copyItem(item, byteArray) {
  if (!item.dataSet) return { ...item };
  return {
    ...item,
    dataSet: new dicomParser.DataSet(
      item.dataSet.byteArrayParser,
      byteArray,
      copyElements(item.dataSet.elements, byteArray),
    ),
  };
}

// The elements, pointed at `byteArray`. A sequence's items are data sets of
// their own over the same bytes, so they are copied too, or they would keep
// the whole file alive.
function copyElements(elements, byteArray, leftOutTag = null) {
  const copies = {};
  for (const [tag, element] of Object.entries(elements)) {
    if (tag === leftOutTag) continue;
    copies[tag] = element.items
      ? {
          ...element,
          items: element.items.map((item) => copyItem(item, byteArray)),
        }
      : { ...element };
  }
  return copies;
}

/**
 * The file's header alone, as a data set, or null for a file that has to stay
 * whole.
 *
 * @param {object} dataSet a parsed DICOM file
 */
export function headerOnly(dataSet) {
  const pixelData = dataSet.elements[PIXEL_DATA];
  if (!pixelData) return null;
  if ((dataSet.intString(NUMBER_OF_FRAMES) ?? 1) > 1) return null;
  const cut = pixelData.dataOffset;
  const isAllBeforeCut = Object.entries(dataSet.elements).every(
    ([tag, element]) =>
      tag === PIXEL_DATA || element.dataOffset + element.length <= cut,
  );
  if (!isAllBeforeCut) return null;
  const byteArray = dataSet.byteArray.slice(0, cut);
  const header = new dicomParser.DataSet(
    dataSet.byteArrayParser,
    byteArray,
    copyElements(dataSet.elements, byteArray, PIXEL_DATA),
  );
  header.warnings = dataSet.warnings;
  return header;
}

function loadedDataSetOf(url) {
  const { dataSetCacheManager } = wadouri;
  return dataSetCacheManager.isLoaded(url)
    ? dataSetCacheManager.get(url)
    : null;
}

function trimFileOf(imageId) {
  const { url, frame } = wadouri.parseImageId(imageId);
  if (frame !== undefined) return;
  const image = cache.getImage(imageId);
  const dataSet = loadedDataSetOf(url);
  if (!image || !dataSet) return;
  if (!trimmedDataSets.has(dataSet)) {
    const header = headerOnly(dataSet);
    if (!header) return;
    trimmedDataSets.add(header);
    wadouri.dataSetCacheManager.update(url, header);
  }
  // The image holds its file as well.
  image.data = loadedDataSetOf(url);
}

function trimWaitingFiles() {
  timer = null;
  if (!getSavingOptions().dropFiles) {
    // Only what is still cached can be trimmed later.
    waitingImageIds.forEach((imageId) => {
      if (!cache.isLoaded(imageId)) waitingImageIds.delete(imageId);
    });
    return;
  }
  waitingImageIds.forEach((imageId) => {
    try {
      trimFileOf(imageId);
    } catch (error) {
      // The file stays whole: it costs memory, nothing else.
      console.warn(
        "[fileTrimming] couldn't trim a file:",
        describeError(error),
      );
    }
  });
  waitingImageIds.clear();
}

function trimSoon() {
  if (timer === null) timer = setTimeout(trimWaitingFiles, TRIM_DELAY_MS);
}

function onImageCached({ detail }) {
  const imageId = detail?.image?.imageId;
  if (!imageId?.startsWith("wadouri:")) return;
  waitingImageIds.add(imageId);
  trimSoon();
}

// The DICOM loader, for every image not in the cache: a file trimmed to its
// header lets go first, so the loader downloads it whole again.
function loadImageFromWholeFile(imageId, options) {
  const { url } = wadouri.parseImageId(imageId);
  if (trimmedDataSets.has(loadedDataSetOf(url))) releaseFiles([url]);
  return wadouri.loadImage(imageId, options);
}

/**
 * Trim files as their images arrive, and make every DICOM load start from a
 * whole file. Call once, after the DICOM loader's init.
 */
export function installFileTrimming() {
  imageLoader.registerImageLoader("wadouri", loadImageFromWholeFile);
  eventTarget.addEventListener(
    Enums.Events.IMAGE_CACHE_IMAGE_ADDED,
    onImageCached,
  );
  subscribeSavingOptions(trimSoon);
}

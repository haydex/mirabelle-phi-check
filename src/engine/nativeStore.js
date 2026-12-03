/**
 * What Mirabelle's own engine holds in memory: decoded images, the headers
 * of the files they came from, and volumes. Each is kept under the id the
 * app already uses for it.
 */
import { EVENTS, announce } from "./events";

const images = new Map();
// File url -> dicom-parser data set. The whole file while its frames are
// being read, its header alone afterwards.
const headers = new Map();
const volumes = new Map();

export const getImage = (imageId) => images.get(imageId);

export function putImage(image) {
  images.set(image.imageId, image);
  announce(EVENTS.IMAGE_CACHE_IMAGE_ADDED, {
    image: { imageId: image.imageId, image },
  });
  announce(EVENTS.IMAGE_LOADED, { image });
}

export function removeImage(imageId) {
  if (!images.delete(imageId)) return;
  announce(EVENTS.IMAGE_CACHE_IMAGE_REMOVED, { imageId });
}

export const getHeader = (url) => headers.get(url);

/**
 * Reads a file's header as it is held at the time it is asked for. An image
 * keeps one of these for good, and a function keeps everything in the scope
 * it was written in: made here, it keeps the file's address and nothing
 * else. Written where a file is read, it kept the whole file and the frame
 * as stored, so every slice was in memory three times over.
 */
export const headerReader = (url) => () => headers.get(url);

/**
 * Keep a file's header: the whole file while its frames are read, then the
 * header alone. Announced the way Cornerstone's DICOM loader announces its
 * own, so what reads headers as they arrive (the PHI check) hears both.
 */
export function putHeader(url, dataSet) {
  const action = headers.has(url) ? "updated" : "loaded";
  headers.set(url, dataSet);
  announce(EVENTS.DATASET_CACHE_CHANGED, { uri: url, action });
}

export const removeHeader = (url) => headers.delete(url);
/** Each held file's url and data set, for the Memory panel's count. */
export const heldHeaders = () => [...headers.entries()];

export const getVolume = (volumeId) => volumes.get(volumeId);
export const putVolume = (volume) => volumes.set(volume.volumeId, volume);
export const removeVolume = (volumeId) => volumes.delete(volumeId);
export const heldVolumes = () => [...volumes.values()];

/** Bytes of decoded pixels held, for the Memory panel. */
export function heldPixelBytes() {
  let bytes = 0;
  for (const image of images.values()) bytes += image.sizeInBytes;
  return bytes;
}

/** Bytes of one file's header (or whole file, while it is being read). */
export const headerBytesOf = (url) => headers.get(url)?.byteArray?.length ?? 0;

/** Bytes of the files' headers held, for the Memory panel. */
export function heldHeaderBytes() {
  let bytes = 0;
  for (const dataSet of headers.values()) {
    bytes += dataSet.byteArray?.length ?? 0;
  }
  return bytes;
}

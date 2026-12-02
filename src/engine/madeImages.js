/**
 * Images the app makes itself out of others (the Tomo view's slabs), for an
 * exam Mirabelle's own engine shows.
 *
 * Cornerstone has its image loaders for this: one is registered for a kind
 * of image id, and asked whenever a viewport needs such an image. Here
 * whoever makes such images says so the same way, and a pane or the app asks
 * for one by its id. A made image is kept in the engine's store like any
 * other, and whoever made it lets it go (nativeStore.removeImage).
 */
import { getImage, putImage } from "./nativeStore";

// What makes each kind of image, by the scheme its ids start with.
const makers = new Map();
// The images being made now, by id, so one asked for twice is made once.
const beingMade = new Map();

const schemeOf = (imageId) => imageId.substring(0, imageId.indexOf(":"));

function makerOf(imageId) {
  if (typeof imageId !== "string") return undefined;
  const maker = makers.get(schemeOf(imageId));
  return maker?.handles(imageId) ? maker : undefined;
}

/**
 * @param {string} scheme What the image ids start with, before the colon.
 * @param {object} maker
 * @param {(imageId: string) => boolean} maker.handles Whether this id is
 *   one to make here, and not Cornerstone's to load.
 * @param {(imageId: string) => Promise<object>} maker.make The image,
 *   shaped as the engine's own (dicom/nativeImage).
 * @param {(type: string, imageId: string) => object | undefined}
 *   maker.metadata The image's facts by Cornerstone's module names.
 */
export function registerImageMaker(scheme, maker) {
  makers.set(scheme, maker);
}

/** Whether an image is one the app makes for Mirabelle's own engine. */
export const isMadeImage = (imageId) => Boolean(makerOf(imageId));

/**
 * A made image, from the store or made now and kept there.
 *
 * @param {string} imageId One that isMadeImage.
 * @returns {Promise<object>} The image.
 */
export function madeImage(imageId) {
  const held = getImage(imageId);
  if (held) return Promise.resolve(held);
  if (beingMade.has(imageId)) return beingMade.get(imageId);
  const making = makerOf(imageId)
    .make(imageId)
    .then((image) => {
      putImage(image);
      return image;
    })
    .finally(() => beingMade.delete(imageId));
  beingMade.set(imageId, making);
  return making;
}

/** A made image's facts by Cornerstone's module names. */
export const madeImageMetadata = (type, imageId) =>
  makerOf(imageId)?.metadata(type, imageId);

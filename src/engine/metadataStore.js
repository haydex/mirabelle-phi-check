/**
 * Facts about an image that the app itself sets, by image id and kind: the
 * window a NIfTI volume is given while it loads, say. They answer before
 * what a file's own header says.
 */

// imageId -> kind -> value
const extras = new Map();

export function setExtraMetadata(imageId, type, value) {
  if (!extras.has(imageId)) extras.set(imageId, new Map());
  extras.get(imageId).set(type, value);
}

export const extraMetadata = (type, imageId) => extras.get(imageId)?.get(type);

/** Forget what was set for these images (their volume has been let go). */
export function dropExtraMetadata(imageIds) {
  imageIds.forEach((imageId) => extras.delete(imageId));
}

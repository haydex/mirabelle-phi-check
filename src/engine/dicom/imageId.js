/**
 * The app names each image "wadouri:<file url>", with "?frame=N" (from 1)
 * for a frame of a multi-frame file. These take such a name apart, the way
 * Cornerstone's DICOM loader does.
 */

const FRAME_MARK = "frame=";

/**
 * @param {string} imageId
 * @returns {{ scheme: string, url: string, frame: number }} `frame` counts
 *   from 0, and is 0 for a file named without one.
 */
export function parseImageId(imageId) {
  const colon = imageId.indexOf(":");
  const scheme = imageId.substring(0, colon);
  const rest = imageId.substring(colon + 1);
  const mark = rest.indexOf(FRAME_MARK);
  if (mark === -1) return { scheme, url: rest, frame: 0 };
  const number = parseInt(rest.substring(mark + FRAME_MARK.length), 10);
  // The mark follows a "?" or "&", which belongs to it.
  return { scheme, url: rest.substring(0, mark - 1), frame: number - 1 };
}

/** Whether Mirabelle's own loader fetches this kind of image. */
export const isDicomFileId = (imageId) => imageId.startsWith("wadouri:");

/**
 * The order a stack's images (or files) are fetched in: the first, which its
 * pane opens on; the middle one, which is the exam's picture in the app's
 * lists; then the rest in turn.
 *
 * @template T
 * @param {T[]} items in the stack's order
 * @returns {T[]}
 */
export function fetchOrder(items) {
  const middle = Math.floor(items.length / 2);
  // Already first or second.
  if (middle < 2) return items;
  return [
    items[0],
    items[middle],
    ...items.slice(1, middle),
    ...items.slice(middle + 1),
  ];
}

/** Whether two lists name the same images, in the same order. */
export const isSameImageList = (one, other) =>
  one.length === other.length &&
  one.every((imageId, index) => imageId === other[index]);

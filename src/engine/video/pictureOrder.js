/**
 * What the readers of a bare stream's picture order share (h264Order.js,
 * hevcOrder.js).
 *
 * A stream stores its pictures in the order they are decoded, which isn't
 * the order they are shown in: a picture may lean on one shown after it.
 * Each picture says its place with a count, which starts again at a picture
 * nothing later leans past. A decoder hands pictures out by that count, and
 * may leave one out without saying: one shown before the picture decoding
 * started at though stored after it, say. So the pictures that come out
 * can't be counted to tell which is which: each is told by its own count,
 * read from the stream.
 */

/**
 * A stream whose pictures' places can't be read: a kind of stream these
 * readers don't follow, or one that says something they can't go by. A
 * RangeError, as running out of bits is (setBits.js). Its message is this
 * code's own words: it carries nothing of the video.
 */
export class PictureOrderError extends RangeError {
  constructor(what) {
    super(what);
    this.name = "PictureOrderError";
  }
}

// As much of a slice as holds what is read of it, and to spare.
export const SLICE_BYTES_READ = 1024;

/**
 * @param {Array<{ stretch: number, count: number, isNeverShown?: boolean }>}
 *   pictures In the order they are stored. `stretch` numbers the stretches
 *   of the stream the count starts again in.
 * @returns {number[]} Each picture's place in the order they are shown,
 *   from 0. Pictures a decoder never shows are put after all that it does,
 *   so every picture that is shown has the place a player gives it.
 */
export function placesShownAt(pictures) {
  const stored = pictures.map((_, index) => index);
  stored.sort((first, second) => {
    const one = pictures[first];
    const other = pictures[second];
    return (
      Number(one.isNeverShown === true) - Number(other.isNeverShown === true) ||
      one.stretch - other.stretch ||
      one.count - other.count ||
      first - second
    );
  });
  const places = new Array(pictures.length);
  stored.forEach((picture, place) => {
    places[picture] = place;
  });
  return places;
}

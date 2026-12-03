/**
 * Joins the two fields of a frame where an MP4 holds them as two samples.
 *
 * An interlaced H.264 video may store a frame as two pictures, one for each
 * of its fields. An MP4 is meant to hold both in one sample, and some
 * writers (ffmpeg's, copying a stream as it is) give each field a sample of
 * its own. The two are one picture to show: the decoder is handed both
 * together and gives one, so here they become one sample, at the first
 * field's place. Left as two, the video would seem to have twice its
 * frames, and every second one would never come.
 */
import { createH264Order, isOtherFieldOf } from "./h264Order";

const KIND_BITS = 0x1f;
const SLICES = new Set([1, 5]);
// In an H.264 set-up record: where the count of sequence parameter sets is,
// the bits of that byte it takes, and the bits of the byte before it that
// say how many bytes a piece's length is written in, less one.
const SETS_START = 5;
const SEQUENCE_SET_COUNT_BITS = 0x1f;
const LENGTH_BYTES_BITS = 3;

// The parameter sets in the set-up record: a count of sequence sets, each a
// two-byte length and the set, then a count of picture sets the same way.
function setsOf(record) {
  const sets = [];
  let at = SETS_START;
  for (const countBits of [SEQUENCE_SET_COUNT_BITS, 0xff]) {
    const count = record[at] & countBits;
    at += 1;
    for (let set = 0; set < count; set += 1) {
      const length = (record[at] << 8) | record[at + 1];
      sets.push(record.subarray(at + 2, at + 2 + length));
      at += 2 + length;
    }
  }
  if (at > record.length) throw new RangeError("The set-up record ran out");
  return sets;
}

// The pieces of a sample: each a length, in as many bytes as the set-up
// record says, and the piece. Empty ones, which some writers pad with, are
// left out.
function piecesOf(bytes, { offset, size }, lengthBytes) {
  const pieces = [];
  const end = offset + size;
  let at = offset;
  while (at + lengthBytes <= end) {
    let length = 0;
    for (let byte = 0; byte < lengthBytes; byte += 1) {
      length = length * 256 + bytes[at + byte];
    }
    const start = at + lengthBytes;
    if (start + length > end) throw new RangeError("A sample's pieces ran out");
    if (length > 0) pieces.push(bytes.subarray(start, start + length));
    at = start + length;
  }
  return pieces;
}

// What a sample's slices say of fields: what its first slice says of its
// picture (null for a sample with no slice), and whether a later slice is
// of the frame's other field, so that the sample holds both. The sample's
// parameter sets are taken on the way, as its slices may go by them.
function fieldsOf(pieces, order) {
  let first = null;
  let hasBoth = false;
  for (const piece of pieces) {
    if (!SLICES.has(piece[0] & KIND_BITS)) {
      order.takePiece(piece);
    } else {
      const field = order.fieldOf(piece);
      first ??= field;
      hasBoth ||= isOtherFieldOf(first, field);
    }
  }
  return { first, hasBoth };
}

// A field's sample joined to the sample of its frame's first field: one run
// of bytes where the two lie together in the file, else the second kept
// beside the first, for the decoder to be handed one after the other.
function join(frame, sample) {
  if (frame.offset + frame.size === sample.offset) {
    frame.size += sample.size;
  } else {
    frame.rest = { offset: sample.offset, size: sample.size };
  }
}

// Places from 0 again, in the same order: joining leaves gaps.
function placedAgain(samples) {
  const byPlace = [...samples].sort(
    (one, other) => one.shownAt - other.shownAt,
  );
  byPlace.forEach((sample, place) => {
    sample.shownAt = place;
  });
  return samples;
}

/**
 * @param {Array<object>} samples An interlaced H.264 track's samples (see
 *   videoStream.js), in the order they are decoded.
 * @param {Uint8Array} bytes The whole file.
 * @param {Uint8Array} record The track's set-up record, which holds its
 *   parameter sets and says how long a piece's length is.
 * @returns {Array<object>} The samples with each frame's two fields as one:
 *   new ones, each with its place in the order they are shown, from 0. A
 *   frame whose fields don't lie together in the file has the second in
 *   `rest` ({ offset, size }).
 * @throws {RangeError} For samples that can't be read as far as this needs.
 */
export function withFieldsJoined(samples, bytes, record) {
  const order = createH264Order();
  setsOf(record).forEach((set) => order.takePiece(set));
  const lengthBytes = (record[4] & LENGTH_BYTES_BITS) + 1;
  const frames = [];
  // The field the last frame is still short of its other field for.
  let open = null;
  for (const sample of samples) {
    const pieces = piecesOf(bytes, sample, lengthBytes);
    const { first, hasBoth } = fieldsOf(pieces, order);
    if (first !== null && isOtherFieldOf(open, first)) {
      join(frames[frames.length - 1], sample);
      open = null;
    } else {
      frames.push({ ...sample });
      open = first?.isField && !hasBoth ? first : null;
    }
  }
  return placedAgain(frames);
}

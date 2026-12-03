/**
 * The order an HEVC stream's pictures are shown in, read from the stream
 * itself (pictureOrder.js says why).
 *
 * A picture's first slice says the low bits of its count. The high part
 * steps when the low bits pass their end, going by the last picture of the
 * lowest layer in time that others lean on. The count starts again at a
 * picture decoding can start afresh at: every one of two kinds, and of a
 * third kind the first in the stream and one after the stream says a
 * sequence has ended.
 *
 * A picture stored after such a start but shown before it may lean on
 * pictures before the start. Where the start is one that cuts in (pictures
 * before it are missing, or not to be gone by), a decoder never shows those.
 */
import {
  PictureOrderError,
  placesShownAt,
  SLICE_BYTES_READ,
} from "./pictureOrder";
import { readerOfBits, withoutPadding } from "./setBits";

// What a piece is, from the six bits after its first byte's first.
const kindOf = (piece) => (piece[0] >> 1) & 0x3f;
// The layer in time a piece is of, from 0: the last three bits of its
// second byte, said as one more.
const timeLayerOf = (piece) => (piece[1] & 7) - 1;
const HEADER_BYTES = 2;
const SEQUENCE_SET = 33;
const PICTURE_SET = 34;
const END_OF_SEQUENCE = 36;
// Pictures decoding can start at lie between these kinds. Of them a fresh
// start (two kinds) has nothing shown before it that is stored after it,
// and a clean start (one kind) may.
const FIRST_START = 16;
const LAST_START = 23;
const FRESH_STARTS = [19, 20];
const CLEAN_START = 21;
// Pictures stored after a start and shown before it: those that lean only
// on it (two kinds), and those that may lean on pictures before it (two).
const FIRST_SHOWN_BEFORE_START = 6;
const LAST_SHOWN_BEFORE_START = 9;
const LEANING_PAST_START = [8, 9];
const MOST_BITS = 16;
// What a sequence parameter set says of the stream's profile and level,
// in bits: for the whole stream, and for one layer in time its profile (the
// same without the level) and its level.
const PROFILE_AND_LEVEL_BITS = 96;
const LAYER_PROFILE_BITS = 88;
const LAYER_LEVEL_BITS = 8;

function skipBits(read, count) {
  for (let left = count; left > 0; left -= 32) read.bits(Math.min(left, 32));
}

// The profile and level of the stream, and of each layer in time below the
// highest where the set says them: two switches for each such layer first
// (and padding up to eight layers' worth), then what they switch on.
function skipProfileAndLevel(read, layersBelowHighest) {
  skipBits(read, PROFILE_AND_LEVEL_BITS);
  const layers = [];
  for (let layer = 0; layer < layersBelowHighest; layer += 1) {
    layers.push({ hasProfile: read.bit() === 1, hasLevel: read.bit() === 1 });
  }
  if (layersBelowHighest > 0) skipBits(read, 2 * (8 - layersBelowHighest));
  for (const { hasProfile, hasLevel } of layers) {
    if (hasProfile) skipBits(read, LAYER_PROFILE_BITS);
    if (hasLevel) skipBits(read, LAYER_LEVEL_BITS);
  }
}

// A sequence parameter set, as far as the size of the low bits of a count.
// Before it: the set of the whole video it goes with, how many layers in
// time, the profile and level, the set's own number, how colour samples are
// laid out, the size of a picture, what is cut off its edges, and how many
// bits a sample has.
function sequenceSetIn(read) {
  read.bits(4);
  const layersBelowHighest = read.bits(3);
  read.bit();
  skipProfileAndLevel(read, layersBelowHighest);
  const id = read.unsigned();
  const hasSeparatePlanes = read.unsigned() === 3 && read.bit() === 1;
  read.unsigned();
  read.unsigned();
  const isCropped = read.bit() === 1;
  for (let edge = 0; isCropped && edge < 4; edge += 1) read.unsigned();
  read.unsigned();
  read.unsigned();
  const countBits = read.unsigned() + 4;
  if (countBits > MOST_BITS) {
    throw new PictureOrderError("too many bits to a count");
  }
  return { id, hasSeparatePlanes, countBits };
}

// A picture parameter set, as far as what a slice's start goes by. A
// switch for slices that go by the one before them comes between.
function pictureSetIn(read) {
  const id = read.unsigned();
  const sequenceSet = read.unsigned();
  read.bit();
  return {
    id,
    sequenceSet,
    saysWhetherShown: read.bit() === 1,
    spareBits: read.bits(3),
  };
}

// A picture, from its first slice: whether it is the picture's first slice
// comes first, then for a start whether the pictures still waiting to be
// shown are dropped, and the slice's picture parameter set. After the bits
// kept spare and what the slice leans on come whether the picture is shown,
// where the set says, and the low bits of its count, which a fresh start
// has none of.
function pictureIn(read, kind, setOf) {
  const isFirstSlice = read.bit() === 1;
  if (!isFirstSlice) throw new PictureOrderError("a picture cut short");
  const isStart = kind >= FIRST_START && kind <= LAST_START;
  const dropsWaiting = isStart && read.bit() === 1;
  const { pictureSet, sequenceSet } = setOf(read.unsigned());
  skipBits(read, pictureSet.spareBits);
  read.unsigned();
  if (pictureSet.saysWhetherShown && read.bit() === 0) {
    throw new PictureOrderError("a picture that isn't to be shown");
  }
  if (sequenceSet.hasSeparatePlanes) read.bits(2);
  const isFresh = FRESH_STARTS.includes(kind);
  return {
    kind,
    dropsWaiting,
    span: 2 ** sequenceSet.countBits,
    low: isFresh ? 0 : read.bits(sequenceSet.countBits),
  };
}

// Whether a picture is one the count of later pictures goes by: of the
// lowest layer in time, leant on by others of its layer (the kinds that
// aren't are the even ones below the starts), and not shown before a start
// it is stored after.
const isGoneBy = ({ kind, timeLayer }) =>
  timeLayer === 0 &&
  (kind >= FIRST_START || kind % 2 === 1) &&
  (kind < FIRST_SHOWN_BEFORE_START || kind > LAST_SHOWN_BEFORE_START);

/**
 * @param {object[]} pictures What `pictureOf` gave for each picture, in the
 *   order they are stored.
 * @returns {Array<{ joinsBefore: boolean, shownAt: number }>} For each, its
 *   place in the order they are shown, from 0; `joinsBefore` is never true
 *   (it is for H.264's fields: h264Order.js). Pictures a decoder never
 *   shows come after all that it does.
 */
function shownOrder(pictures) {
  let stretch = -1;
  let high = 0;
  let low = 0;
  // Whether the last start cut in: what is stored after it and leans past
  // it is never shown.
  let lastStartCutIn = false;
  const counted = pictures.map((picture, index) => {
    const { kind, span } = picture;
    const isStart = kind >= FIRST_START && kind <= LAST_START;
    const isCleanStart = kind === CLEAN_START;
    const startsAgain =
      isStart && (!isCleanStart || index === 0 || picture.followsEnd);
    // A start may have the decoder drop the pictures still waiting to be
    // shown: it says so, and a clean start after the end of a sequence
    // always does. Which pictures those are isn't the stream's to say, so
    // the places of the pictures after them can't be told.
    const dropsWaiting = picture.dropsWaiting || isCleanStart;
    if (startsAgain && index > 0 && dropsWaiting) {
      throw new PictureOrderError("a start that drops pictures unshown");
    }
    let ownHigh = high;
    if (startsAgain) {
      stretch += 1;
      ownHigh = 0;
    } else if (picture.low < low && low - picture.low >= span / 2) {
      ownHigh += span;
    } else if (picture.low > low && picture.low - low > span / 2) {
      ownHigh -= span;
    }
    if (isGoneBy(picture)) {
      high = ownHigh;
      low = picture.low;
    }
    if (isStart) lastStartCutIn = startsAgain && !FRESH_STARTS.includes(kind);
    return {
      stretch,
      count: ownHigh + picture.low,
      isNeverShown: lastStartCutIn && LEANING_PAST_START.includes(kind),
    };
  });
  return placesShownAt(counted).map((shownAt) => ({
    joinsBefore: false,
    shownAt,
  }));
}

const bitsOf = (piece) =>
  readerOfBits(
    withoutPadding(
      piece.subarray(HEADER_BYTES, HEADER_BYTES + SLICE_BYTES_READ),
    ),
  );

/**
 * Reads one stream's picture order: handed the stream's pieces as they
 * come, each from its two header bytes.
 *
 * @returns {{ takePiece: (piece: Uint8Array) => void,
 *   pictureOf: (slice: Uint8Array) => object,
 *   shownOrder: typeof shownOrder, isInterlaced: () => boolean }}
 *   `takePiece` for every piece that isn't a slice (the parameter sets and
 *   the ends of sequences among them are kept), `pictureOf` for the first
 *   slice of each picture, `shownOrder` for all the pictures at the end.
 *   `isInterlaced` is always false: an HEVC stream's fields are pictures of
 *   their own to show.
 * @throws {RangeError} from any of them, for a stream whose order can't be
 *   read (a PictureOrderError), or that ends mid-number.
 */
export function createHevcOrder() {
  const sequenceSets = new Map();
  const pictureSets = new Map();
  let hasEndedSequence = false;

  function takePiece(piece) {
    const kind = kindOf(piece);
    if (kind === SEQUENCE_SET) {
      const set = sequenceSetIn(bitsOf(piece));
      sequenceSets.set(set.id, set);
    } else if (kind === PICTURE_SET) {
      const set = pictureSetIn(bitsOf(piece));
      pictureSets.set(set.id, set);
    } else if (kind === END_OF_SEQUENCE) {
      hasEndedSequence = true;
    }
  }

  // The sets a slice goes by: the picture parameter set it names, and the
  // sequence parameter set that one names.
  function setOf(id) {
    const pictureSet = pictureSets.get(id);
    const sequenceSet = sequenceSets.get(pictureSet?.sequenceSet);
    if (!sequenceSet) throw new PictureOrderError("a set the stream lacks");
    return { pictureSet, sequenceSet };
  }

  function pictureOf(slice) {
    const picture = pictureIn(bitsOf(slice), kindOf(slice), setOf);
    picture.timeLayer = timeLayerOf(slice);
    picture.followsEnd = hasEndedSequence;
    hasEndedSequence = false;
    return picture;
  }

  return { takePiece, pictureOf, shownOrder, isInterlaced: () => false };
}

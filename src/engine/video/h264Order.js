/**
 * The order an H.264 stream's pictures are shown in, read from the stream
 * itself (pictureOrder.js says why).
 *
 * A picture's first slice says its count in the way the stream's sequence
 * parameter set picks, one of three: the low bits of the count, a step from
 * the count its frame number gives, or nothing, the count then being its
 * frame number. The count starts again at a picture decoding can start
 * afresh at, and at one that says so among the marks it leaves for the
 * pictures after it.
 *
 * An interlaced stream may store a frame as two pictures, one for each of
 * its fields, and change from one frame to the next. The two are one
 * picture to show: the decoder is handed both together and gives one.
 */
import { PROFILES_WITH_SAMPLE_LAYOUT, skipSampleLayout } from "./h264Colours";
import {
  PictureOrderError,
  placesShownAt,
  SLICE_BYTES_READ,
} from "./pictureOrder";
import { readerOfBits, withoutPadding } from "./setBits";

// What a piece is, from the low bits of its first byte.
const KIND_BITS = 0x1f;
const FRESH_START = 5;
const SEQUENCE_SET = 7;
const PICTURE_SET = 8;
// The bits of a piece's first byte that say whether later pictures lean on
// it.
const LEANT_ON_BITS = 0x60;
// What a slice's blocks lean on: pictures shown before them (0, and 3 where
// streams are switched between), pictures before and after (1), or none (2,
// and 4).
const KINDS_OF_SLICE = 5;
const LEANS_BOTH_WAYS = 1;
const LEANS_ON_NONE = 2;
const SWITCHES_ON_NONE = 4;
// More than a stream may say of each.
const MOST_BITS = 16;
const MOST_STEPS_IN_CYCLE = 255;
const MOST_LEANT_ON = 32;
const MOST_CHANGES = 70;

// A number of bits, which a set says as four fewer.
function bitsSaid(read) {
  const bits = read.unsigned() + 4;
  if (bits > MOST_BITS)
    throw new PictureOrderError("too many bits to a number");
  return bits;
}

// The way a stream counts its pictures, and what that way goes by.
function countingIn(read) {
  const way = read.unsigned();
  if (way === 0) return { way, countBits: bitsSaid(read) };
  if (way === 2) return { way };
  if (way !== 1) throw new PictureOrderError("an unknown way of counting");
  const isAlwaysAsExpected = read.bit() === 1;
  const stepWhenNotLeantOn = read.signed();
  const stepToBottomField = read.signed();
  const steps = read.unsigned();
  if (steps > MOST_STEPS_IN_CYCLE) {
    throw new PictureOrderError("too long a cycle of steps");
  }
  return {
    way,
    isAlwaysAsExpected,
    stepWhenNotLeantOn,
    stepToBottomField,
    stepsOfCycle: Array.from({ length: steps }, () => read.signed()),
  };
}

// A sequence parameter set, as far as whether pictures may be fields. After
// its counting come how many pictures are leant on, whether frame numbers
// may skip, and the size of a picture.
function sequenceSetIn(read) {
  const profile = read.bits(8);
  read.bits(16);
  const id = read.unsigned();
  const layout = PROFILES_WITH_SAMPLE_LAYOUT.has(profile)
    ? skipSampleLayout(read)
    : { chromaFormat: 1, hasSeparatePlanes: false };
  const frameNumberBits = bitsSaid(read);
  const counting = countingIn(read);
  read.unsigned();
  read.bit();
  read.unsigned();
  read.unsigned();
  return {
    id,
    hasSeparatePlanes: layout.hasSeparatePlanes,
    hasColourWeights: layout.chromaFormat !== 0 && !layout.hasSeparatePlanes,
    frameNumberBits,
    counting,
    hasWholeFramesOnly: read.bit() === 1,
  };
}

// A picture parameter set, as far as what a slice's start goes by. Between
// the weights and the last of these come three numbers for how finely
// blocks are kept and two switches.
function pictureSetIn(read) {
  const id = read.unsigned();
  const sequenceSet = read.unsigned();
  read.bit();
  const saysBottomCount = read.bit() === 1;
  // A picture cut into groups of slices says more here, of several kinds,
  // and no decoder a browser has shows one.
  if (read.unsigned() > 0) throw new PictureOrderError("groups of slices");
  const leantOnUnlessSaid = [read.unsigned() + 1, read.unsigned() + 1];
  const hasWeights = read.bit() === 1;
  const hasWeightsBothWays = read.bits(2) === 1;
  read.signed();
  read.signed();
  read.signed();
  read.bit();
  read.bit();
  return {
    id,
    sequenceSet,
    saysBottomCount,
    leantOnUnlessSaid,
    hasWeights,
    hasWeightsBothWays,
    saysSpareCopies: read.bit() === 1,
  };
}

// What a slice says of its picture's count, in its stream's way. A whole
// frame may say its bottom field's count as well as its top field's.
function countSaidIn(read, counting, saysBottomToo) {
  const said = { low: 0, toBottom: 0, steps: [0, 0] };
  if (counting.way === 0) {
    said.low = read.bits(counting.countBits);
    if (saysBottomToo) said.toBottom = read.signed();
  } else if (counting.way === 1 && !counting.isAlwaysAsExpected) {
    said.steps[0] = read.signed();
    if (saysBottomToo) said.steps[1] = read.signed();
  }
  return said;
}

const leansOnPictures = (leans) =>
  leans !== LEANS_ON_NONE && leans !== SWITCHES_ON_NONE;

// How many pictures each of the slice's two lists of pictures leant on
// holds: what its picture parameter set says, unless the slice says.
function leantOnIn(read, leans, unlessSaid) {
  if (!leansOnPictures(leans) || read.bit() === 0) return unlessSaid;
  const before = read.unsigned() + 1;
  const after = leans === LEANS_BOTH_WAYS ? read.unsigned() + 1 : 0;
  if (before > MOST_LEANT_ON || after > MOST_LEANT_ON) {
    throw new PictureOrderError("too many pictures leant on");
  }
  return [before, after];
}

// The changes a slice makes to one list of pictures leant on: each a kind
// and a number, until a kind that ends them.
function skipChangesToList(read) {
  const hasChanges = read.bit() === 1;
  if (!hasChanges) return;
  for (let change = 0; change < MOST_CHANGES; change += 1) {
    if (read.unsigned() === 3) return;
    read.unsigned();
  }
  throw new PictureOrderError("changes to a list that don't end");
}

function skipChangesToLists(read, leans) {
  if (leansOnPictures(leans)) skipChangesToList(read);
  if (leans === LEANS_BOTH_WAYS) skipChangesToList(read);
}

// The weights a slice gives each picture of one list: a pair for
// brightness, and two pairs for colour where the stream has colour.
function skipWeightsOfList(read, pictures, hasColour) {
  for (let picture = 0; picture < pictures; picture += 1) {
    if (read.bit() === 1) {
      read.signed();
      read.signed();
    }
    if (hasColour && read.bit() === 1) {
      for (let number = 0; number < 4; number += 1) read.signed();
    }
  }
}

function skipWeights(read, leans, leantOn, hasColour) {
  read.unsigned();
  if (hasColour) read.unsigned();
  skipWeightsOfList(read, leantOn[0], hasColour);
  if (leans === LEANS_BOTH_WAYS) skipWeightsOfList(read, leantOn[1], hasColour);
}

// The marks a slice leaves on the pictures kept to lean on, each a kind and
// up to two numbers, until a nought. Gives whether one of them (5) starts
// the count again.
function marksStartCountAgain(read) {
  const hasMarks = read.bit() === 1;
  if (!hasMarks) return false;
  let startsAgain = false;
  for (let mark = 0; mark < MOST_CHANGES; mark += 1) {
    const kind = read.unsigned();
    if (kind === 0) return startsAgain;
    if (kind === 5) startsAgain = true;
    if (kind === 1 || kind === 3) read.unsigned();
    if (kind === 2) read.unsigned();
    if (kind === 3 || kind === 6) read.unsigned();
    if (kind === 4) read.unsigned();
  }
  throw new PictureOrderError("marks that don't end");
}

// Whether a slice of a picture leant on starts the count again. Its marks
// come after whether its blocks' movements are guessed from their
// neighbours, its lists of pictures leant on, and their weights.
function startsCountAgainIn(read, leans, pictureSet, sequenceSet) {
  if (leans === LEANS_BOTH_WAYS) read.bit();
  const leantOn = leantOnIn(read, leans, pictureSet.leantOnUnlessSaid);
  skipChangesToLists(read, leans);
  const hasWeights =
    leans === LEANS_BOTH_WAYS
      ? pictureSet.hasWeightsBothWays
      : pictureSet.hasWeights && leansOnPictures(leans);
  if (hasWeights) {
    skipWeights(read, leans, leantOn, sequenceSet.hasColourWeights);
  }
  return marksStartCountAgain(read);
}

// Whether a fresh start has the decoder drop the pictures still waiting to
// be shown. It leans on no picture, so what it says of the pictures kept to
// lean on comes next, and starts with that.
function dropsWaitingIn(read, leans) {
  if (leansOnPictures(leans)) {
    throw new PictureOrderError("a fresh start that leans on pictures");
  }
  return read.bit() === 1;
}

// The start of a slice, as far as which frame its picture is of and
// whether it is one of the frame's fields: its first block's place, what
// the slice leans on and its picture parameter set come first.
function fieldIn(read, firstByte, setOf) {
  const isFresh = (firstByte & KIND_BITS) === FRESH_START;
  const isLeantOn = (firstByte & LEANT_ON_BITS) !== 0;
  read.unsigned();
  const leans = read.unsigned() % KINDS_OF_SLICE;
  const { pictureSet, sequenceSet } = setOf(read.unsigned());
  if (sequenceSet.hasSeparatePlanes) read.bits(2);
  const frameNumber = read.bits(sequenceSet.frameNumberBits);
  const isField = !sequenceSet.hasWholeFramesOnly && read.bit() === 1;
  const isBottom = isField && read.bit() === 1;
  return {
    pictureSet,
    sequenceSet,
    leans,
    isFresh,
    isLeantOn,
    frameNumber,
    isField,
    isBottom,
  };
}

// A picture, from the start of its first slice: after which field it is, a
// fresh start is numbered (to tell it from the next one), then come what
// the slice says of its count and whether it is a spare copy.
function pictureIn(read, firstByte, setOf) {
  const { pictureSet, leans, ...field } = fieldIn(read, firstByte, setOf);
  const { sequenceSet, isFresh, isLeantOn, isField } = field;
  if (isFresh) read.unsigned();
  const saysBottomToo = pictureSet.saysBottomCount && !isField;
  const said = countSaidIn(read, sequenceSet.counting, saysBottomToo);
  const isSpareCopy = pictureSet.saysSpareCopies && read.unsigned() > 0;
  const mayStartAgain = isLeantOn && !isFresh && !isSpareCopy;
  return {
    ...field,
    said,
    isSpareCopy,
    dropsWaiting: isFresh && !isSpareCopy && dropsWaitingIn(read, leans),
    startsCountAgain:
      mayStartAgain && startsCountAgainIn(read, leans, pictureSet, sequenceSet),
  };
}

// The count its frame number gives a picture, in the second way of
// counting: frame numbers go round a cycle of steps.
function countExpected(picture, counting, frameNumbersPast) {
  const { stepsOfCycle } = counting;
  let frames =
    stepsOfCycle.length > 0 ? frameNumbersPast + picture.frameNumber : 0;
  if (!picture.isLeantOn && frames > 0) frames -= 1;
  let expected = 0;
  if (frames > 0) {
    const wholeCycles = Math.floor((frames - 1) / stepsOfCycle.length);
    const intoCycle = (frames - 1) % stepsOfCycle.length;
    const stepOfCycle = stepsOfCycle.reduce((sum, step) => sum + step, 0);
    expected = wholeCycles * stepOfCycle;
    for (let step = 0; step <= intoCycle; step += 1) {
      expected += stepsOfCycle[step];
    }
  }
  return picture.isLeantOn ? expected : expected + counting.stepWhenNotLeantOn;
}

// A picture's count in the second way: the count expected and the steps it
// says from it. A whole frame goes by the lower of its two fields' counts.
function countByExpected(picture, counting, frameNumbersPast) {
  const expected = countExpected(picture, counting, frameNumbersPast);
  const [step, stepOfBottom] = picture.said.steps;
  if (picture.isBottom) return expected + counting.stepToBottomField + step;
  const top = expected + step;
  if (picture.isField) return top;
  return Math.min(top, top + counting.stepToBottomField + stepOfBottom);
}

// Gives each picture, taken in the order stored, the stretch of the stream
// its count belongs to and its count.
function createCounter() {
  // What the next picture's count goes by: the stretch under way, the high
  // and low parts of the count of the last picture leant on, the last
  // picture's frame number, and how far frame numbers have run each time
  // they went back to nought.
  let stretch = -1;
  let high = 0;
  let low = 0;
  let frameNumber = 0;
  let frameNumbersPast = 0;

  function startAgain(lowLeft) {
    stretch += 1;
    high = 0;
    low = lowLeft;
    frameNumber = 0;
    frameNumbersPast = 0;
  }

  // The first way: the low bits are said, and the high part steps when the
  // low bits pass their end, either way. A whole frame goes by the lower of
  // its two fields' counts.
  function countByLowBits(picture, countBits) {
    const span = 2 ** countBits;
    const saidLow = picture.said.low;
    let ownHigh = high;
    if (saidLow < low && low - saidLow >= span / 2) ownHigh += span;
    else if (saidLow > low && saidLow - low > span / 2) ownHigh -= span;
    if (picture.isLeantOn) {
      high = ownHigh;
      low = saidLow;
    }
    const count = ownHigh + saidLow;
    return Math.min(count, count + picture.said.toBottom);
  }

  // The third way: pictures are shown in the order stored, one not leant on
  // just before the next frame number's.
  function countByFrameNumber(picture) {
    if (picture.isFresh) return 0;
    const twice = 2 * (frameNumbersPast + picture.frameNumber);
    return picture.isLeantOn ? twice : twice - 1;
  }

  function countInItsWay(picture) {
    const { counting } = picture.sequenceSet;
    if (counting.way === 0) return countByLowBits(picture, counting.countBits);
    if (counting.way === 2) return countByFrameNumber(picture);
    return countByExpected(picture, counting, frameNumbersPast);
  }

  return function countOf(picture) {
    if (picture.isFresh) {
      startAgain(0);
    } else if (frameNumber > picture.frameNumber) {
      frameNumbersPast += 2 ** picture.sequenceSet.frameNumberBits;
    }
    frameNumber = picture.frameNumber;
    const count = countInItsWay(picture);
    if (!picture.startsCountAgain) return { stretch, count };
    // Everything before this picture is shown before it, and its own count
    // becomes nought. A whole frame's top field keeps how far it was above
    // the bottom field's, for the next picture to go by.
    startAgain(picture.isField ? 0 : Math.max(0, -picture.said.toBottom));
    return { stretch, count: 0 };
  };
}

/**
 * @param {object | null} field A field no other field has joined yet (what
 *   `pictureOf` or `fieldOf` gave for it), or null.
 * @param {object} picture What one of those gave for the picture after it.
 * @returns {boolean} Whether the picture is the other field of the frame
 *   that field began. A fresh start is always a frame's first field.
 */
export const isOtherFieldOf = (field, picture) =>
  field !== null &&
  picture.isField &&
  !picture.isFresh &&
  field.frameNumber === picture.frameNumber &&
  field.isBottom !== picture.isBottom;

/**
 * @param {object[]} pictures What `pictureOf` gave for each picture, in the
 *   order they are stored.
 * @returns {Array<{ joinsBefore: boolean, shownAt: number }>} For each:
 *   whether it belongs to the picture to show that the one before it
 *   started (a frame's other field, or a spare copy of a picture), and that
 *   picture's place in the order they are shown, from 0.
 */
function shownOrder(pictures) {
  const countOf = createCounter();
  // The pictures to show, and which of them each stored picture is of.
  const shown = [];
  const order = [];
  for (const picture of pictures) {
    const before = shown[shown.length - 1];
    // Which pictures a start drops unshown isn't the stream's to say, so
    // the places of the pictures after them can't be told.
    if (picture.dropsWaiting && before !== undefined) {
      throw new PictureOrderError("a start that drops pictures unshown");
    }
    const isSpareCopy = picture.isSpareCopy && before !== undefined;
    const counted = isSpareCopy ? null : countOf(picture);
    const joinsBefore =
      isSpareCopy ||
      (before !== undefined && isOtherFieldOf(before.openField, picture));
    if (joinsBefore && counted) {
      const isSameStretch = counted.stretch === before.stretch;
      before.count = isSameStretch
        ? Math.min(before.count, counted.count)
        : counted.count;
      before.stretch = counted.stretch;
      before.openField = null;
    }
    if (!joinsBefore) {
      shown.push({ ...counted, openField: picture.isField ? picture : null });
    }
    order.push({ joinsBefore, of: shown.length - 1 });
  }
  const places = placesShownAt(shown);
  return order.map(({ joinsBefore, of }) => ({
    joinsBefore,
    shownAt: places[of],
  }));
}

// As much of a slice as says which field its picture is, and to spare.
const FIELD_BYTES_READ = 32;

const bitsOf = (piece, most = SLICE_BYTES_READ) =>
  readerOfBits(withoutPadding(piece.subarray(1, 1 + most)));

/**
 * Reads one stream's picture order: handed the stream's pieces as they
 * come, each from its one header byte.
 *
 * @returns {{ takePiece: (piece: Uint8Array) => void,
 *   pictureOf: (slice: Uint8Array) => object,
 *   fieldOf: (slice: Uint8Array) => object,
 *   shownOrder: typeof shownOrder, isInterlaced: () => boolean }}
 *   `takePiece` for every piece that isn't a slice (the parameter sets
 *   among them are kept), `pictureOf` for the first slice of each picture,
 *   `shownOrder` for all the pictures at the end. `fieldOf` reads less of a
 *   slice than `pictureOf`: which frame its picture is of and which field,
 *   for isOtherFieldOf. `isInterlaced`: whether the stream's frames may be
 *   stored as fields, or with their blocks split into fields.
 * @throws {RangeError} from any of them, for a stream whose order can't be
 *   read (a PictureOrderError), or that ends mid-number.
 */
export function createH264Order() {
  const sequenceSets = new Map();
  const pictureSets = new Map();
  let hasInterlacedSet = false;

  function takePiece(piece) {
    const kind = piece[0] & KIND_BITS;
    if (kind === SEQUENCE_SET) {
      const set = sequenceSetIn(bitsOf(piece));
      sequenceSets.set(set.id, set);
      hasInterlacedSet ||= !set.hasWholeFramesOnly;
    } else if (kind === PICTURE_SET) {
      const set = pictureSetIn(bitsOf(piece));
      pictureSets.set(set.id, set);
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

  return {
    takePiece,
    pictureOf: (slice) => pictureIn(bitsOf(slice), slice[0], setOf),
    fieldOf: (slice) =>
      fieldIn(bitsOf(slice, FIELD_BYTES_READ), slice[0], setOf),
    shownOrder,
    isInterlaced: () => hasInterlacedSet,
  };
}

/**
 * @param {Uint8Array} sequenceSet The set, from its one header byte.
 * @returns {boolean} Whether its stream's frames may be stored as fields,
 *   or with their blocks split into fields. False for a set that ends too
 *   soon to say.
 */
export function h264SetIsInterlaced(sequenceSet) {
  try {
    return !sequenceSetIn(bitsOf(sequenceSet)).hasWholeFramesOnly;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    console.warn("[engine] a video's parameter set ended before its fields");
    return false;
  }
}

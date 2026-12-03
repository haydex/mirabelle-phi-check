/**
 * What an H.264 stream says of its own colours, from its sequence parameter
 * set: whether it names them, and whether its samples use the full range of
 * numbers.
 *
 * A decoder reads the colours a stream names. For a stream that names none
 * each decoder guesses its own way: the same pictures came out in two
 * different colours from one browser's two H.264 decoders. So the reader
 * says what unnamed colours are taken to be (videoReader.js), and this
 * tells it when to.
 */
import { readerOfBits, withoutPadding } from "./setBits";

// The profiles whose sets say how their colour samples are laid out.
export const PROFILES_WITH_SAMPLE_LAYOUT = new Set([
  100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135,
]);
const ANY_SHAPE_OF_PIXEL = 255;
const MATRIX_NOT_SAID = 2;

// One list of scaling numbers: each says how far it is from the one before,
// until one says the rest stay the same.
function skipScalingList(read, length) {
  let last = 8;
  let next = 8;
  for (let entry = 0; entry < length; entry += 1) {
    if (next !== 0) next = (last + read.signed() + 256) % 256;
    last = next === 0 ? last : next;
  }
}

// Gives what a slice's start then goes by (h264Order.js): how the colour
// samples are laid out, and whether the three colour planes are coded as
// pictures of their own.
export function skipSampleLayout(read) {
  const chromaFormat = read.unsigned();
  const layout = {
    chromaFormat,
    hasSeparatePlanes: chromaFormat === 3 && read.bit() === 1,
  };
  read.unsigned();
  read.unsigned();
  read.bit();
  const hasScalingLists = read.bit() === 1;
  if (!hasScalingLists) return layout;
  const lists = chromaFormat === 3 ? 12 : 8;
  for (let list = 0; list < lists; list += 1) {
    if (read.bit()) skipScalingList(read, list < 6 ? 16 : 64);
  }
  return layout;
}

// How the order pictures are shown in is counted: one of three ways.
function skipPictureOrder(read) {
  const way = read.unsigned();
  if (way === 0) read.unsigned();
  if (way !== 1) return;
  read.bit();
  read.signed();
  read.signed();
  const cycle = read.unsigned();
  for (let entry = 0; entry < cycle; entry += 1) read.signed();
}

// How many pictures are leant on, the size of a picture, and how much of it
// is cut off at the edges.
function skipPictureSize(read) {
  read.unsigned();
  read.bit();
  read.unsigned();
  read.unsigned();
  const isWholeFramesOnly = read.bit() === 1;
  if (!isWholeFramesOnly) read.bit();
  read.bit();
  const isCropped = read.bit() === 1;
  if (!isCropped) return;
  for (let edge = 0; edge < 4; edge += 1) read.unsigned();
}

// The set's optional last part starts with the shape of a pixel and how
// the picture's edges are to be shown; what it says of colours comes next.
function coloursAfterPictureSize(read) {
  const hasPixelShape = read.bit() === 1;
  if (hasPixelShape && read.bits(8) === ANY_SHAPE_OF_PIXEL) read.bits(32);
  const hasEdgeAdvice = read.bit() === 1;
  if (hasEdgeAdvice) read.bit();
  const saysKindOfSignal = read.bit() === 1;
  if (!saysKindOfSignal) return { described: false };
  read.bits(3);
  const fullRange = read.bit() === 1;
  const namesColours = read.bit() === 1;
  if (!namesColours) return { described: false, fullRange };
  // Primaries, transfer, then the matrix, which a stream may name as
  // "not said": that is the one the picture's colours turn on.
  read.bits(16);
  return { described: read.bits(8) !== MATRIX_NOT_SAID, fullRange };
}

function coloursIn(read) {
  const profile = read.bits(8);
  read.bits(16);
  read.unsigned();
  if (PROFILES_WITH_SAMPLE_LAYOUT.has(profile)) skipSampleLayout(read);
  read.unsigned();
  skipPictureOrder(read);
  skipPictureSize(read);
  const hasLastPart = read.bit() === 1;
  return hasLastPart ? coloursAfterPictureSize(read) : { described: false };
}

/**
 * @param {Uint8Array} sequenceSet The set, from its one header byte.
 * @returns {{ described: boolean, fullRange?: boolean } | null} Whether the
 *   stream names its colours (primaries, transfer and matrix), and whether
 *   it says its samples use the full range. Null for a set that ends before
 *   it gets that far: nothing is then known of the stream's colours.
 */
export function h264ColoursSaid(sequenceSet) {
  try {
    return coloursIn(readerOfBits(withoutPadding(sequenceSet.subarray(1))));
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    console.warn("[engine] a video's parameter set ended before its colours");
    return null;
  }
}

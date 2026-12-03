/**
 * Reads a bare H.264 or HEVC stream ("Annex B": no file around it, its
 * pieces set apart by start codes) into the pictures it holds.
 *
 * A piece is a parameter set (how to decode what follows), a slice of a
 * picture, or something beside the picture. The pieces of one picture and
 * what goes before it make an access unit, which is what the decoder is
 * handed at a time.
 *
 * Nothing around such a stream says in what order its pictures are shown.
 * Each picture says it itself, with a count, which is read here
 * (pictureOrder.js): the decoder hands pictures out in that order, and
 * each is told from the others by its place in it. An interlaced H.264
 * stream may store a frame as two pictures, one for each of its fields:
 * the two go to the decoder together, as the one picture they show.
 */
import { h264ColoursSaid } from "./h264Colours";
import { createH264Order } from "./h264Order";
import { createHevcOrder } from "./hevcOrder";
import { withoutPadding } from "./setBits";

// A piece of an HEVC stream's layer above the first (another view, say) is
// no part of the video read here: it goes with the pieces around it.
const OF_ANOTHER_LAYER = 63;
const isOfFirstLayer = (bytes, at) =>
  (bytes[at] & 1) === 0 && bytes[at + 1] >> 3 === 0;

// What a piece is, from its first byte (H.264) or first two (HEVC).
const KINDS = {
  h264: {
    headerBytes: 1,
    createOrder: createH264Order,
    typeOf: (bytes, at) => bytes[at] & 0x1f,
    // A whole slice of a picture. (A slice split into partitions, which
    // hardly any stream has, counts with the pieces around it.)
    isSlice: (type) => type === 1 || type === 5,
    // An IDR picture: nothing after it leans on anything before it.
    isKey: (type) => type === 5,
    isRestartPoint: (type) => type === 5,
    // Parameter sets, extra information and the mark between pictures: all
    // belong to the picture that follows.
    startsUnit: (type) => type >= 6 && type <= 9,
    isParameterSet: (type) => type === 7 || type === 8,
    isSequenceSet: (type) => type === 7,
  },
  hevc: {
    headerBytes: 2,
    createOrder: createHevcOrder,
    typeOf: (bytes, at) =>
      isOfFirstLayer(bytes, at) ? (bytes[at] >> 1) & 0x3f : OF_ANOTHER_LAYER,
    isSlice: (type) => type <= 31,
    // Any picture decoding can start at.
    isKey: (type) => type >= 16 && type <= 21,
    // Only an IDR picture, which no later picture is shown before unless it
    // can be decoded from here too.
    isRestartPoint: (type) => type === 19 || type === 20,
    startsUnit: (type) => (type >= 32 && type <= 35) || type === 39,
    isParameterSet: (type) => type >= 32 && type <= 34,
    isSequenceSet: (type) => type === 33,
  },
};

// Every piece: where its start code begins and where its own bytes begin.
// A start code is two zeros and a one, with any more zeros before it.
function piecesOf(bytes) {
  const pieces = [];
  const last = bytes.length - 3;
  let at = 0;
  while (at <= last) {
    // The third byte decides quickly: most bytes are neither zero nor one.
    if (bytes[at + 2] > 1) {
      at += 3;
    } else if (bytes[at] === 0 && bytes[at + 1] === 0 && bytes[at + 2] === 1) {
      let codeStart = at;
      while (codeStart > 0 && bytes[codeStart - 1] === 0) codeStart -= 1;
      pieces.push({ codeStart, start: at + 3 });
      at += 3;
    } else {
      at += 1;
    }
  }
  pieces.forEach((piece, index) => {
    piece.end = pieces[index + 1]?.codeStart ?? bytes.length;
  });
  return pieces;
}

// A slice says in its first bit whether it is the first of its picture.
const isFirstSliceOfPicture = (bytes, piece, kind) =>
  (bytes[piece.start + kind.headerBytes] & 0x80) !== 0;

// The pieces gathered into access units: a new one starts at what goes
// before a picture once the last one has its slices, or at the first slice
// of the next picture. `order` is shown every piece as it comes, and gives
// what each unit's picture says of its place, from the picture's first
// slice.
function accessUnits(bytes, pieces, kind, order) {
  const units = [];
  let unit = null;
  for (const piece of pieces) {
    const type = kind.typeOf(bytes, piece.start);
    const isSlice = kind.isSlice(type);
    const opensNext =
      !unit ||
      (unit.picture &&
        (kind.startsUnit(type) ||
          (isSlice && isFirstSliceOfPicture(bytes, piece, kind))));
    if (opensNext) {
      unit = {
        offset: piece.codeStart,
        end: piece.end,
        picture: null,
        isKey: false,
        isRestartPoint: false,
      };
      units.push(unit);
    }
    unit.end = piece.end;
    const own = bytes.subarray(piece.start, piece.end);
    if (isSlice) {
      unit.picture ??= order.pictureOf(own);
      unit.isKey ||= kind.isKey(type);
      unit.isRestartPoint ||= kind.isRestartPoint(type);
    } else if (type !== OF_ANOTHER_LAYER) {
      order.takePiece(own);
    }
  }
  return units.filter((made) => made.picture);
}

// The units as the decoder is handed them, each with its picture's place in
// the order they are shown. A unit that belongs to the picture before it (a
// frame's other field) goes to the decoder with that one, which is the one
// that says whether decoding can start there.
function samplesOf(units, places) {
  const samples = [];
  units.forEach((unit, index) => {
    const { joinsBefore, shownAt } = places[index];
    if (joinsBefore) {
      const before = samples[samples.length - 1];
      before.size = unit.end - before.offset;
      return;
    }
    samples.push({
      offset: unit.offset,
      size: unit.end - unit.offset,
      isKey: unit.isKey,
      isRestartPoint: unit.isRestartPoint,
      shownAt,
    });
  });
  return samples;
}

// The stream's pictures in the order stored, each with its place in the
// order shown. Null for a stream whose order can't be read: what the
// console is left says why in this code's own words, nothing of the video.
function samplesWithPlaces(bytes, pieces, kind, order) {
  try {
    const units = accessUnits(bytes, pieces, kind, order);
    const pictures = units.map((unit) => unit.picture);
    return samplesOf(units, order.shownOrder(pictures));
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    console.warn(
      "[engine] a video's picture order wasn't read:",
      error.message,
    );
    return null;
  }
}

const hex = (byte) => byte.toString(16).padStart(2, "0");

function reversedBits(number) {
  let reversed = 0;
  for (let bit = 0; bit < 32; bit += 1) {
    reversed = (reversed << 1) | ((number >>> bit) & 1);
  }
  return reversed >>> 0;
}

// The decoder's name for the stream, from its sequence parameter set (see
// mp4Track.js for how each is spelt). An HEVC set says it after two bytes
// of header and one of its own.
function codecOf(set, kindName) {
  if (kindName === "h264") {
    return `avc1.${hex(set[1])}${hex(set[2])}${hex(set[3])}`;
  }
  const facts = withoutPadding(set.subarray(3, 3 + 20));
  const space = ["", "A", "B", "C"][facts[0] >> 6];
  const tier = (facts[0] >> 5) & 1 ? "H" : "L";
  const profile = facts[0] & 0x1f;
  const compatible =
    ((facts[1] << 24) | (facts[2] << 16) | (facts[3] << 8) | facts[4]) >>> 0;
  const constraints = facts.slice(5, 11);
  while (constraints.length > 0 && constraints[constraints.length - 1] === 0) {
    constraints.pop();
  }
  return [
    "hev1",
    `${space}${profile}`,
    reversedBits(compatible).toString(16),
    `${tier}${facts[11]}`,
    ...constraints.map((byte) => byte.toString(16)),
  ].join(".");
}

// The first of each kind of parameter set, start codes and all, one after
// another: what the decoder needs before any picture.
function firstParameterSets(bytes, pieces, kind) {
  const seen = new Set();
  const sets = [];
  for (const piece of pieces) {
    const type = kind.typeOf(bytes, piece.start);
    if (!kind.isParameterSet(type) || seen.has(type)) continue;
    seen.add(type);
    sets.push(bytes.subarray(piece.codeStart, piece.end));
  }
  const joined = new Uint8Array(sets.reduce((sum, set) => sum + set.length, 0));
  let at = 0;
  for (const set of sets) {
    joined.set(set, at);
    at += set.length;
  }
  return joined;
}

/**
 * @param {Uint8Array} bytes The whole stream.
 * @param {"h264" | "hevc"} kindName What its pictures are compressed as.
 * @returns {import("./videoStream").VideoStream | null} Null for a stream
 *   with no parameter set to go by, and for one whose pictures' order can't
 *   be read.
 */
export function readElementaryStream(bytes, kindName) {
  const kind = KINDS[kindName];
  const pieces = piecesOf(bytes);
  const sequenceSet = pieces.find((piece) =>
    kind.isSequenceSet(kind.typeOf(bytes, piece.start)),
  );
  if (!sequenceSet) return null;
  const set = bytes.subarray(sequenceSet.start, sequenceSet.end);
  const order = kind.createOrder();
  const samples = samplesWithPlaces(bytes, pieces, kind, order);
  if (!samples) return null;
  return {
    // No description: the decoder then takes the stream with its start
    // codes, parameter sets among the pictures.
    config: { codec: codecOf(set, kindName) },
    colours: kindName === "h264" ? h264ColoursSaid(set) : null,
    isInterlaced: order.isInterlaced(),
    hasOrderFromPictures: true,
    parameterSets: firstParameterSets(bytes, pieces, kind),
    samples,
  };
}

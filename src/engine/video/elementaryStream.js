/**
 * Reads a bare H.264 or HEVC stream ("Annex B": no file around it, its
 * pieces set apart by start codes) into the pictures it holds.
 *
 * A piece is a parameter set (how to decode what follows), a slice of a
 * picture, or something beside the picture. The pieces of one picture and
 * what goes before it make an access unit, which is what the decoder is
 * handed at a time. Such a stream doesn't say in what order its pictures
 * are shown: the decoder works that out.
 */
import { h264ColoursSaid } from "./h264Colours";
import { withoutPadding } from "./setBits";

// What a piece is, from its first byte (H.264) or first two (HEVC).
const KINDS = {
  h264: {
    headerBytes: 1,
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
    typeOf: (bytes, at) => (bytes[at] >> 1) & 0x3f,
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
// of the next picture.
function accessUnits(bytes, pieces, kind) {
  const units = [];
  let unit = null;
  for (const piece of pieces) {
    const type = kind.typeOf(bytes, piece.start);
    const isSlice = kind.isSlice(type);
    const opensNext =
      !unit ||
      (unit.hasSlice &&
        (kind.startsUnit(type) ||
          (isSlice && isFirstSliceOfPicture(bytes, piece, kind))));
    if (opensNext) {
      unit = {
        offset: piece.codeStart,
        end: piece.end,
        hasSlice: false,
        isKey: false,
        isRestartPoint: false,
      };
      units.push(unit);
    }
    unit.end = piece.end;
    if (isSlice) {
      unit.hasSlice = true;
      unit.isKey ||= kind.isKey(type);
      unit.isRestartPoint ||= kind.isRestartPoint(type);
    }
  }
  return units.filter((made) => made.hasSlice);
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
 *   with no parameter set to go by.
 */
export function readElementaryStream(bytes, kindName) {
  const kind = KINDS[kindName];
  const pieces = piecesOf(bytes);
  const sequenceSet = pieces.find((piece) =>
    kind.isSequenceSet(kind.typeOf(bytes, piece.start)),
  );
  if (!sequenceSet) return null;
  const set = bytes.subarray(sequenceSet.start, sequenceSet.end);
  const units = accessUnits(bytes, pieces, kind);
  return {
    // No description: the decoder then takes the stream with its start
    // codes, parameter sets among the pictures.
    config: { codec: codecOf(set, kindName) },
    colours: kindName === "h264" ? h264ColoursSaid(set) : null,
    hasShownOrder: false,
    parameterSets: firstParameterSets(bytes, pieces, kind),
    samples: units.map((unit) => ({
      offset: unit.offset,
      size: unit.end - unit.offset,
      isKey: unit.isKey,
      isRestartPoint: unit.isRestartPoint,
    })),
  };
}

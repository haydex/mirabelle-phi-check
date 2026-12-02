/**
 * Turns a NIfTI file's stored numbers into the values a volume holds.
 *
 * Which kind of array they end up in, and when the file's slope and
 * intercept are applied, follow Cornerstone's NIfTI loader to the letter,
 * its two oddities included: 8-bit signed data is kept in 16 bits, and the
 * slope and intercept are only applied when BOTH differ from 1 and 0. The
 * PHI check and the automatic windows were tuned on those values, so they
 * are kept until someone decides otherwise for both engines.
 *
 * One thing is done properly that Cornerstone's loader doesn't do: a file
 * in the other byte order is read in its own order.
 */

const TYPES = Object.freeze({
  UINT8: 2,
  INT16: 4,
  INT32: 8,
  FLOAT32: 16,
  FLOAT64: 64,
  INT8: 256,
  UINT16: 512,
  UINT32: 768,
});

// How each stored kind is read, and how many bytes one number takes.
const STORED = Object.freeze({
  [TYPES.UINT8]: {
    bytes: 1,
    name: "8-bit unsigned",
    read: (v, at) => v.getUint8(at),
  },
  [TYPES.INT16]: {
    bytes: 2,
    name: "16-bit signed",
    read: (v, at, le) => v.getInt16(at, le),
  },
  [TYPES.INT32]: {
    bytes: 4,
    name: "32-bit signed",
    read: (v, at, le) => v.getInt32(at, le),
  },
  [TYPES.FLOAT32]: {
    bytes: 4,
    name: "32-bit float",
    read: (v, at, le) => v.getFloat32(at, le),
  },
  [TYPES.FLOAT64]: {
    bytes: 8,
    name: "64-bit float",
    read: (v, at, le) => v.getFloat64(at, le),
  },
  [TYPES.INT8]: {
    bytes: 1,
    name: "8-bit signed",
    read: (v, at) => v.getInt8(at),
  },
  [TYPES.UINT16]: {
    bytes: 2,
    name: "16-bit unsigned",
    read: (v, at, le) => v.getUint16(at, le),
  },
  [TYPES.UINT32]: {
    bytes: 4,
    name: "32-bit unsigned",
    read: (v, at, le) => v.getUint32(at, le),
  },
});

/** A NIfTI data type this reader doesn't take. */
export class UnsupportedNiftiTypeError extends Error {
  constructor(datatypeCode) {
    super(`NIFTI datatypeCode ${datatypeCode} is not yet supported`);
    this.name = "UnsupportedNiftiTypeError";
  }
}

/** How a file's numbers are stored: bytes each, and a name for messages. */
export function storedKind({ datatypeCode }) {
  const kind = STORED[datatypeCode];
  if (!kind) throw new UnsupportedNiftiTypeError(datatypeCode);
  return kind;
}

// The slope and intercept as Cornerstone's loader takes them.
function scalingOf({ scl_slope: slope, scl_inter: inter }) {
  return {
    slope: !slope || Number.isNaN(slope) ? 1 : slope,
    inter: !inter || Number.isNaN(inter) ? 0 : inter,
  };
}

/**
 * The kind of array the volume's values are kept in.
 * @returns {Function} A typed array's constructor.
 */
export function valueArrayFor(header) {
  const { slope, inter } = scalingOf(header);
  const makesFractions = inter % 1 !== 0 || slope % 1 !== 0;
  const goesBelowZero = inter < 0 || slope < 0;
  switch (header.datatypeCode) {
    case TYPES.UINT8:
      if (makesFractions) return Float32Array;
      return goesBelowZero ? Int16Array : Uint8Array;
    case TYPES.INT16:
    case TYPES.INT8:
      return makesFractions ? Float32Array : Int16Array;
    case TYPES.UINT16:
      return makesFractions || goesBelowZero ? Float32Array : Uint16Array;
    case TYPES.INT32:
    case TYPES.FLOAT32:
    case TYPES.UINT32:
      return Float32Array;
    case TYPES.FLOAT64:
      return Float64Array;
    default:
      throw new UnsupportedNiftiTypeError(header.datatypeCode);
  }
}

/**
 * Reads stored numbers into a run of the volume's values.
 *
 * @param {object} header
 * @param {Uint8Array} stored Whole numbers' worth of the file's bytes.
 * @param {ArrayLike<number>} into The volume's values.
 * @param {number} at Where in `into` the first of them goes.
 */
export function readValues(header, stored, into, at) {
  const { bytes, read } = storedKind(header);
  const { slope, inter } = scalingOf(header);
  // Cornerstone's rule, kept: only when both differ from 1 and 0.
  const isScaled = slope !== 1 && inter !== 0;
  const view = new DataView(
    stored.buffer,
    stored.byteOffset,
    stored.byteLength,
  );
  const count = stored.byteLength / bytes;
  for (let index = 0; index < count; index += 1) {
    const value = read(view, index * bytes, header.littleEndian);
    into[at + index] = isScaled ? value * slope + inter : value;
  }
}

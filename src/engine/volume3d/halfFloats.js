/**
 * Half floats: the 16-bit numbers the 3D pane's volume texture holds (unless
 * the volume needs full floats).
 *
 * A slice can be sent to the graphics card as floats, and the browser turns
 * them into half floats on the way. That is slow: on a 512 x 512 slice it
 * took 1.6 ms, against 0.06 ms for a slice sent as half floats already, and
 * a volume has hundreds of slices. So a slice of whole numbers is turned into
 * half floats here, by looking each one up in a table of every value its kind
 * of number can take.
 *
 * The table holds what the browser itself would have stored (rounded to the
 * nearest half float, ties to the even one): checked for every 16-bit
 * number, signed and unsigned, by reading the texture back.
 */

/** Half floats end here: a larger value would be stored as infinity. */
export const HALF_FLOAT_LIMIT = 65504;

const HALF_SIGN = 0x8000;
const HALF_NOT_A_NUMBER = 0x7fff;
const HALF_INFINITY = 0x7c00;
// A float's bits, without its sign, at the ends of what half floats hold.
const FLOAT_INFINITY = 0x7f800000;
const FLOAT_PAST_HALF_FLOATS = 0x47ffefff;
const FLOAT_SMALLEST_FULL_HALF = 0x38800000;
// Takes a float's exponent to a half float's, as a sum that wraps around.
const EXPONENT_SHIFT = 0xc8000000;
const DROPPED_BITS = 13;
const ROUNDING = 0x00000fff;

const floatBox = new Float32Array(1);
const floatBits = new Uint32Array(floatBox.buffer);

// The bits dropped from a float's are rounded to the nearest, a tie to even.
const rounded = (bits) =>
  (bits + ROUNDING + ((bits >>> DROPPED_BITS) & 1)) >>> DROPPED_BITS;

/**
 * @param {number} value
 * @returns {number} The half float nearest to it, as its 16 bits.
 */
export function halfFloatBits(value) {
  floatBox[0] = value;
  const sign = (floatBits[0] >>> 16) & HALF_SIGN;
  const size = floatBits[0] & 0x7fffffff;
  if (size > FLOAT_INFINITY) return HALF_NOT_A_NUMBER;
  if (size > FLOAT_PAST_HALF_FLOATS) return sign | HALF_INFINITY;
  if (size >= FLOAT_SMALLEST_FULL_HALF) {
    return sign | (rounded(size + EXPONENT_SHIFT) & 0x7fff);
  }
  // Too small for a half float's usual form: kept as a fraction of its
  // smallest step, or as zero.
  const fraction = (size & 0x007fffff) | 0x00800000;
  const shift = 113 - (size >>> 23);
  return sign | rounded(shift < 24 ? fraction >>> shift : 0);
}

// Every value a kind of whole number can take, as half floats, in the order
// of the value's own bits read as an unsigned number. A value past what a
// half float holds is brought down to its largest.
function tableOf(bitCount, isSigned) {
  const count = 2 ** bitCount;
  const table = new Uint16Array(count);
  for (let bits = 0; bits < count; bits += 1) {
    const value = isSigned && bits >= count / 2 ? bits - count : bits;
    table[bits] = halfFloatBits(Math.min(value, HALF_FLOAT_LIMIT));
  }
  return table;
}

// Each kind of whole number a slice is kept as: how to read its values' bits
// as unsigned numbers, and how to make its table. A table is made the first
// time its kind turns up.
const KINDS = new Map([
  [Int16Array, { Unsigned: Uint16Array, make: () => tableOf(16, true) }],
  [Uint16Array, { Unsigned: Uint16Array, make: () => tableOf(16, false) }],
  [Int8Array, { Unsigned: Uint8Array, make: () => tableOf(8, true) }],
  [Uint8Array, { Unsigned: Uint8Array, make: () => tableOf(8, false) }],
  [Uint8ClampedArray, { Unsigned: Uint8Array, make: () => tableOf(8, false) }],
]);

/**
 * Turn a slice of whole numbers into half floats.
 *
 * @param {ArrayLike<number>} values The slice's values.
 * @param {Uint16Array} target Takes each value's half float, as its bits.
 *   At least as long as `values`.
 * @returns {boolean} False, with `target` left alone, when `values` isn't a
 *   typed array of 8-bit or 16-bit whole numbers.
 */
export function wholeNumbersToHalfFloats(values, target) {
  const kind = KINDS.get(values.constructor);
  if (!kind) return false;
  kind.table ??= kind.make();
  const { table } = kind;
  const bits = new kind.Unsigned(
    values.buffer,
    values.byteOffset,
    values.length,
  );
  for (let index = 0; index < bits.length; index += 1) {
    target[index] = table[bits[index]];
  }
  return true;
}

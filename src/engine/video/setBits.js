/**
 * Reads the bits of a video stream's parameter sets, where numbers are
 * packed with no regard for bytes.
 */

/**
 * A piece's bytes with the padding taken out: a stream never holds two
 * zeros and a small byte in a row, so it puts a 3 between them.
 *
 * @param {Uint8Array} bytes
 * @returns {number[]}
 */
export function withoutPadding(bytes) {
  const out = [];
  let zeros = 0;
  for (const byte of bytes) {
    const isPadding = zeros >= 2 && byte === 3;
    if (!isPadding) out.push(byte);
    zeros = byte === 0 && !isPadding ? zeros + 1 : 0;
  }
  return out;
}

// More leading zeros than any number a parameter set holds has.
const MOST_LEADING_ZEROS = 32;

/**
 * Reads numbers off a run of bytes, bit by bit from the first.
 *
 * @param {ArrayLike<number>} bytes With the padding taken out.
 * @returns {{ bit: () => number, bits: (count: number) => number,
 *   unsigned: () => number, signed: () => number }} `unsigned` and `signed`
 *   read a number of the length-prefixed kind ("Exp-Golomb") parameter sets
 *   are mostly made of.
 * @throws {RangeError} from any of them, when the bytes run out.
 */
export function readerOfBits(bytes) {
  let at = 0;
  const bit = () => {
    if (at >= bytes.length * 8) throw new RangeError("The bits ran out");
    const value = (bytes[at >> 3] >> (7 - (at & 7))) & 1;
    at += 1;
    return value;
  };
  const bits = (count) => {
    let value = 0;
    for (let read = 0; read < count; read += 1) value = value * 2 + bit();
    return value;
  };
  const unsigned = () => {
    let zeros = 0;
    while (bit() === 0) {
      zeros += 1;
      if (zeros > MOST_LEADING_ZEROS) throw new RangeError("Not a number");
    }
    return 2 ** zeros - 1 + bits(zeros);
  };
  const signed = () => {
    const value = unsigned();
    return value % 2 === 1 ? (value + 1) / 2 : -value / 2;
  };
  return { bit, bits, unsigned, signed };
}

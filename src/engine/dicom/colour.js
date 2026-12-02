/**
 * Turns a colour frame, as its DICOM file stores it, into plain red, green
 * and blue: three bytes a pixel, one pixel after another. Cornerstone hands
 * colour images over the same way, so what reads its images reads these.
 *
 * Read here: RGB and YBR_FULL (either laid out pixel by pixel or as three
 * planes), YBR_FULL_422 as stored uncompressed, and PALETTE COLOR. Eight
 * bits a sample only.
 */
import {
  UNREADABLE_REASONS,
  UnreadableDicomError,
  readFrame,
} from "./dicomFile";

const RED_LOOKUP = "x00281201";
const GREEN_LOOKUP = "x00281202";
const BLUE_LOOKUP = "x00281203";
const RED_LOOKUP_FACTS = "x00281101";

// One pixel from luma and two colour differences, with the numbers
// Cornerstone's loader uses. `out` is a Uint8ClampedArray, which rounds each
// to the nearest whole number from 0 to 255, as Cornerstone's does.
function writeFromYbr(out, at, luma, blue, red) {
  out[at] = luma + 1.402 * (red - 128);
  out[at + 1] = luma - 0.34414 * (blue - 128) - 0.71414 * (red - 128);
  out[at + 2] = luma + 1.772 * (blue - 128);
}

// Three planes (all of one sample, then the next) as pixel after pixel.
function planesAsPixels(stored, pixels) {
  const out = new Uint8Array(pixels * 3);
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    out[pixel * 3] = stored[pixel];
    out[pixel * 3 + 1] = stored[pixels + pixel];
    out[pixel * 3 + 2] = stored[2 * pixels + pixel];
  }
  return out;
}

function ybrAsRgb(samples, pixels) {
  const out = new Uint8ClampedArray(pixels * 3);
  for (let at = 0; at < pixels * 3; at += 3) {
    writeFromYbr(out, at, samples[at], samples[at + 1], samples[at + 2]);
  }
  return out;
}

// Two pixels share one pair of colour differences: Y1 Y2 Cb Cr.
function ybr422AsRgb(stored, pixels) {
  const out = new Uint8ClampedArray(pixels * 3);
  for (let pair = 0; pair * 2 < pixels; pair += 1) {
    const from = pair * 4;
    const blue = stored[from + 2];
    const red = stored[from + 3];
    writeFromYbr(out, pair * 6, stored[from], blue, red);
    if (pair * 2 + 1 < pixels) {
      writeFromYbr(out, pair * 6 + 3, stored[from + 1], blue, red);
    }
  }
  return out;
}

// A colour table's entries as bytes. Its facts are: how many entries (0
// stands for 65536), the first value it maps, and the bits of each entry.
function lookupTable(dataSet, tag, entries, bits) {
  const element = dataSet.elements[tag];
  if (!element) throw new UnreadableDicomError(UNREADABLE_REASONS.pixelFormat);
  const table = new Uint8Array(entries);
  const view = new DataView(
    dataSet.byteArray.buffer,
    dataSet.byteArray.byteOffset + element.dataOffset,
    element.length,
  );
  const isWide = bits > 8 && element.length >= entries * 2;
  for (let entry = 0; entry < entries; entry += 1) {
    table[entry] = isWide
      ? view.getUint16(entry * 2, true) >> 8
      : view.getUint8(entry);
  }
  return table;
}

function paletteAsRgb(dataSet, stored, pixels) {
  const entries = dataSet.uint16(RED_LOOKUP_FACTS, 0) || 65536;
  const first = dataSet.uint16(RED_LOOKUP_FACTS, 1) ?? 0;
  const bits = dataSet.uint16(RED_LOOKUP_FACTS, 2) ?? 8;
  const tables = [RED_LOOKUP, GREEN_LOOKUP, BLUE_LOOKUP].map((tag) =>
    lookupTable(dataSet, tag, entries, bits),
  );
  const out = new Uint8Array(pixels * 3);
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    const entry = Math.min(entries - 1, Math.max(0, stored[pixel] - first));
    out[pixel * 3] = tables[0][entry];
    out[pixel * 3 + 1] = tables[1][entry];
    out[pixel * 3 + 2] = tables[2][entry];
  }
  return out;
}

/** Whether a file's pixels are colours, by a table or sample by sample. */
export function isColour({ samplesPerPixel, photometricInterpretation }) {
  return samplesPerPixel > 1 || photometricInterpretation === "PALETTE COLOR";
}

/**
 * @param {object} dataSet The file's dicom-parser data set.
 * @param {Uint8Array} stored One frame as dicomFile.readFrame gives it.
 * @param {object} facts dicomFile.pixelFactsOf(dataSet).
 * @returns {Uint8Array | Uint8ClampedArray} Red, green and blue for each
 *   pixel in turn.
 * @throws {UnreadableDicomError} for a kind of colour not read here.
 */
export function rgbPixels(dataSet, stored, facts) {
  const { rows, columns, samplesPerPixel, bitsAllocated } = facts;
  const { planarConfiguration, photometricInterpretation: kind } = facts;
  const pixels = rows * columns;
  if (kind === "PALETTE COLOR") return paletteAsRgb(dataSet, stored, pixels);
  if (bitsAllocated !== 8 || samplesPerPixel !== 3) {
    throw new UnreadableDicomError(UNREADABLE_REASONS.pixelFormat);
  }
  if (kind === "YBR_FULL_422") return ybr422AsRgb(stored, pixels);
  const samples =
    planarConfiguration === 1 ? planesAsPixels(stored, pixels) : stored;
  if (kind === "RGB") return samples;
  if (kind === "YBR_FULL") return ybrAsRgb(samples, pixels);
  throw new UnreadableDicomError(UNREADABLE_REASONS.pixelFormat);
}

/**
 * A frame as the numbers its image keeps: colours as red, green and blue,
 * greys as the file stores them (createNativeImage puts them in the scan's
 * units).
 *
 * @param {object} dataSet The file's dicom-parser data set.
 * @param {number} frame Which frame, counting from 0.
 * @param {object} [options]
 * @param {AbortSignal} [options.signal] Gives up a compressed frame that is
 *   still waiting for a decoder.
 * @returns {Promise<ArrayLike<number>>}
 * @throws {UnreadableDicomError} for a file this reader can't read.
 */
export async function frameValues(dataSet, frame, options) {
  const { stored, facts } = await readFrame(dataSet, frame, options);
  return isColour(facts) ? rgbPixels(dataSet, stored, facts) : stored;
}

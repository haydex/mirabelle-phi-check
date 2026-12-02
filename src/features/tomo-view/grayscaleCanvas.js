/**
 * Draws slices on plain canvases, for the montage and the overview.
 *
 * Both follow the main pane's window/level, so they repaint on every move of a
 * window/level drag. Cornerstone's renderToCanvasGPU would upload a full-size
 * texture for every tile each time. Here a slice is shrunk once and only the
 * small copy is repainted, which takes about a millisecond a tile.
 */

import { Enums } from "@/engine/enums";
import { rangeAsWindow } from "@/engine/window";

// Enough steps for a window across 16-bit values to look smooth on an 8-bit
// display.
const LUT_SIZE = 4096;
const OPAQUE_BLACK = 0xff000000;

function linearCurve({ lower, upper }) {
  return (value) => (value - lower) / (upper - lower);
}

// The curve Cornerstone's createSigmoidRGBTransferFunction draws.
function sigmoidCurve({ lower, upper }) {
  // As Cornerstone's own conversion gives them.
  const { windowCenter, windowWidth } = rangeAsWindow(lower, upper);
  return (value) =>
    1 / (1 + Math.exp((-4 * (value - windowCenter)) / windowWidth));
}

function opaqueGray(brightness) {
  const level = Math.round(Math.min(Math.max(brightness, 0), 1) * 255);
  return (OPAQUE_BLACK | (level << 16) | (level << 8) | level) >>> 0;
}

/**
 * Lookup table from pixel values to colours, from a stack viewport's
 * properties, so a canvas shows what the viewport shows.
 *
 * @param {object} properties viewport.getProperties()
 * @returns {{lut: Uint32Array, lower: number, scale: number}}
 */
export function displayMapping({ voiRange, VOILUTFunction, invert }) {
  const { lower, upper } = voiRange;
  const curve =
    VOILUTFunction === Enums.VOILUTFunctionType.SAMPLED_SIGMOID
      ? sigmoidCurve(voiRange)
      : linearCurve(voiRange);
  const lut = new Uint32Array(LUT_SIZE);
  const stepsPerValue = (LUT_SIZE - 1) / (upper - lower);
  for (let step = 0; step < LUT_SIZE; step++) {
    const brightness = curve(lower + step / stepsPerValue);
    lut[step] = opaqueGray(invert ? 1 - brightness : brightness);
  }
  return { lut, lower, scale: stepsPerValue };
}

/**
 * The largest size with the image's shape that fits in a box, never larger than
 * the image.
 *
 * @returns {{width: number, height: number}}
 */
export function fitWithin(columns, rows, boxWidth, boxHeight) {
  const scale = Math.min(boxWidth / columns, boxHeight / rows, 1);
  return {
    width: Math.max(Math.round(columns * scale), 1),
    height: Math.max(Math.round(rows * scale), 1),
  };
}

// Where each of `cells` falls along `size` pixels. cells <= size, so none is
// empty.
function cellEdges(size, cells) {
  return Int32Array.from({ length: cells + 1 }, (_, cell) =>
    Math.round((cell * size) / cells),
  );
}

/**
 * A smaller copy of a slice, each cell the average of the pixels under it, so
 * small burned-in text fades rather than disappearing between samples.
 *
 * @param {ArrayLike<number>} pixels
 * @param {number} columns
 * @param {number} rows
 * @param {number} width at most `columns`
 * @param {number} height at most `rows`
 * @returns {{values: Float32Array, width: number, height: number}}
 */
export function shrinkFrame(pixels, columns, rows, width, height) {
  const values = new Float32Array(width * height);
  const columnEdges = cellEdges(columns, width);
  const rowEdges = cellEdges(rows, height);
  for (let y = 0; y < height; y++) {
    const fromRow = rowEdges[y];
    const toRow = rowEdges[y + 1];
    for (let x = 0; x < width; x++) {
      const fromColumn = columnEdges[x];
      const toColumn = columnEdges[x + 1];
      let total = 0;
      for (let row = fromRow; row < toRow; row++) {
        const rowStart = row * columns;
        for (let column = fromColumn; column < toColumn; column++) {
          total += pixels[rowStart + column];
        }
      }
      const samples = (toRow - fromRow) * (toColumn - fromColumn);
      values[y * width + x] = total / samples;
    }
  }
  return { values, width, height };
}

/**
 * Paint values on a canvas, which takes their size.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {{values: ArrayLike<number>, width: number, height: number}} grid
 * @param {{lut: Uint32Array, lower: number, scale: number}} mapping
 */
export function paintGrayscale(canvas, { values, width, height }, mapping) {
  const { lut, lower, scale } = mapping;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const context = canvas.getContext("2d");
  const imageData = context.createImageData(width, height);
  const colors = new Uint32Array(imageData.data.buffer);
  const lastStep = lut.length - 1;
  for (let i = 0; i < colors.length; i++) {
    const step = (values[i] - lower) * scale;
    colors[i] = lut[step <= 0 ? 0 : step >= lastStep ? lastStep : step | 0];
  }
  context.putImageData(imageData, 0, 0);
}

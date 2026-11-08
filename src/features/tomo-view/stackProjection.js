/**
 * The overview's picture: the brightest value at each point through the whole
 * stack, and which slice it came from, so clicking a point can go to that slice.
 *
 * It's built a slice at a time as the slices arrive, on a smaller grid. Each
 * cell keeps the brightest pixel under it rather than an average, so a small
 * bright mark survives. Reading a large frame takes milliseconds, so the browser
 * gets a turn between slices.
 */

import { imageLoader } from "@cornerstonejs/core";

import { describeError } from "@/lib/describeError";

// Twice the overview's usual size on screen, for high-density displays.
const MAX_GRID_SIZE = 640;

function createProjection({ columns, rows, invert }) {
  const cellSize = Math.ceil(Math.max(columns, rows) / MAX_GRID_SIZE);
  const width = Math.ceil(columns / cellSize);
  const height = Math.ceil(rows / cellSize);
  // On a MONOCHROME1 image low values are the ones shown bright.
  const brightnessSign = invert ? -1 : 1;
  return {
    columns,
    rows,
    cellSize,
    brightnessSign,
    width,
    height,
    // Looked up for every pixel of every slice, so worked out once.
    cellOfColumn: Uint16Array.from({ length: columns }, (_, column) =>
      Math.floor(column / cellSize),
    ),
    values: new Float32Array(width * height).fill(-brightnessSign * Infinity),
    slices: new Uint16Array(width * height),
  };
}

function addSlice(projection, pixels, slice) {
  const { columns, rows, cellSize, cellOfColumn, brightnessSign, width } =
    projection;
  const { values, slices } = projection;
  for (let row = 0; row < rows; row++) {
    const rowStart = row * columns;
    const cellRowStart = Math.floor(row / cellSize) * width;
    for (let column = 0; column < columns; column++) {
      const value = pixels[rowStart + column];
      const cell = cellRowStart + cellOfColumn[column];
      if (brightnessSign * value > brightnessSign * values[cell]) {
        values[cell] = value;
        slices[cell] = slice;
      }
    }
  }
}

const browserTurn = () => new Promise((resolve) => setTimeout(resolve));

/**
 * Build the projection of a stack, reporting after each slice. A slice that
 * can't load is left out.
 *
 * @param {string[]} frames
 * @param {object} callbacks
 * @param {(projection: object, slicesDone: number) => void} callbacks.onProgress
 *   given the same projection each time, updated in place
 * @param {() => boolean} callbacks.isCancelled
 * @returns {Promise<void>}
 */
export async function projectStack(frames, { onProgress, isCancelled }) {
  let projection = null;
  for (let slice = 0; slice < frames.length; slice++) {
    let image;
    try {
      image = await imageLoader.loadAndCacheImage(frames[slice]);
    } catch (error) {
      console.warn(
        "[stackProjection] skipping a slice",
        slice,
        describeError(error),
      );
      continue;
    }
    if (isCancelled()) return;
    projection ??= createProjection(image);
    if (
      image.columns === projection.columns &&
      image.rows === projection.rows
    ) {
      addSlice(projection, image.getPixelData(), slice);
      onProgress(projection, slice + 1);
    }
    await browserTurn();
    if (isCancelled()) return;
  }
}

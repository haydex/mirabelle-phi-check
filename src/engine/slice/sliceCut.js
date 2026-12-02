/**
 * How a 2D pane cuts a volume. A pane always looks straight along one of the
 * volume's voxel axes, so a cut is a plain 2D picture of voxels: no slanted
 * sampling, and each voxel shows exactly as it was scanned.
 *
 * Slices are numbered the way Cornerstone numbers them: 0 is the one
 * furthest from the viewer, and the number rises towards them.
 */
import { cameraAxes } from "../camera/orthoCamera";
import { dot } from "../math/vec3";

// The two voxel axes that run across and down a cut along each axis.
const IN_PLANE_AXES = Object.freeze([
  Object.freeze([1, 2]),
  Object.freeze([0, 2]),
  Object.freeze([0, 1]),
]);

// Stands for "no slice here yet" in a cut's values: far below anything real.
// Rounded to what a Float32Array holds, so a value read back still equals it.
export const NOT_LOADED = Math.fround(-3e38);

export const PROJECTIONS = Object.freeze({
  highest: "highest",
  lowest: "lowest",
});

/**
 * Which voxel axis a pane looks along, and whether towards the viewer is up
 * or down that axis.
 *
 * @param {object} grid The volume's grid (volumeGrid.createGrid).
 * @param {number[]} viewPlaneNormal From the scene to the viewer.
 * @returns {{ axis: number, sign: number, across: number, down: number }}
 *   `across` and `down` are the voxel axes a cut's picture is laid out by.
 */
export function cutAlong(grid, viewPlaneNormal) {
  let axis = 0;
  let best = 0;
  grid.axes.forEach((direction, index) => {
    const along = dot(direction, viewPlaneNormal);
    if (Math.abs(along) > Math.abs(best)) {
      best = along;
      axis = index;
    }
  });
  const [across, down] = IN_PLANE_AXES[axis];
  return { axis, sign: best < 0 ? -1 : 1, across, down };
}

/** Where a patient position falls along a voxel axis, in voxels. */
export function voxelAlong(grid, axis, world) {
  const offset = [
    world[0] - grid.origin[0],
    world[1] - grid.origin[1],
    world[2] - grid.origin[2],
  ];
  return dot(offset, grid.axes[axis]) / grid.spacing[axis];
}

/**
 * Where a cut sits in a pane's picture, for the renderer: which voxel of it
 * is at the picture's middle, and how many voxels it is from there to the
 * picture's right and top edges.
 *
 * @param {object} grid The volume's grid, or a single image's.
 * @param {object} cut From cutAlong.
 * @param {object} camera The pane's camera (camera/orthoCamera).
 * @param {number} aspect The pane's width over its height.
 * @returns {{ middle: number[], toRight: number[], toTop: number[] }}
 */
export function cutInPicture(grid, cut, camera, aspect) {
  const { right, up } = cameraAxes(camera);
  const halfHeight = camera.parallelScale;
  const halfWidth = halfHeight * aspect;
  const inVoxels = (direction, reach) => [
    (dot(direction, grid.axes[cut.across]) * reach) / grid.spacing[cut.across],
    (dot(direction, grid.axes[cut.down]) * reach) / grid.spacing[cut.down],
  ];
  return {
    middle: [
      voxelAlong(grid, cut.across, camera.focalPoint),
      voxelAlong(grid, cut.down, camera.focalPoint),
    ],
    toRight: inVoxels(right, halfWidth),
    toTop: inVoxels(up, halfHeight),
  };
}

/** The slice number a voxel index along the cut's axis has, and back. */
export function sliceNumberOf(grid, cut, voxel) {
  const last = grid.dimensions[cut.axis] - 1;
  const nearest = Math.min(last, Math.max(0, Math.round(voxel)));
  return cut.sign > 0 ? nearest : last - nearest;
}

export function voxelOfSliceNumber(grid, cut, number) {
  const last = grid.dimensions[cut.axis] - 1;
  return cut.sign > 0 ? number : last - number;
}

// Reads one row of a cut along the rows or the columns out of one slice.
function readLine(pixels, cut, voxel, columns, into, start, length) {
  if (!pixels) {
    into.fill(NOT_LOADED, start, start + length);
    return;
  }
  if (cut.axis === 1) {
    // Along the rows: one row of the slice, as it lies.
    const rowStart = voxel * columns;
    for (let column = 0; column < length; column += 1) {
      into[start + column] = pixels[rowStart + column];
    }
    return;
  }
  // Along the columns: one column of the slice, top to bottom.
  for (let row = 0; row < length; row += 1) {
    into[start + row] = pixels[row * columns + voxel];
  }
}

/**
 * The picture of one cut.
 *
 * @param {object} volume A volume of either engine: `dimensions`, and
 *   `slicePixels(slice)` giving a slice's voxels or undefined.
 * @param {object} cut From cutAlong.
 * @param {number} voxel Which voxel along the cut's axis.
 * @param {Float32Array} into Filled with the picture, row by row.
 * @returns {{ width: number, height: number }}
 */
export function readCut({ dimensions, slicePixels }, cut, voxel, into) {
  const [columns, , slices] = dimensions;
  const width = dimensions[cut.across];
  const height = dimensions[cut.down];
  if (cut.axis === 2) {
    const pixels = slicePixels(voxel);
    if (pixels) into.set(pixels);
    else into.fill(NOT_LOADED, 0, width * height);
    return { width, height };
  }
  for (let slice = 0; slice < slices; slice += 1) {
    readLine(
      slicePixels(slice),
      cut,
      voxel,
      columns,
      into,
      slice * width,
      width,
    );
  }
  return { width, height };
}

// A colour volume's slices hold red, green and blue for each voxel in turn.
const COLOUR_SAMPLES = 3;

/**
 * The picture of one cut through a colour volume: red, green and blue for
 * each place, row by row. A slice not here yet is left black.
 *
 * @param {object} volume As for readCut, its slices three numbers a voxel.
 * @param {object} cut From cutAlong.
 * @param {number} voxel Which voxel along the cut's axis.
 * @param {Uint8Array} into Filled with the picture.
 * @returns {{ width: number, height: number }}
 */
export function readColourCut({ dimensions, slicePixels }, cut, voxel, into) {
  const [columns, , slices] = dimensions;
  const width = dimensions[cut.across];
  const height = dimensions[cut.down];
  if (cut.axis === 2) {
    const pixels = slicePixels(voxel);
    if (pixels) into.set(pixels);
    else into.fill(0, 0, width * height * COLOUR_SAMPLES);
    return { width, height };
  }
  // Along the rows, a line of the picture is one row of a slice. Along the
  // columns, it is one column of it, top to bottom.
  const placeInSlice = (along) =>
    cut.axis === 1 ? voxel * columns + along : along * columns + voxel;
  for (let slice = 0; slice < slices; slice += 1) {
    const pixels = slicePixels(slice);
    const lineStart = slice * width * COLOUR_SAMPLES;
    if (!pixels) {
      into.fill(0, lineStart, lineStart + width * COLOUR_SAMPLES);
      continue;
    }
    for (let along = 0; along < width; along += 1) {
      const from = placeInSlice(along) * COLOUR_SAMPLES;
      const to = lineStart + along * COLOUR_SAMPLES;
      into[to] = pixels[from];
      into[to + 1] = pixels[from + 1];
      into[to + 2] = pixels[from + 2];
    }
  }
  return { width, height };
}

// Keeps the highest (or lowest) of what is in `into` and a slice's voxels.
function foldSlice(pixels, into, keepsHighest) {
  for (let index = 0; index < pixels.length; index += 1) {
    const value = pixels[index];
    const kept = into[index];
    if (kept === NOT_LOADED || (keepsHighest ? value > kept : value < kept)) {
      into[index] = value;
    }
  }
}

// The highest (or lowest) voxel of each line of a slice, along the rows or
// the columns.
function foldLines(pixels, cut, columns, rows, into, start, keepsHighest) {
  const lines = cut.axis === 1 ? columns : rows;
  const lineLength = cut.axis === 1 ? rows : columns;
  for (let line = 0; line < lines; line += 1) {
    let kept = keepsHighest ? -Infinity : Infinity;
    for (let step = 0; step < lineLength; step += 1) {
      const value =
        cut.axis === 1
          ? pixels[step * columns + line]
          : pixels[line * columns + step];
      if (keepsHighest ? value > kept : value < kept) kept = value;
    }
    into[start + line] = kept;
  }
}

/**
 * Takes one slice into a flattened picture: for a slice that has arrived
 * since readProjection made the picture. A slice not here is left out.
 *
 * @param {object} volume As for readCut.
 * @param {object} cut From cutAlong.
 * @param {string} projection One of PROJECTIONS.
 * @param {Float32Array} into The picture readProjection filled.
 * @param {number} slice
 */
export function addToProjection(volume, cut, projection, into, slice) {
  const pixels = volume.slicePixels(slice);
  if (!pixels) return;
  const [columns, rows] = volume.dimensions;
  const keepsHighest = projection === PROJECTIONS.highest;
  if (cut.axis === 2) {
    foldSlice(pixels, into, keepsHighest);
    return;
  }
  const start = slice * volume.dimensions[cut.across];
  foldLines(pixels, cut, columns, rows, into, start, keepsHighest);
}

/**
 * The whole volume flattened along a cut's axis: for each place in the
 * picture, the highest (or lowest) voxel behind it. Slices not here yet are
 * left out.
 *
 * @param {object} volume As for readCut.
 * @param {object} cut From cutAlong.
 * @param {string} projection One of PROJECTIONS.
 * @param {Float32Array} into Filled with the picture, row by row.
 * @returns {{ width: number, height: number }}
 */
export function readProjection(volume, cut, projection, into) {
  const width = volume.dimensions[cut.across];
  const height = volume.dimensions[cut.down];
  into.fill(NOT_LOADED, 0, width * height);
  for (let slice = 0; slice < volume.dimensions[2]; slice += 1) {
    addToProjection(volume, cut, projection, into, slice);
  }
  return { width, height };
}

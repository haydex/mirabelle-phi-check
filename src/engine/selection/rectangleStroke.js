/**
 * The voxels a rectangle drawn on a 2D pane takes in, worked out the way
 * Cornerstone's rectangle scissors works it out, so the same drag selects
 * the same box in either engine. The box is what a mask is made from.
 *
 * Cornerstone's rule, quirks included:
 *  - the rectangle's four corners are rounded to the nearest voxel, and the
 *    box around them is the most that can be taken in;
 *  - of those voxels, one is painted when its centre lies in the rectangle
 *    give or take one slice spacing (the spacing along the line of sight,
 *    whichever way the pane looks). Where the voxels are wider in the
 *    picture than that, a row the rounding added can fall outside again;
 *  - "in the rectangle" is measured along its bottom edge and along its
 *    diagonal (not its side), as Cornerstone measures it;
 *  - the selection is the box around the painted voxels.
 *
 * One case is not copied: a rectangle with no width (see directionOf).
 *
 * A rectangle is its four corners as patient positions: where the drawing
 * began, the corner beside it, the corner above or below it, and where the
 * pointer is now.
 */
import { cross, dot, lengthOf, normalize, subtract } from "../math/vec3";

const AXES = Object.freeze(["i", "j", "k"]);

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * A patient position moved onto the volume if it lies outside, so a
 * rectangle can't be drawn past the picture. Held to the voxels' centres.
 *
 * @param {object} imageData The volume's place in the patient.
 * @param {number[]} world
 * @returns {number[]}
 */
export function heldToVolume(imageData, world) {
  const dimensions = imageData.getDimensions();
  const index = imageData.worldToIndex(world, [0, 0, 0]);
  const held = index.map((voxel, axis) =>
    clamp(voxel, 0, dimensions[axis] - 1),
  );
  return imageData.indexToWorld(held, [0, 0, 0]);
}

/**
 * The rectangle between two patient positions, square to the pane.
 *
 * @param {object} pane The pane it is drawn on (worldToCanvas, canvasToWorld).
 * @param {number[]} from Where the drawing began.
 * @param {number[]} to Where the pointer is.
 * @returns {number[][]} Its four corners.
 */
export function rectangleCorners(pane, from, to) {
  const [fromX, fromY] = pane.worldToCanvas(from);
  const [toX, toY] = pane.worldToCanvas(to);
  return [
    [...from],
    pane.canvasToWorld([toX, fromY]),
    pane.canvasToWorld([fromX, toY]),
    [...to],
  ];
}

const roundedVoxels = (imageData, corners) =>
  corners.map((world) =>
    imageData.worldToIndex(world, [0, 0, 0]).map(Math.round),
  );

/**
 * The box around a rectangle's rounded corners: what is shown while it is
 * still being drawn.
 *
 * @returns {{ i: object, j: object, k: object }} `min` and `max` per axis.
 */
export function liveBounds(imageData, corners) {
  const voxels = roundedVoxels(imageData, corners);
  return Object.fromEntries(
    AXES.map((name, axis) => {
      const along = voxels.map((voxel) => voxel[axis]);
      return [name, { min: Math.min(...along), max: Math.max(...along) }];
    }),
  );
}

// The most a rectangle can take in: the box around its rounded corners,
// held to the volume. (Cornerstone starts each maximum at 0.)
function candidateBox(imageData, corners) {
  const dimensions = imageData.getDimensions();
  const voxels = roundedVoxels(imageData, corners);
  return [0, 1, 2].map((axis) => {
    const along = voxels.map((voxel) => voxel[axis]);
    return [
      Math.max(0, Math.min(...along)),
      Math.min(dimensions[axis] - 1, Math.max(0, ...along)),
    ];
  });
}

// How far apart the pane's slices are, in millimetres: Cornerstone's give
// or take.
function sliceSpacingAlong(imageData, viewPlaneNormal) {
  const direction = imageData.getDirection();
  const spacing = imageData.getSpacing();
  return Math.hypot(
    ...[0, 1, 2].map(
      (axis) =>
        dot(direction.slice(axis * 3, axis * 3 + 3), viewPlaneNormal) *
        spacing[axis],
    ),
  );
}

// Shorter than this, in millimetres, a side of the rectangle has no length:
// what is left is the rounding of going to the screen and back.
const NO_LENGTH = 1e-6;

// The way a side runs, or no way at all for one with no length.
//
// The one place this parts from Cornerstone, on purpose: Cornerstone takes
// the rounding left in a side of no length for its direction, so what a
// rectangle with no width selects there is chance. Here it selects the line
// it looks like.
const directionOf = (side) =>
  lengthOf(side) > NO_LENGTH ? normalize(side) : [0, 0, 0];

// Whether a patient position counts as inside the rectangle.
function insideRectangle([start, beside, , opposite], tolerance) {
  const alongEdge = subtract(beside, start);
  const alongDiagonal = subtract(opposite, start);
  const edgeLength = lengthOf(alongEdge);
  const diagonalLength = lengthOf(alongDiagonal);
  const edge = directionOf(alongEdge);
  const diagonal = directionOf(alongDiagonal);
  const normal = normalize(cross(edge, diagonal));
  return (world) => {
    const offset = subtract(world, start);
    const onEdge = dot(offset, edge);
    const onDiagonal = dot(offset, diagonal);
    return (
      onEdge >= -tolerance &&
      onEdge <= edgeLength + tolerance &&
      onDiagonal >= -tolerance &&
      onDiagonal <= diagonalLength + tolerance &&
      Math.abs(dot(offset, normal)) <= tolerance
    );
  };
}

/**
 * The box around the voxels a finished rectangle paints.
 *
 * @param {object} imageData The volume's place in the patient.
 * @param {number[][]} corners The rectangle (rectangleCorners).
 * @param {number[]} viewPlaneNormal The pane's line of sight.
 * @returns {{ i: object, j: object, k: object } | null} `min` and `max` per
 *   axis, or null when it paints nothing.
 */
export function paintedBounds(imageData, corners, viewPlaneNormal) {
  const [columns, rows, slices] = candidateBox(imageData, corners);
  const isInside = insideRectangle(
    corners,
    sliceSpacingAlong(imageData, viewPlaneNormal),
  );
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  const voxel = [0, 0, 0];
  const world = [0, 0, 0];
  for (voxel[2] = slices[0]; voxel[2] <= slices[1]; voxel[2] += 1) {
    for (voxel[1] = rows[0]; voxel[1] <= rows[1]; voxel[1] += 1) {
      for (voxel[0] = columns[0]; voxel[0] <= columns[1]; voxel[0] += 1) {
        if (!isInside(imageData.indexToWorld(voxel, world))) continue;
        for (let axis = 0; axis < 3; axis += 1) {
          low[axis] = Math.min(low[axis], voxel[axis]);
          high[axis] = Math.max(high[axis], voxel[axis]);
        }
      }
    }
  }
  if (low[0] === Infinity) return null;
  return Object.fromEntries(
    AXES.map((name, axis) => [name, { min: low[axis], max: high[axis] }]),
  );
}

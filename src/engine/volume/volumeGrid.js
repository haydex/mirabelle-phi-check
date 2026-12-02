/**
 * Where a volume's voxels sit in the patient. The camera fits itself to these
 * numbers, and the ray march uses them to turn patient positions into texture
 * coordinates.
 *
 * A grid is { dimensions, spacing, origin, axes }: the voxel counts, a voxel's
 * size in millimetres, the patient position of the first voxel's centre, and
 * the patient direction the columns, rows and slices run in.
 */
import { addScaled, dot } from "../math/vec3";

/**
 * @param {object} volume
 * @param {number[]} volume.dimensions
 * @param {number[]} volume.spacing
 * @param {number[]} volume.origin
 * @param {ArrayLike<number>} volume.direction Nine numbers: the direction of
 *   the columns, then the rows, then the slices (as Cornerstone keeps it).
 */
export function createGrid({ dimensions, spacing, origin, direction }) {
  const directions = Array.from(direction);
  return {
    dimensions: [...dimensions],
    spacing: [...spacing],
    origin: [...origin],
    axes: [0, 3, 6].map((start) => directions.slice(start, start + 3)),
  };
}

/** The same volume keeping every `stride`th voxel along each axis. */
export function thinnedGrid(grid, stride) {
  return {
    ...grid,
    dimensions: grid.dimensions.map((count) => Math.ceil(count / stride)),
    spacing: grid.spacing.map((size) => size * stride),
  };
}

/** The patient position of a voxel's centre. */
export function indexToWorld(grid, index) {
  return grid.axes.reduce(
    (point, axis, i) => addScaled(point, axis, index[i] * grid.spacing[i]),
    grid.origin,
  );
}

/**
 * Turns patient positions into the volume texture's coordinates, where each
 * axis runs from 0 to 1 across the voxels: `rows` times a position, plus
 * `offset`.
 */
export function textureTransform(grid) {
  const rows = grid.axes.map((axis, i) =>
    axis.map((value) => value / (grid.spacing[i] * grid.dimensions[i])),
  );
  const offset = grid.axes.map(
    (axis, i) =>
      (0.5 - dot(grid.origin, axis) / grid.spacing[i]) / grid.dimensions[i],
  );
  return { rows, offset };
}

export const toTexturePoint = ({ rows, offset }, point) =>
  rows.map((row, i) => dot(row, point) + offset[i]);

export const toTextureVector = ({ rows }, vector) =>
  rows.map((row) => dot(row, vector));

// The corners of the box around the whole of every voxel: half a voxel past
// the outer voxels' centres.
function outerCorners(grid) {
  const ends = grid.dimensions.map((count) => [-0.5, count - 0.5]);
  const corners = [];
  for (const column of ends[0]) {
    for (const row of ends[1]) {
      for (const slice of ends[2]) {
        corners.push(indexToWorld(grid, [column, row, slice]));
      }
    }
  }
  return corners;
}

/**
 * What the camera fits itself to, which is what Cornerstone fits its own to,
 * so a volume opens at the same size in either engine: a box around the
 * volume along the patient's axes, and the middle voxel.
 *
 * The box is Cornerstone's, quirk included: it takes the box around every
 * voxel, then half a voxel off each side, by the voxel's size along the
 * axis of the same number. For a volume that lies along the patient's axes
 * that is the box around the voxel centres. For a tilted or turned one it
 * is a little off, and copied so the two engines frame alike.
 *
 * @returns {{ box: number[][], center: number[], radius: number }} `box` is
 *   [low, high] along each patient axis.
 */
export function fitTarget(grid) {
  const corners = outerCorners(grid);
  const box = [0, 1, 2].map((axis) => {
    const along = corners.map((corner) => corner[axis]);
    const inset = grid.spacing[axis] / 2;
    return [Math.min(...along) + inset, Math.max(...along) - inset];
  });
  const middleVoxel = grid.dimensions.map((count) => Math.floor(count / 2));
  return {
    box,
    center: indexToWorld(grid, middleVoxel),
    radius: 0.5 * Math.hypot(...box.map(([low, high]) => high - low)) || 0.5,
  };
}

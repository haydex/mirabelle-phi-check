/**
 * The volume cut into small bricks, each remembering the lowest and highest
 * value inside it. With the opacity curve, that says which bricks show
 * nothing, and the ray march jumps over those instead of sampling them. Most
 * of a CT is air, so this is where most of the speed comes from.
 *
 * A sample inside a brick is blended from the voxels around it, which reach
 * one voxel past the brick on every side, so a brick's range covers that
 * border too.
 */

export const BRICK_VOXELS = 8;

/**
 * @param {number[]} dimensions The volume's voxel counts.
 */
export function createBricks(dimensions) {
  const counts = dimensions.map((count) => Math.ceil(count / BRICK_VOXELS));
  const total = counts[0] * counts[1] * counts[2];
  return {
    counts,
    // Until a brick's slices arrive it holds nothing, which reads as empty.
    lowest: new Float32Array(total).fill(Infinity),
    highest: new Float32Array(total).fill(-Infinity),
    occupied: new Uint8Array(total),
  };
}

// The first and last voxel a brick's range covers along one axis.
function voxelsOfBrick(brick, voxelCount) {
  return [
    Math.max(0, brick * BRICK_VOXELS - 1),
    Math.min(voxelCount - 1, (brick + 1) * BRICK_VOXELS),
  ];
}

// The bricks, front to back, whose range a slice belongs to: its own, and a
// neighbour's when it is that neighbour's border.
function layersOfSlice(slice, layerCount) {
  const own = Math.floor(slice / BRICK_VOXELS);
  const layers = [own];
  if (slice === own * BRICK_VOXELS && own > 0) layers.push(own - 1);
  const isLastOfBrick = slice === (own + 1) * BRICK_VOXELS - 1;
  if (isLastOfBrick && own + 1 < layerCount) layers.push(own + 1);
  return layers;
}

function rangeOfBlock(values, columns, [firstColumn, lastColumn], rowRange) {
  let lowest = Infinity;
  let highest = -Infinity;
  for (let row = rowRange[0]; row <= rowRange[1]; row += 1) {
    const rowStart = row * columns;
    for (let column = firstColumn; column <= lastColumn; column += 1) {
      const value = values[rowStart + column];
      if (value < lowest) lowest = value;
      if (value > highest) highest = value;
    }
  }
  return [lowest, highest];
}

/**
 * Take one slice's values into the bricks it belongs to.
 *
 * @param {object} bricks
 * @param {number[]} sliceSize The slice's [columns, rows].
 * @param {number} slice Its place in the volume.
 * @param {ArrayLike<number>} values Its voxels, row by row.
 */
export function addSliceToBricks(bricks, [columns, rows], slice, values) {
  const [across, down, deep] = bricks.counts;
  const layers = layersOfSlice(slice, deep);
  for (let brickRow = 0; brickRow < down; brickRow += 1) {
    const rowRange = voxelsOfBrick(brickRow, rows);
    for (let brickColumn = 0; brickColumn < across; brickColumn += 1) {
      const [lowest, highest] = rangeOfBlock(
        values,
        columns,
        voxelsOfBrick(brickColumn, columns),
        rowRange,
      );
      for (const layer of layers) {
        const brick = (layer * down + brickRow) * across + brickColumn;
        if (lowest < bricks.lowest[brick]) bricks.lowest[brick] = lowest;
        if (highest > bricks.highest[brick]) bricks.highest[brick] = highest;
      }
    }
  }
}

/**
 * Work out which bricks show something, into `bricks.occupied` (255 or 0).
 *
 * @param {object} bricks
 * @param {(lowest: number, highest: number) => boolean} showsBetween
 * @returns {{ low: number[], high: number[] } | null} The first and last
 *   occupied brick along each axis, or null when nothing shows.
 */
export function markOccupiedBricks(bricks, showsBetween) {
  const [across, down, deep] = bricks.counts;
  const low = [across, down, deep];
  const high = [-1, -1, -1];
  let brick = 0;
  for (let layer = 0; layer < deep; layer += 1) {
    for (let row = 0; row < down; row += 1) {
      for (let column = 0; column < across; column += 1) {
        const shows = showsBetween(bricks.lowest[brick], bricks.highest[brick]);
        bricks.occupied[brick] = shows ? 255 : 0;
        if (shows) growBox(low, high, [column, row, layer]);
        brick += 1;
      }
    }
  }
  return high[0] < 0 ? null : { low, high };
}

function growBox(low, high, place) {
  for (let axis = 0; axis < 3; axis += 1) {
    if (place[axis] < low[axis]) low[axis] = place[axis];
    if (place[axis] > high[axis]) high[axis] = place[axis];
  }
}

/**
 * Mark every brick a box touches as showing something, whatever its values:
 * a mask box is drawn over empty air too.
 *
 * @param {object} bricks
 * @param {number[]} voxelCounts The volume's voxel counts.
 * @param {number[]} low The box's low corner, as shares of the volume.
 * @param {number[]} high Its high corner.
 * @param {{ low: number[], high: number[] } | null} occupiedBox What
 *   markOccupiedBricks returned.
 * @returns {{ low: number[], high: number[] }} That box, grown to hold this one.
 */
export function occupyBox(bricks, voxelCounts, low, high, occupiedBox) {
  const first = [];
  const last = [];
  for (let axis = 0; axis < 3; axis += 1) {
    const perBrick = BRICK_VOXELS / voxelCounts[axis];
    const lastBrick = bricks.counts[axis] - 1;
    first.push(
      Math.min(lastBrick, Math.max(0, Math.floor(low[axis] / perBrick))),
    );
    last.push(
      Math.min(lastBrick, Math.max(0, Math.floor(high[axis] / perBrick))),
    );
  }
  const [across, down] = bricks.counts;
  for (let layer = first[2]; layer <= last[2]; layer += 1) {
    for (let row = first[1]; row <= last[1]; row += 1) {
      const rowStart = (layer * down + row) * across;
      bricks.occupied.fill(255, rowStart + first[0], rowStart + last[0] + 1);
    }
  }
  const grown = occupiedBox ?? { low: [...first], high: [...last] };
  growBox(grown.low, grown.high, first);
  growBox(grown.low, grown.high, last);
  return grown;
}

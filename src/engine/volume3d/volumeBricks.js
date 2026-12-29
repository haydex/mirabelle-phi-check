/**
 * The volume cut into small bricks, each remembering the lowest and highest
 * value inside it. With the opacity curve, that says which bricks show
 * nothing, and the ray march jumps over those instead of sampling them. Most
 * of a CT is air, so this is where most of the speed comes from.
 *
 * A sample inside a brick is blended from the voxels around it, which reach
 * one voxel past the brick on every side, so a brick's range covers that
 * border too.
 *
 * Reading every voxel of a volume for its ranges takes a while (0.7 ms a
 * 512 x 512 slice), and a volume's slices don't change while it is held. So
 * the ranges are kept beside the volume, and a pane that shows it again, as
 * when the curator comes back to an exam, starts with them worked out.
 *
 * A slice that arrives changes the ranges of one layer of bricks, or two.
 * Which bricks show something is then worked out again for those layers
 * alone (markNewLayers): a big exam has half a million bricks, and going
 * through them all for each of its thousand slices held the page up for the
 * whole of its download.
 */

export const BRICK_VOXELS = 8;

// Each held volume's ranges, by the object that holds its slices: they go
// when it does.
const keptRanges = new WeakMap();

function newRanges(dimensions, counts) {
  const total = counts[0] * counts[1] * counts[2];
  return {
    counts,
    // Until a brick's slices arrive it holds nothing, which reads as empty.
    lowest: new Float32Array(total).fill(Infinity),
    highest: new Float32Array(total).fill(-Infinity),
    // The slices whose values the ranges already take in.
    slicesIn: new Uint8Array(dimensions[2]),
  };
}

const isFor = (ranges, dimensions, counts) =>
  ranges.slicesIn.length === dimensions[2] &&
  ranges.counts.every((count, axis) => count === counts[axis]);

// The ranges kept for `owner` if they are of a volume cut into these bricks,
// else new ones, kept from now on. With no owner nothing is kept.
function rangesFor(owner, dimensions, counts) {
  const kept = owner && keptRanges.get(owner);
  if (kept && isFor(kept, dimensions, counts)) return kept;
  const ranges = newRanges(dimensions, counts);
  if (owner) keptRanges.set(owner, ranges);
  return ranges;
}

/**
 * @param {number[]} dimensions The volume's voxel counts.
 * @param {object} [owner] What holds the volume's slices in memory (the
 *   engine's volume). The bricks' ranges are kept for as long as it is, and
 *   handed to the next pane that shows the same volume.
 */
export function createBricks(dimensions, owner) {
  const counts = dimensions.map((count) => Math.ceil(count / BRICK_VOXELS));
  const { lowest, highest, slicesIn } = rangesFor(owner, dimensions, counts);
  return {
    counts,
    lowest,
    highest,
    slicesIn,
    // Which bricks show something depends on the pane's look, so each pane
    // has its own.
    occupied: new Uint8Array(lowest.length),
    // The layers of bricks, front to back, that got a slice since `occupied`
    // was last worked out for them.
    newLayers: new Uint8Array(counts[2]),
  };
}

// The first and last voxel a brick's range covers along one axis.
const firstVoxelOf = (brick) => Math.max(0, brick * BRICK_VOXELS - 1);
const lastVoxelOf = (brick, voxelCount) =>
  Math.min(voxelCount - 1, (brick + 1) * BRICK_VOXELS);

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

// Room for one value a column of a slice, twice: made once for a volume.
function columnRangesOf(bricks, columns) {
  bricks.columnRanges ??= {
    low: new Float32Array(columns),
    high: new Float32Array(columns),
  };
  return bricks.columnRanges;
}

// Each column's lowest and highest value over some rows of a slice. Whole
// rows are read one after another, and Math.min and Math.max make no
// decision the processor has to guess at: three times as quick as going
// through each brick's own block of voxels, with the same ranges. A column
// that holds a value that isn't a number ends as not a number.
function readColumnRanges(values, columns, firstRow, lastRow, { low, high }) {
  const start = firstRow * columns;
  for (let column = 0; column < columns; column += 1) {
    low[column] = values[start + column];
    high[column] = values[start + column];
  }
  for (let row = firstRow + 1; row <= lastRow; row += 1) {
    const rowStart = row * columns;
    for (let column = 0; column < columns; column += 1) {
      const value = values[rowStart + column];
      low[column] = Math.min(low[column], value);
      high[column] = Math.max(high[column], value);
    }
  }
}

function lowestOf(low, first, last) {
  let lowest = low[first];
  for (let at = first + 1; at <= last; at += 1) {
    lowest = Math.min(lowest, low[at]);
  }
  return lowest;
}

function highestOf(high, first, last) {
  let highest = high[first];
  for (let at = first + 1; at <= last; at += 1) {
    highest = Math.max(highest, high[at]);
  }
  return highest;
}

// A block's range voxel by voxel, which passes over what isn't a number.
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

// Widens one brick's range, in each of the layers the slice belongs to.
function widenBricks(bricks, layers, placeInLayer, lowest, highest) {
  const perLayer = bricks.counts[0] * bricks.counts[1];
  for (let index = 0; index < layers.length; index += 1) {
    const brick = layers[index] * perLayer + placeInLayer;
    if (lowest < bricks.lowest[brick]) bricks.lowest[brick] = lowest;
    if (highest > bricks.highest[brick]) bricks.highest[brick] = highest;
  }
}

// One row of bricks takes in the slice's rows it covers.
function addRowsToBrickRow(bricks, layers, brickRow, values, [columns, rows]) {
  const across = bricks.counts[0];
  const rowRange = [firstVoxelOf(brickRow), lastVoxelOf(brickRow, rows)];
  const ranges = columnRangesOf(bricks, columns);
  readColumnRanges(values, columns, rowRange[0], rowRange[1], ranges);
  for (let brickColumn = 0; brickColumn < across; brickColumn += 1) {
    const first = firstVoxelOf(brickColumn);
    const last = lastVoxelOf(brickColumn, columns);
    let lowest = lowestOf(ranges.low, first, last);
    let highest = highestOf(ranges.high, first, last);
    if (Number.isNaN(lowest) || Number.isNaN(highest)) {
      [lowest, highest] = rangeOfBlock(
        values,
        columns,
        [first, last],
        rowRange,
      );
    }
    widenBricks(
      bricks,
      layers,
      brickRow * across + brickColumn,
      lowest,
      highest,
    );
  }
}

/**
 * Take one slice's values into the bricks it belongs to, and note their
 * layers as new (markNewLayers). A slice the ranges already take in (from
 * this pane, or an earlier one on the same volume) changes none of them.
 *
 * @param {object} bricks
 * @param {number[]} sliceSize The slice's [columns, rows].
 * @param {number} slice Its place in the volume.
 * @param {ArrayLike<number>} values Its voxels, row by row.
 */
export function addSliceToBricks(bricks, sliceSize, slice, values) {
  const [, down, deep] = bricks.counts;
  const layers = layersOfSlice(slice, deep);
  layers.forEach((layer) => {
    bricks.newLayers[layer] = 1;
  });
  if (bricks.slicesIn[slice]) return;
  bricks.slicesIn[slice] = 1;
  for (let brickRow = 0; brickRow < down; brickRow += 1) {
    addRowsToBrickRow(bricks, layers, brickRow, values, sliceSize);
  }
}

const emptyBox = ([across, down, deep]) => ({
  low: [across, down, deep],
  high: [-1, -1, -1],
});

const boxOrNull = (box) => (box.high[0] < 0 ? null : box);

// Works out which bricks of one layer show something, and grows `box` to
// hold them.
function markLayer(bricks, showsBetween, layer, box) {
  const [across, down] = bricks.counts;
  let brick = layer * down * across;
  for (let row = 0; row < down; row += 1) {
    for (let column = 0; column < across; column += 1) {
      const shows = showsBetween(bricks.lowest[brick], bricks.highest[brick]);
      bricks.occupied[brick] = shows ? 255 : 0;
      if (shows) growBoxTo(box, column, row, layer);
      brick += 1;
    }
  }
}

function growBoxTo({ low, high }, column, row, layer) {
  if (column < low[0]) low[0] = column;
  if (column > high[0]) high[0] = column;
  if (row < low[1]) low[1] = row;
  if (row > high[1]) high[1] = row;
  if (layer < low[2]) low[2] = layer;
  if (layer > high[2]) high[2] = layer;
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
  const box = emptyBox(bricks.counts);
  for (let layer = 0; layer < bricks.counts[2]; layer += 1) {
    markLayer(bricks, showsBetween, layer, box);
  }
  bricks.newLayers.fill(0);
  return boxOrNull(box);
}

// The new layers as runs of neighbours, each [first, last].
function runsOfNewLayers(newLayers) {
  const runs = [];
  for (let layer = 0; layer < newLayers.length; layer += 1) {
    if (!newLayers[layer]) continue;
    const run = runs[runs.length - 1];
    if (run && run[1] === layer - 1) run[1] = layer;
    else runs.push([layer, layer]);
  }
  return runs;
}

/**
 * The same for the layers of bricks that got a slice since they were last
 * worked out, and for no others: the rest of `bricks.occupied` is as it was.
 * It is for slices arriving under a look that hasn't changed. A brick's
 * range only widens as slices arrive, so a brick that showed something
 * still does, and the box only grows.
 *
 * @param {object} bricks
 * @param {(lowest: number, highest: number) => boolean} showsBetween
 * @param {{ low: number[], high: number[] } | null} box What the occupied
 *   bricks reached before (markOccupiedBricks, or this).
 * @returns {{ box: { low: number[], high: number[] } | null,
 *   runs: number[][] }} The box grown to hold what the new layers show, and
 *   the layers worked out, as runs of neighbours [first, last].
 */
export function markNewLayers(bricks, showsBetween, box) {
  const grown = box
    ? { low: [...box.low], high: [...box.high] }
    : emptyBox(bricks.counts);
  const runs = runsOfNewLayers(bricks.newLayers);
  runs.forEach(([first, last]) => {
    for (let layer = first; layer <= last; layer += 1) {
      markLayer(bricks, showsBetween, layer, grown);
    }
  });
  bricks.newLayers.fill(0);
  return { box: boxOrNull(grown), runs };
}

function growBox(low, high, place) {
  for (let axis = 0; axis < 3; axis += 1) {
    if (place[axis] < low[axis]) low[axis] = place[axis];
    if (place[axis] > high[axis]) high[axis] = place[axis];
  }
}

/**
 * The bricks a mask box touches, first and last along each axis. It is drawn
 * over empty air too, so the rays have to reach it, but it doesn't make its
 * bricks count as occupied: the shader works out where a ray crosses its
 * glass, and goes on jumping over the empty bricks inside.
 *
 * @param {{ low: number[], high: number[] } | null} box The bricks to march
 *   through so far (markOccupiedBricks), or null for none.
 * @param {object} bricks
 * @param {number[]} voxelCounts The volume's voxel counts.
 * @param {number[]} low The mask box's low corner, as shares of the volume.
 * @param {number[]} high Its high corner.
 * @returns {{ low: number[], high: number[] }} `box`, grown to hold them.
 */
export function boxGrownToHold(box, bricks, voxelCounts, low, high) {
  const brickAt = (share, axis) => {
    const brick = Math.floor((share * voxelCounts[axis]) / BRICK_VOXELS);
    return Math.min(bricks.counts[axis] - 1, Math.max(0, brick));
  };
  const first = low.map(brickAt);
  const last = high.map(brickAt);
  const grown = {
    low: [...(box?.low ?? first)],
    high: [...(box?.high ?? last)],
  };
  growBox(grown.low, grown.high, first);
  growBox(grown.low, grown.high, last);
  return grown;
}

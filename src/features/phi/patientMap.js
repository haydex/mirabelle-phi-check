/**
 * A rough map of where the patient is in a frame: everything the flood from the
 * image's edge through plain background doesn't reach. A hit's place on it is a
 * fact the series logic and the panel can use; it doesn't decide what's text.
 */

const ANATOMY_GRID_SIDE = 128;
const MIN_ANATOMY_CELL_PX = 2;
const MIN_ANATOMY_AREA_SHARE = 0.02;
const MIN_BACKGROUND_SHARE = 0.05;
const MIN_BRIGHT_BACKGROUND_SHARE = 0.3;
const QUIET_CELL_SPREAD = 9;
const BACKGROUND_LEVEL_TOLERANCE = 8;
const MIN_BRIGHT_CLASS_SHARE = 0.08;
// A line with at least this share of it on the map counts as on the patient.
export const ANATOMY_LINE_SHARE = 0.5;
function otsuLevel(histogram) {
  let total = 0;
  let sum = 0;
  for (let i = 0; i < 256; i += 1) {
    total += histogram[i];
    sum += i * histogram[i];
  }
  let below = 0;
  let sumBelow = 0;
  let best = 0;
  let bestVariance = -1;
  for (let i = 0; i < 256; i += 1) {
    below += histogram[i];
    if (below === 0) continue;
    const above = total - below;
    if (above === 0) break;
    sumBelow += i * histogram[i];
    const difference = sumBelow / below - (sum - sumBelow) / above;
    const variance = below * above * difference * difference;
    if (variance > bestVariance) {
      bestVariance = variance;
      best = i;
    }
  }
  return best;
}

function cellMeans(gray, width, height, cell) {
  const columns = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const sums = new Float64Array(columns * rows);
  const squares = new Float64Array(columns * rows);
  const counts = new Uint32Array(columns * rows);
  for (let y = 0; y < height; y += 1) {
    const row = Math.floor(y / cell) * columns;
    for (let x = 0; x < width; x += 1) {
      const at = row + Math.floor(x / cell);
      const value = gray[y * width + x];
      sums[at] += value;
      squares[at] += value * value;
      counts[at] += 1;
    }
  }
  const means = new Uint8Array(columns * rows);
  const spreads = new Float32Array(columns * rows);
  for (let i = 0; i < means.length; i += 1) {
    const average = sums[i] / counts[i];
    means[i] = average;
    spreads[i] = Math.sqrt(Math.max(squares[i] / counts[i] - average ** 2, 0));
  }
  return { means, spreads, columns, rows };
}

// The level between background and patient. Two passes, because a few very bright
// cells (hot organs on PET) can take the first split for themselves.
function patientLevel(means) {
  const histogram = new Uint32Array(256);
  for (let i = 0; i < means.length; i += 1) histogram[means[i]] += 1;
  const first = otsuLevel(histogram);
  let bright = 0;
  for (let i = first + 1; i < 256; i += 1) bright += histogram[i];
  if (bright >= means.length * MIN_BRIGHT_CLASS_SHARE) return first;
  const dark = histogram.slice();
  dark.fill(0, first + 1);
  return otsuLevel(dark);
}

function eachNeighbour(at, columns, rows, visit) {
  const x = at % columns;
  if (x > 0) visit(at - 1);
  if (x < columns - 1) visit(at + 1);
  if (at >= columns) visit(at - columns);
  if (at < columns * (rows - 1)) visit(at + columns);
}

function dilated(cells, columns, rows) {
  const out = cells.slice();
  for (let at = 0; at < cells.length; at += 1) {
    if (!cells[at]) continue;
    eachNeighbour(at, columns, rows, (next) => {
      out[next] = 1;
    });
  }
  return out;
}

function eroded(cells, columns, rows) {
  const out = cells.slice();
  for (let at = 0; at < cells.length; at += 1) {
    if (!cells[at]) continue;
    const x = at % columns;
    const y = (at - x) / columns;
    if (x === 0 || y === 0 || x === columns - 1 || y === rows - 1) continue;
    eachNeighbour(at, columns, rows, (next) => {
      if (!cells[next]) out[at] = 0;
    });
  }
  return out;
}

// Keeps only the connected parts of at least `minCells`.
function withoutSmallParts(cells, columns, rows, minCells) {
  const out = new Uint8Array(cells.length);
  const seen = new Uint8Array(cells.length);
  const stack = [];
  for (let start = 0; start < cells.length; start += 1) {
    if (!cells[start] || seen[start]) continue;
    const part = [];
    stack.push(start);
    seen[start] = 1;
    while (stack.length > 0) {
      const at = stack.pop();
      part.push(at);
      eachNeighbour(at, columns, rows, (next) => {
        if (cells[next] && !seen[next]) {
          seen[next] = 1;
          stack.push(next);
        }
      });
    }
    if (part.length >= minCells) {
      for (const at of part) out[at] = 1;
    }
  }
  return out;
}

// What the edge of the image can reach without crossing the patient. Whatever it
// can't is inside them: lungs and sinuses are dark, and still the patient.
function reachableFromEdge(blocked, columns, rows) {
  const reached = new Uint8Array(blocked.length);
  const stack = [];
  const start = (at) => {
    if (!blocked[at] && !reached[at]) {
      reached[at] = 1;
      stack.push(at);
    }
  };
  for (let x = 0; x < columns; x += 1) {
    start(x);
    start((rows - 1) * columns + x);
  }
  for (let y = 0; y < rows; y += 1) {
    start(y * columns);
    start(y * columns + columns - 1);
  }
  while (stack.length > 0) {
    eachNeighbour(stack.pop(), columns, rows, start);
  }
  return reached;
}

// The commonest level around the image's border: the background, if it has one.
function borderLevel(means, columns, rows) {
  const histogram = new Uint32Array(256);
  for (let x = 0; x < columns; x += 1) {
    histogram[means[x]] += 1;
    histogram[means[(rows - 1) * columns + x]] += 1;
  }
  for (let y = 1; y < rows - 1; y += 1) {
    histogram[means[y * columns]] += 1;
    histogram[means[y * columns + columns - 1]] += 1;
  }
  let best = 0;
  let bestCount = -1;
  for (let level = 0; level < 256; level += 1) {
    let count = 0;
    const to = Math.min(level + BACKGROUND_LEVEL_TOLERANCE, 255);
    const from = Math.max(level - BACKGROUND_LEVEL_TOLERANCE, 0);
    for (let near = from; near <= to; near += 1) count += histogram[near];
    if (count > bestCount) {
      bestCount = count;
      best = level;
    }
  }
  return best;
}

// Where the patient is in the frame: whatever plain background, reached from the
// image's edge, doesn't cover. That takes in dark parts of the patient the
// background can't reach, like lungs and sinuses. Thin strips are opened away, so
// a line or a page of text on black doesn't count as a patient.
export function anatomyMap({ gray, width, height }) {
  const cell = Math.max(
    Math.ceil(Math.max(width, height) / ANATOMY_GRID_SIDE),
    MIN_ANATOMY_CELL_PX,
  );
  const { means, spreads, columns, rows } = cellMeans(
    gray,
    width,
    height,
    cell,
  );
  const allPatient = () => ({
    cells: new Uint8Array(means.length).fill(1),
    columns,
    cell,
  });
  const background = borderLevel(means, columns, rows);
  // A bright border is rarely background: usually the patient fills the frame. But
  // it is on a light page or a film kept inverted, where most of it is plain.
  const minBackgroundShare =
    background > patientLevel(means)
      ? MIN_BRIGHT_BACKGROUND_SHARE
      : MIN_BACKGROUND_SHARE;

  const blocked = new Uint8Array(means.length);
  for (let i = 0; i < means.length; i += 1) {
    const isPlain = spreads[i] <= QUIET_CELL_SPREAD;
    const isAtLevel =
      Math.abs(means[i] - background) <= BACKGROUND_LEVEL_TOLERANCE;
    blocked[i] = isPlain && isAtLevel ? 0 : 1;
  }
  const reached = reachableFromEdge(blocked, columns, rows);
  const reachedCells = reached.reduce((sum, value) => sum + value, 0);
  if (reachedCells < means.length * minBackgroundShare) return allPatient();

  const unreached = reached.map((value) => (value ? 0 : 1));
  const core = withoutSmallParts(
    eroded(unreached, columns, rows),
    columns,
    rows,
    Math.ceil(means.length * MIN_ANATOMY_AREA_SHARE),
  );
  const cells = dilated(dilated(core, columns, rows), columns, rows);
  return { cells, columns, cell };
}

export function anatomyShare({ cells, columns, cell }, bounds) {
  const x0 = Math.floor(bounds.x0 / cell);
  const x1 = Math.floor(bounds.x1 / cell);
  const y0 = Math.floor(bounds.y0 / cell);
  const y1 = Math.floor(bounds.y1 / cell);
  let inside = 0;
  let total = 0;
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      inside += cells[y * columns + x];
      total += 1;
    }
  }
  return inside / total;
}

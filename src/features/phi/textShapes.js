/**
 * The first stage of the burned-in text detector: from an image's pixels to the
 * shapes in it that are the size of a character. See burnedInText.js.
 */

const MAX_SIDE = 1024;
const MIN_CHAR_HEIGHT = 5;
const MAX_CHAR_HEIGHT_SHARE = 0.1;
const MIN_MAX_CHAR_HEIGHT = 24;
const WINDOW_RADIUS = 16;
// A letter's strokes are cleanest at about half its contrast: lower and the antialiased fringes join letters up
// and let them merge with what's around them; higher and strokes break. Contrast isn't known in advance, so the
// mask is cut at several levels, each under twice the one before.
const BASE_CONTRAST = 28;
const NOISE_MULTIPLE = 4.5;
const LEVEL_FACTORS = [1, 1.8, 3.2, 5.6];
const MAX_LEVEL_CONTRAST = 235;
const MAX_FOREGROUND_SHARE = 0.3;
// The display range leaves out this share of pixels at the top, and at the bottom if they're far below the rest.
// With everything else within this many of its bins, it looks again closer in: each look narrows it a hundredfold,
// so a few cover any Float32.
const RANGE_TAIL_SHARE = 0.0002;
const RANGE_BINS = 1024;
const MIN_RANGE_BINS = 8;
const MAX_RANGE_LOOKS = 20;
// Wider than this many heights, a shape is taken as letters that have run together: even a W is narrower.
const WHOLE_SHAPE_WIDTH = 1.35;
export const GRID_ROWS = 16;
export const GRID_COLS = 12;
export const GRID = GRID_ROWS * GRID_COLS;

function poolFactor(width, height) {
  return Math.ceil(Math.max(width, height) / MAX_SIDE);
}

// The first channel's bins between `low` and `high`, values outside counting in the end bins, and the bins that
// hold its lowest and highest `tail` values.
function tailBins(pixels, samplesPerPixel, low, high, tail) {
  const bins = new Uint32Array(RANGE_BINS);
  const binScale = (RANGE_BINS - 1) / (high - low);
  for (let i = 0; i < pixels.length; i += samplesPerPixel) {
    const bin = Math.floor((pixels[i] - low) * binScale);
    bins[bin < 0 ? 0 : bin >= RANGE_BINS ? RANGE_BINS - 1 : bin] += 1;
  }
  let remaining = tail;
  let top = RANGE_BINS - 1;
  while (top > 0 && remaining > bins[top]) {
    remaining -= bins[top];
    top -= 1;
  }
  remaining = tail;
  let bottom = 0;
  while (bottom < top && remaining > bins[bottom]) {
    remaining -= bins[bottom];
    bottom += 1;
  }
  return { binScale, bottom, top };
}

// The range to scale to 8 bits with. Its ends are percentiles rather than the extremes, so a few stray values, hot
// or cold, don't squash everything else into a few grey levels. Values that aren't finite are left out.
function displayRange(pixels, count, samplesPerPixel) {
  // A canvas's alpha isn't part of the picture, and its opaque 255 would set
  // the top of the range.
  const skipsAlpha = samplesPerPixel === 4;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < pixels.length; i += 1) {
    if (skipsAlpha && i % 4 === 3) continue;
    const value = pixels[i];
    if (value < low && value !== -Infinity) low = value;
    if (value > high && value !== Infinity) high = value;
  }
  if (!(high > low) || !Number.isFinite(high - low)) return null;
  const tail = Math.ceil(count * RANGE_TAIL_SHARE);
  for (let look = 1; ; look += 1) {
    const { binScale, bottom, top } = tailBins(
      pixels,
      samplesPerPixel,
      low,
      high,
      tail,
    );
    const topValue = low + (top + 1) / binScale;
    // All but the stray values in a few bins: they're far off, so look again closer in.
    if (top - bottom < MIN_RANGE_BINS && look < MAX_RANGE_LOOKS) {
      low += bottom / binScale;
      high = Math.min(topValue, high);
      continue;
    }
    // Stray values below are left out too if they'd take more of the grey levels than everything else. Whole
    // numbers stay whole: textLines reads them as a sign of integer data.
    const from =
      bottom > top - bottom
        ? Math.max(Math.floor(low + bottom / binScale), low)
        : low;
    return { low: from, high: Math.min(Math.max(topValue, from + 1e-6), high) };
  }
}

// The brightest channel of each pixel, so coloured text stands out as well as white.
function brightestChannel(pixels, width, height, samplesPerPixel) {
  if (samplesPerPixel === 1) return pixels;
  const channels = Math.min(samplesPerPixel, 3);
  const out = new Float32Array(width * height);
  for (let i = 0; i < out.length; i += 1) {
    const offset = i * samplesPerPixel;
    let value = pixels[offset];
    for (let s = 1; s < channels; s += 1) {
      if (pixels[offset + s] > value) value = pixels[offset + s];
    }
    out[i] = value;
  }
  return out;
}

// Scales to 8 bits and shrinks by `factor`, keeping each block's brightest pixel for the bright pass and its darkest
// for the dark pass, so thin strokes survive. Dark comes back inverted, so both passes look for bright strokes.
function pooledFrames(values, width, height, factor, range) {
  const outWidth = Math.floor(width / factor);
  const outHeight = Math.floor(height / factor);
  const count = outWidth * outHeight;
  const brightGray = new Uint8Array(count);
  const darkGray = new Uint8Array(count);
  const brightRaw = new Float32Array(count);
  const darkRaw = new Float32Array(count);
  const scale = 255 / (range.high - range.low);
  const { low } = range;
  let hasNaN = false;
  for (let y = 0; y < outHeight; y += 1) {
    for (let x = 0; x < outWidth; x += 1) {
      const blockStart = y * factor * width + x * factor;
      let highest = values[blockStart];
      let lowest = highest;
      for (let dy = 0; dy < factor; dy += 1) {
        const rowStart = blockStart + dy * width;
        for (let at = rowStart; at < rowStart + factor; at += 1) {
          const value = values[at];
          if (value > highest) highest = value;
          else if (value < lowest) lowest = value;
        }
      }
      if (highest !== highest) hasNaN = true;
      const out = y * outWidth + x;
      const top = (highest - low) * scale;
      const bottom = (lowest - low) * scale;
      brightGray[out] = top < 0 ? 0 : top > 255 ? 255 : top;
      darkGray[out] = 255 - (bottom < 0 ? 0 : bottom > 255 ? 255 : bottom);
      brightRaw[out] = highest;
      darkRaw[out] = lowest;
    }
  }
  return {
    bright: {
      gray: brightGray,
      raw: brightRaw,
      width: outWidth,
      height: outHeight,
    },
    dark: { gray: darkGray, raw: darkRaw, width: outWidth, height: outHeight },
    hasNaN,
  };
}

// How far each pixel stands above the mean of the window around it.
export function deviationImage(gray, width, height) {
  const stride = width + 1;
  const integral = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    for (let x = 0; x < width; x += 1) {
      rowSum += gray[y * width + x];
      integral[(y + 1) * stride + x + 1] =
        integral[y * stride + x + 1] + rowSum;
    }
  }
  const deviation = new Int16Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const top = Math.max(y - WINDOW_RADIUS, 0);
    const bottom = Math.min(y + WINDOW_RADIUS + 1, height);
    const rows = bottom - top;
    for (let x = 0; x < width; x += 1) {
      const left = Math.max(x - WINDOW_RADIUS, 0);
      const right = Math.min(x + WINDOW_RADIUS + 1, width);
      const sum =
        integral[bottom * stride + right] -
        integral[top * stride + right] -
        integral[bottom * stride + left] +
        integral[top * stride + left];
      deviation[y * width + x] =
        gray[y * width + x] - sum / (rows * (right - left));
    }
  }
  return deviation;
}

// The noise's standard deviation, from the differences between neighbours. Their median isn't moved by edges, or
// by text. For Gaussian noise, the median absolute difference of neighbours is 0.95 of its standard deviation.
export function noiseLevel(gray, width, height) {
  const differences = new Uint32Array(256);
  let total = 0;
  for (let y = 0; y < height; y += 2) {
    for (let x = 1; x < width; x += 1) {
      const at = y * width + x;
      differences[Math.abs(gray[at] - gray[at - 1])] += 1;
      total += 1;
    }
  }
  let seen = 0;
  let middle = 0;
  while (middle < 255 && seen + differences[middle] < total / 2) {
    seen += differences[middle];
    middle += 1;
  }
  return middle / 0.95;
}

export function contrastLevels(noise) {
  const base = Math.max(BASE_CONTRAST, NOISE_MULTIPLE * noise);
  return LEVEL_FACTORS.map((f) => base * f).filter(
    (c) => c <= MAX_LEVEL_CONTRAST,
  );
}

function findRoot(parent, label) {
  let root = label;
  while (parent[root] !== root) root = parent[root];
  while (parent[label] !== root) {
    const next = parent[label];
    parent[label] = root;
    label = next;
  }
  return root;
}

// Growable scratch for one mask's runs of foreground, kept between calls to spare the allocations.
export function newRunStore() {
  const capacity = 1 << 16;
  return {
    capacity,
    start: new Int32Array(capacity),
    end: new Int32Array(capacity),
    row: new Int32Array(capacity),
    parent: new Int32Array(capacity),
    next: new Int32Array(capacity),
  };
}

function growRuns(store) {
  const grown = (a) => {
    const b = new Int32Array(store.capacity * 2);
    b.set(a);
    return b;
  };
  store.start = grown(store.start);
  store.end = grown(store.end);
  store.row = grown(store.row);
  store.parent = grown(store.parent);
  store.next = grown(store.next);
  store.capacity *= 2;
}

// Connected shapes of the pixels standing `contrast` above their window: 8-connected, from runs along each row,
// so an extra level costs little where the mask is sparse. Shapes carry their bounds, area, peak, and a linked
// list of their runs. Null when the mask is too dense to be anything but texture.
export function shapesAtLevel(frame, deviation, contrast, store) {
  const { gray, width, height } = frame;
  const limit = width * height * MAX_FOREGROUND_SHARE;
  let runs = 0;
  let setPixels = 0;
  let previousStart = 0;
  let previousEnd = 0;
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    const rowStart = runs;
    let scan = previousStart;
    let x = 0;
    while (x < width) {
      if (deviation[rowOffset + x] <= contrast) {
        x += 1;
        continue;
      }
      const from = x;
      x += 1;
      while (x < width && deviation[rowOffset + x] > contrast) x += 1;
      if (runs === store.capacity) growRuns(store);
      const run = runs;
      runs += 1;
      store.start[run] = from;
      store.end[run] = x - 1;
      store.row[run] = y;
      store.parent[run] = run;
      setPixels += x - from;
      // Overlapping runs of the row above, 8-connected.
      while (scan < previousEnd && store.end[scan] < from - 1) scan += 1;
      for (
        let other = scan;
        other < previousEnd && store.start[other] <= x;
        other += 1
      ) {
        const a = findRoot(store.parent, other);
        const b = findRoot(store.parent, run);
        if (a !== b) store.parent[Math.max(a, b)] = Math.min(a, b);
      }
    }
    previousStart = rowStart;
    previousEnd = runs;
    if (setPixels > limit) return null;
  }
  return collectShapes(gray, width, store, runs);
}

function collectShapes(gray, width, store, runs) {
  const { start, end, row, parent, next } = store;
  const shapes = [];
  const shapeOfRoot = new Int32Array(runs).fill(-1);
  for (let run = runs - 1; run >= 0; run -= 1) {
    const root = findRoot(parent, run);
    let index = shapeOfRoot[root];
    if (index < 0) {
      index = shapes.length;
      shapeOfRoot[root] = index;
      shapes.push({
        x0: start[run],
        x1: end[run],
        y0: row[run],
        y1: row[run],
        area: 0,
        peak: 0,
        firstRun: -1,
      });
    }
    const shape = shapes[index];
    next[run] = shape.firstRun;
    shape.firstRun = run;
    if (start[run] < shape.x0) shape.x0 = start[run];
    if (end[run] > shape.x1) shape.x1 = end[run];
    if (row[run] < shape.y0) shape.y0 = row[run];
    if (row[run] > shape.y1) shape.y1 = row[run];
    shape.area += end[run] - start[run] + 1;
    const offset = row[run] * width;
    for (let x = start[run]; x <= end[run]; x += 1) {
      if (gray[offset + x] > shape.peak) shape.peak = gray[offset + x];
    }
  }
  return shapes;
}

// Ink per column of a wide shape.
function columnInk(shape, store) {
  const ink = new Int32Array(shape.x1 - shape.x0 + 1);
  for (let run = shape.firstRun; run >= 0; run = store.next[run]) {
    for (let x = store.start[run]; x <= store.end[run]; x += 1)
      ink[x - shape.x0] += 1;
  }
  return ink;
}

// Where to cut letters that touch: the column with the least ink, within a character's width of the last cut.
function cutsFor(ink, height) {
  const cuts = [];
  const minWidth = Math.max(2, Math.round(0.35 * height));
  const maxWidth = Math.max(minWidth + 1, Math.round(1.2 * height));
  const ideal = Math.round(0.65 * height);
  let from = 0;
  while (ink.length - from > maxWidth) {
    let best = from + minWidth;
    let bestCost = Infinity;
    const last = Math.min(from + maxWidth, ink.length - minWidth);
    for (let x = from + minWidth; x <= last; x += 1) {
      const cost =
        ink[x] +
        0.02 *
          height *
          Math.abs(x - from - ideal) *
          (1 / Math.max(1, height / 8));
      if (cost < bestCost) {
        bestCost = cost;
        best = x;
      }
    }
    cuts.push(best);
    from = best + 1;
  }
  return cuts;
}

// The parts of a wide shape between `cuts`, as shapes of their own with tight bounds. They share the parent's runs.
function piecesOf(shape, cuts, store, gray, width) {
  const edges = [shape.x0 - 1, ...cuts.map((c) => c + shape.x0), shape.x1];
  const pieces = [];
  for (let i = 1; i < edges.length; i += 1) {
    const piece = {
      x0: edges[i - 1] + 1,
      x1: edges[i],
      y0: Infinity,
      y1: -1,
      area: 0,
      peak: 0,
      firstRun: shape.firstRun,
      clipped: true,
      parent: shape,
    };
    for (let run = shape.firstRun; run >= 0; run = store.next[run]) {
      const from = Math.max(store.start[run], piece.x0);
      const to = Math.min(store.end[run], piece.x1);
      if (from > to) continue;
      const y = store.row[run];
      if (y < piece.y0) piece.y0 = y;
      if (y > piece.y1) piece.y1 = y;
      piece.area += to - from + 1;
      for (let x = from; x <= to; x += 1) {
        if (gray[y * width + x] > piece.peak) piece.peak = gray[y * width + x];
      }
    }
    if (piece.area > 0) pieces.push(piece);
  }
  return pieces;
}

// Shapes sized like a character, and the parts of shapes wide enough to be several that have run together.
export function characterCandidates(shapes, frame, store) {
  const { gray, width, height } = frame;
  const maxHeight = Math.max(
    MIN_MAX_CHAR_HEIGHT,
    Math.round(height * MAX_CHAR_HEIGHT_SHARE),
  );
  const candidates = [];
  for (const shape of shapes) {
    const w = shape.x1 - shape.x0 + 1;
    const h = shape.y1 - shape.y0 + 1;
    if (Math.max(w, h) < MIN_CHAR_HEIGHT) continue;
    const fill = shape.area / (w * h);
    if (h >= MIN_CHAR_HEIGHT && h <= maxHeight) {
      if (w <= WHOLE_SHAPE_WIDTH * h + 1) {
        if (fill >= 0.12) candidates.push(shape);
      } else if (w <= 14 * h && fill >= 0.2 && fill <= 0.9) {
        const ink = columnInk(shape, store);
        for (const piece of piecesOf(
          shape,
          cutsFor(ink, h),
          store,
          gray,
          width,
        )) {
          const pw = piece.x1 - piece.x0 + 1;
          const ph = piece.y1 - piece.y0 + 1;
          if (ph >= MIN_CHAR_HEIGHT && pw >= 2) candidates.push(piece);
        }
      }
    } else if (
      w >= MIN_CHAR_HEIGHT &&
      w <= maxHeight &&
      h <= 1.5 * w + 3 &&
      h >= 2
    ) {
      // A character lying on its side.
      shape.sideways = true;
      candidates.push(shape);
    }
  }
  return candidates;
}

// The level of what's around a shape: the lower quartile of the ring just outside its bounds, so neighbouring
// letters on the ring don't pull it up.
export function surroundLevel(shape, frame) {
  const { gray, width, height } = frame;
  const x0 = Math.max(shape.x0 - 1, 0);
  const x1 = Math.min(shape.x1 + 1, width - 1);
  const y0 = Math.max(shape.y0 - 1, 0);
  const y1 = Math.min(shape.y1 + 1, height - 1);
  const ring = [];
  for (let x = x0; x <= x1; x += 1)
    ring.push(gray[y0 * width + x], gray[y1 * width + x]);
  for (let y = y0 + 1; y < y1; y += 1)
    ring.push(gray[y * width + x0], gray[y * width + x1]);
  ring.sort((a, b) => a - b);
  return ring[ring.length >> 2];
}

// Everything the detector works from, for both polarities. Null for a picture with no
// contrast, or too thin to shrink.
export function prepareFrames(image) {
  const { pixels, width, height, samplesPerPixel = 1 } = image;
  const range = displayRange(pixels, width * height, samplesPerPixel);
  return range ? prepareFramesInRange(image, range) : null;
}

/** As prepareFrames, scaled to 8 bits over `range` instead of the pixels' own. */
export function prepareFramesInRange(
  { pixels, width, height, samplesPerPixel = 1 },
  range,
) {
  const factor = poolFactor(width, height);
  if (width < factor || height < factor) return null;
  const values = brightestChannel(pixels, width, height, samplesPerPixel);
  const { bright, dark, hasNaN } = pooledFrames(
    values,
    width,
    height,
    factor,
    range,
  );
  return { range, factor, bright, dark, hasNaN };
}

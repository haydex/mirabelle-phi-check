/**
 * Finds burned-in text in an image's pixels, without reading it.
 *
 * Text has a look anatomy doesn't: strokes of one brightness, standing out
 * sharply, in marks of a similar height that sit on a shared line. So:
 *
 *   1. Scale the image to 8 bits, and down to at most MAX_SIDE pixels.
 *   2. Keep pixels clearly brighter than their surroundings.
 *   3. Find the connected shapes, and keep those sized like a character.
 *   4. Link neighbouring characters into lines, and score each line on how
 *      text-like it is.
 *   5. Merge lines stacked on one another into blocks.
 *
 * It runs once for bright text and once for dark text on a light background
 * (a film's label, say). It has no imports, so it runs in a worker, and it knows
 * nothing about what the text says: a date and a ruler's numbers look alike.
 */

const MAX_SIDE = 1024;

// Shapes this short can't be told from noise.
const MIN_CHAR_HEIGHT = 5;
// Taller than this share of the image, and a shape is anatomy, not a label.
const MAX_CHAR_HEIGHT_SHARE = 0.1;
const MIN_MAX_CHAR_HEIGHT = 24;

// Half the side of the window a pixel is compared with.
const WINDOW_RADIUS = 16;
const MIN_CONTRASTS = [28, 60];
// Standing out means this many times the slice's own noise. A slice of air, once
// stretched to full contrast, is nothing but noise, and that noise would otherwise
// pass for sharp little marks everywhere.
const NOISE_MULTIPLES = [4.5, 6];
// A picture with more of its pixels standing out than this is texture.
const MAX_FOREGROUND_SHARE = 0.3;
// More character-sized shapes than this is noise rather than a page of text.
const MAX_CHARS = 4000;

// The least of a line, in character widths.
const MIN_LINE_UNITS = 3;
// Neighbours further apart than this many character heights aren't linked.
const LINK_GAP_HEIGHTS = 1.5;
const MAX_HEIGHT_RATIO = 2.2;
const MIN_ACROSS_OVERLAP = 0.5;

// Scores are 0 to 1. Below MIN_SCORE a line isn't reported.
const MIN_SCORE = 0.6;
const WEIGHTS = {
  count: 0.22,
  alignment: 0.14,
  size: 0.06,
  peak: 0.18,
  flatness: 0.12,
  edge: 0.08,
  strokes: 0.12,
  top: 0.08,
};
// Annotations are usually drawn at the top of the image's range, above anything
// in the anatomy.
const TOP_LEVEL = 250;
const PEAK_TOLERANCE = 14;
const MIN_PLATEAU_SHARE = 0.2;
const PLATEAU_BONUS = 0.1;
const MIN_LEVELS_FOR_PLATEAU = 100;
// Blobs are nearly solid; a letter's strokes leave a lot of its box empty.
const OPEN_FILL = 0.55;
const SOLID_BLOB_FILL = 0.8;
// A short line needs to be near an edge, where labels go, or be very text-like:
// three specks in a row turn up by chance anywhere there's fine detail.
const SHORT_LINE_UNITS = 4;
const SHORT_LINE_MIN_EDGE = 0.4;
const SHORT_LINE_MIN_SCORE = 0.8;
// Fine detail (lung vessels, speckle) leaves many character-sized shapes that
// belong to no line. The more of them, the more a line has to prove.
const STRAYS_IGNORED = 8;
const STRAYS_AT_MAX_PENALTY = 48;
const MAX_STRAY_PENALTY = 0.1;
// Text running up the image is rare, and spines and rows of hardware look like it.
const VERTICAL_TEXT_FACTOR = 0.88;

// Ruler ticks and hardware are one shape repeated; letters vary in width.
const MIN_WIDTH_VARIATION = 0.15;
const SOLID_FILL = 0.92;

function poolFactor(width, height) {
  return Math.ceil(Math.max(width, height) / MAX_SIDE);
}

// The range to scale to 8 bits with. The top is a high percentile rather than
// the maximum, so one hot voxel doesn't squash everything else down.
function displayRange(pixels, count, samplesPerPixel) {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < pixels.length; i += samplesPerPixel) {
    for (let s = 0; s < samplesPerPixel; s += 1) {
      const value = pixels[i + s];
      if (value < low) low = value;
      if (value > high) high = value;
    }
  }
  if (!(high > low)) return null;
  const bins = new Uint32Array(1024);
  const binScale = (bins.length - 1) / (high - low);
  for (let i = 0; i < pixels.length; i += samplesPerPixel) {
    bins[Math.floor((pixels[i] - low) * binScale)] += 1;
  }
  let remaining = Math.ceil(count * 0.0002);
  let top = bins.length - 1;
  while (top > 0 && remaining > bins[top]) {
    remaining -= bins[top];
    top -= 1;
  }
  const topValue = low + (top + 1) / binScale;
  return { low, high: Math.min(Math.max(topValue, low + 1e-6), high) };
}

function pixelValue(pixels, offset, samplesPerPixel) {
  if (samplesPerPixel === 1) return pixels[offset];
  // The brightest channel, so coloured text stands out as well as white.
  let value = pixels[offset];
  for (let s = 1; s < Math.min(samplesPerPixel, 3); s += 1) {
    if (pixels[offset + s] > value) value = pixels[offset + s];
  }
  return value;
}

// Scales to 8 bits and shrinks by `factor`, keeping each block's brightest pixel
// (or darkest, for dark text), so thin strokes survive.
function toGray8(source, factor, keepBrightest) {
  const { pixels, width, height, samplesPerPixel, range } = source;
  const outWidth = Math.floor(width / factor);
  const outHeight = Math.floor(height / factor);
  const gray = new Uint8Array(outWidth * outHeight);
  const raw = new Float32Array(outWidth * outHeight);
  const scale = 255 / (range.high - range.low);
  for (let y = 0; y < outHeight; y += 1) {
    for (let x = 0; x < outWidth; x += 1) {
      let kept = keepBrightest ? -Infinity : Infinity;
      for (let dy = 0; dy < factor; dy += 1) {
        const rowStart =
          ((y * factor + dy) * width + x * factor) * samplesPerPixel;
        for (let dx = 0; dx < factor; dx += 1) {
          const value = pixelValue(
            pixels,
            rowStart + dx * samplesPerPixel,
            samplesPerPixel,
          );
          if (keepBrightest ? value > kept : value < kept) kept = value;
        }
      }
      const level = (kept - range.low) * scale;
      gray[y * outWidth + x] = level < 0 ? 0 : level > 255 ? 255 : level;
      raw[y * outWidth + x] = kept;
    }
  }
  return { gray, raw, width: outWidth, height: outHeight };
}

function invert(gray) {
  const inverted = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i += 1) inverted[i] = 255 - gray[i];
  return inverted;
}

// Sums over any rectangle in constant time. A row and column of zeros in front
// keep the lookups simple.
function integralImage(gray, width, height) {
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
  return integral;
}

// 1 for each pixel at least `contrast` brighter than the mean around it. The
// count comes back too, to spot pictures that are all texture.
function standOutMask(gray, width, height, integral, contrast) {
  const stride = width + 1;
  const mask = new Uint8Array(width * height);
  let count = 0;
  for (let y = 0; y < height; y += 1) {
    const top = Math.max(y - WINDOW_RADIUS, 0);
    const bottom = Math.min(y + WINDOW_RADIUS + 1, height);
    for (let x = 0; x < width; x += 1) {
      const value = gray[y * width + x];
      if (value < contrast) continue;
      const left = Math.max(x - WINDOW_RADIUS, 0);
      const right = Math.min(x + WINDOW_RADIUS + 1, width);
      const sum =
        integral[bottom * stride + right] -
        integral[top * stride + right] -
        integral[bottom * stride + left] +
        integral[top * stride + left];
      const mean = sum / ((bottom - top) * (right - left));
      if (value - mean > contrast) {
        mask[y * width + x] = 1;
        count += 1;
      }
    }
  }
  return { mask, count };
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

function union(parent, a, b) {
  const rootA = findRoot(parent, a);
  const rootB = findRoot(parent, b);
  if (rootA === rootB) return rootA;
  const [low, high] = rootA < rootB ? [rootA, rootB] : [rootB, rootA];
  parent[high] = low;
  return low;
}

// Two-pass 8-connected labelling. Shapes come back with their bounds, area and
// brightest level.
function connectedShapes(mask, gray, width, height) {
  const labels = new Int32Array(width * height);
  const parent = new Int32Array(Math.ceil((width * height) / 2) + 2);
  let nextLabel = 1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      if (!mask[at]) continue;
      let label = 0;
      const join = (neighbour) => {
        if (!neighbour) return;
        label = label ? union(parent, label, neighbour) : neighbour;
      };
      if (x > 0) join(labels[at - 1]);
      if (y > 0) {
        join(labels[at - width]);
        if (x > 0) join(labels[at - width - 1]);
        if (x < width - 1) join(labels[at - width + 1]);
      }
      if (!label) {
        label = nextLabel;
        parent[label] = label;
        nextLabel += 1;
      }
      labels[at] = label;
    }
  }

  const shapeByRoot = new Map();
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      if (!labels[at]) continue;
      const root = findRoot(parent, labels[at]);
      labels[at] = root;
      let shape = shapeByRoot.get(root);
      if (!shape) {
        shape = { x0: x, y0: y, x1: x, y1: y, area: 0, peak: 0 };
        shapeByRoot.set(root, shape);
      }
      if (x < shape.x0) shape.x0 = x;
      if (x > shape.x1) shape.x1 = x;
      if (y < shape.y0) shape.y0 = y;
      if (y > shape.y1) shape.y1 = y;
      shape.area += 1;
      if (gray[at] > shape.peak) shape.peak = gray[at];
    }
  }
  return [...shapeByRoot.values()];
}

// Runs of foreground on the shape's middle row: letters that touch at this
// resolution still leave gaps there.
function strokeRuns(shape, mask, width) {
  const row = Math.floor((shape.y0 + shape.y1) / 2);
  let runs = 0;
  let inRun = false;
  for (let x = shape.x0; x <= shape.x1; x += 1) {
    const isSet = mask[row * width + x] === 1;
    if (isSet && !inRun) runs += 1;
    inRun = isSet;
  }
  return runs;
}

// Runs of foreground on the shape's middle column, the same way.
function columnStrokeRuns(shape, mask, width) {
  const column = Math.floor((shape.x0 + shape.x1) / 2);
  let runs = 0;
  let inRun = false;
  for (let y = shape.y0; y <= shape.y1; y += 1) {
    const isSet = mask[y * width + column] === 1;
    if (isSet && !inRun) runs += 1;
    inRun = isSet;
  }
  return runs;
}

// Strokes crossed through the middle of the average shape, both ways. A dash or
// a blob crosses 2 at most. A letter usually crosses more, which tells lettering
// from the ridges and specks that happen to line up in a rendered view.
function strokeComplexity(shapes, mask, width) {
  const total = shapes.reduce(
    (sum, shape) =>
      sum +
      strokeRuns(shape, mask, width) +
      columnStrokeRuns(shape, mask, width),
    0,
  );
  return total / shapes.length;
}

// `units` is how many characters a shape counts as: one, or several for letters
// that have run together.
function charUnits(shape, mask, frameWidth, maxHeight) {
  const width = shape.x1 - shape.x0 + 1;
  const height = shape.y1 - shape.y0 + 1;
  const longSide = Math.max(width, height);
  const shortSide = Math.min(width, height);
  if (longSide < MIN_CHAR_HEIGHT || longSide > maxHeight * 14) return 0;
  const fill = shape.area / (width * height);
  if (height >= MIN_CHAR_HEIGHT && height <= maxHeight) {
    if (width <= 1.5 * height + 3) return fill >= 0.12 ? 1 : 0;
    if (width <= 14 * height && fill >= 0.2 && fill <= 0.85) {
      const runs = strokeRuns(shape, mask, frameWidth);
      return runs >= 3 ? runs : 0;
    }
    return 0;
  }
  // Sideways text: a character lying on its side is wider than it is tall.
  if (width >= MIN_CHAR_HEIGHT && width <= maxHeight) {
    return height <= 1.5 * width + 3 && shortSide >= 2 ? 1 : 0;
  }
  return 0;
}

function characterShapes(shapes, mask, width, height) {
  const maxHeight = Math.max(
    MIN_MAX_CHAR_HEIGHT,
    Math.round(height * MAX_CHAR_HEIGHT_SHARE),
  );
  const chars = [];
  for (const shape of shapes) {
    const units = charUnits(shape, mask, width, maxHeight);
    if (units > 0) chars.push({ ...shape, units });
  }
  return chars;
}

// Extents of a shape along and across the reading direction.
const horizontal = {
  start: (s) => s.x0,
  end: (s) => s.x1,
  acrossStart: (s) => s.y0,
  acrossEnd: (s) => s.y1,
};
const vertical = {
  start: (s) => s.y0,
  end: (s) => s.y1,
  acrossStart: (s) => s.x0,
  acrossEnd: (s) => s.x1,
};

function linked(a, b, axis) {
  const acrossA = axis.acrossEnd(a) - axis.acrossStart(a) + 1;
  const acrossB = axis.acrossEnd(b) - axis.acrossStart(b) + 1;
  const bigger = Math.max(acrossA, acrossB);
  if (bigger / Math.min(acrossA, acrossB) > MAX_HEIGHT_RATIO) return false;
  const gap = axis.start(b) - axis.end(a) - 1;
  if (gap > LINK_GAP_HEIGHTS * bigger + 2) return false;
  const overlap =
    Math.min(axis.acrossEnd(a), axis.acrossEnd(b)) -
    Math.max(axis.acrossStart(a), axis.acrossStart(b)) +
    1;
  return overlap >= MIN_ACROSS_OVERLAP * Math.min(acrossA, acrossB);
}

// Groups characters into lines along `axis`.
function groupIntoLines(chars, axis) {
  const sorted = [...chars].sort((a, b) => axis.start(a) - axis.start(b));
  const parent = sorted.map((_, index) => index);
  const reach = Math.max(
    ...sorted.map((s) => axis.acrossEnd(s) - axis.acrossStart(s) + 1),
    0,
  );
  const maxGap = LINK_GAP_HEIGHTS * reach + 2;
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      if (axis.start(sorted[j]) - axis.end(sorted[i]) > maxGap) break;
      if (linked(sorted[i], sorted[j], axis)) union(parent, i, j);
    }
  }
  const lines = new Map();
  sorted.forEach((shape, index) => {
    const root = findRoot(parent, index);
    if (!lines.has(root)) lines.set(root, []);
    lines.get(root).push(shape);
  });
  return [...lines.values()];
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function spread(values) {
  const center = mean(values);
  return Math.sqrt(
    values.reduce((sum, value) => sum + (value - center) ** 2, 0) /
      values.length,
  );
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function boundsOf(shapes) {
  return {
    x0: Math.min(...shapes.map((s) => s.x0)),
    y0: Math.min(...shapes.map((s) => s.y0)),
    x1: Math.max(...shapes.map((s) => s.x1)),
    y1: Math.max(...shapes.map((s) => s.y1)),
  };
}

// The share of the line's background that sits near one level. Text is usually
// set on something plain, even when it's over anatomy.
function backgroundFlatness(frame, mask, bounds, pad) {
  const { gray, width, height } = frame;
  const histogram = new Uint32Array(256);
  let total = 0;
  const x0 = Math.max(bounds.x0 - pad, 0);
  const x1 = Math.min(bounds.x1 + pad, width - 1);
  const y0 = Math.max(bounds.y0 - pad, 0);
  const y1 = Math.min(bounds.y1 + pad, height - 1);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const at = y * width + x;
      if (mask[at]) continue;
      histogram[gray[at]] += 1;
      total += 1;
    }
  }
  if (total === 0) return 0;
  let seen = 0;
  let middle = 0;
  while (middle < 255 && seen + histogram[middle] < total / 2) {
    seen += histogram[middle];
    middle += 1;
  }
  let near = 0;
  const from = Math.max(middle - 10, 0);
  const to = Math.min(middle + 10, 255);
  for (let level = from; level <= to; level += 1) near += histogram[level];
  return near / total;
}

function edgeCloseness(bounds, width, height) {
  const distance = Math.min(
    bounds.x0,
    bounds.y0,
    width - 1 - bounds.x1,
    height - 1 - bounds.y1,
  );
  return 1 - Math.min(distance / (0.25 * Math.min(width, height)), 1);
}

const clamp01 = (value) => Math.min(Math.max(value, 0), 1);

// Drawn text is one exact pixel value, in every character. Noise and anatomy
// never are, so a line where many pixels agree exactly is very likely drawn.
// Lossy compression blurs the values, so its absence proves nothing.
function hasDrawnPlateau(frame, mask, bounds) {
  const { raw, width, plateauMeaningful } = frame;
  if (!plateauMeaningful) return false;
  const counts = new Map();
  let total = 0;
  for (let y = bounds.y0; y <= bounds.y1; y += 1) {
    for (let x = bounds.x0; x <= bounds.x1; x += 1) {
      const at = y * width + x;
      if (!mask[at]) continue;
      counts.set(raw[at], (counts.get(raw[at]) ?? 0) + 1);
      total += 1;
    }
  }
  return total > 0 && Math.max(...counts.values()) / total >= MIN_PLATEAU_SHARE;
}

// With only a few levels in use, as in a slice of air holding nothing but noise,
// pixels agree exactly by chance. Fractional values don't.
function hasRoomForPlateau({ low, high }) {
  const isWhole = Number.isInteger(low) && Number.isInteger(high);
  return !isWhole || high - low >= MIN_LEVELS_FOR_PLATEAU;
}

// Characters share one brightness. Going by the share near the median, a shape
// that doesn't belong can't sink an otherwise clean line.
function peakAgreement(shapes) {
  const center = median(shapes.map((s) => s.peak));
  const near = shapes.filter(
    (s) => Math.abs(s.peak - center) <= PEAK_TOLERANCE,
  ).length;
  return clamp01((near / shapes.length - 0.5) / 0.4);
}

function looksRepeated(shapes) {
  const widths = shapes.map((s) => s.x1 - s.x0 + 1);
  const heights = shapes.map((s) => s.y1 - s.y0 + 1);
  const solid = shapes.filter((s, index) => {
    return s.area / (widths[index] * heights[index]) > SOLID_FILL;
  }).length;
  const widthVariation = spread(widths) / Math.max(mean(widths), 1);
  const heightVariation = spread(heights) / Math.max(mean(heights), 1);
  return (
    widthVariation < MIN_WIDTH_VARIATION &&
    heightVariation < MIN_WIDTH_VARIATION &&
    solid / shapes.length > 0.5
  );
}

// How text-like a line of shapes is, 0 to 1, or null if it can't be text.
function scoreLine(shapes, axis, frame, mask) {
  const units = shapes.reduce((sum, shape) => sum + shape.units, 0);
  if (units < MIN_LINE_UNITS || looksRepeated(shapes)) return null;
  const bounds = boundsOf(shapes);
  const across = shapes.map((s) => axis.acrossEnd(s) - axis.acrossStart(s) + 1);
  const lineLength = axis.end(bounds) - axis.start(bounds) + 1;
  const thickness = axis.acrossEnd(bounds) - axis.acrossStart(bounds) + 1;
  if (lineLength < 2 * thickness) return null;

  const typical = median(across);
  const fills = shapes.map(
    (s) => s.area / ((s.x1 - s.x0 + 1) * (s.y1 - s.y0 + 1)),
  );
  const parts = {
    count: clamp01((units - 2) / 6),
    alignment:
      1 -
      clamp01(spread(shapes.map((s) => axis.acrossEnd(s))) / (0.3 * typical)),
    size: 1 - clamp01(spread(across) / (0.45 * typical)),
    peak: peakAgreement(shapes),
    flatness: backgroundFlatness(frame, mask, bounds, Math.ceil(typical / 2)),
    edge: edgeCloseness(bounds, frame.width, frame.height),
    strokes:
      1 - clamp01((median(fills) - OPEN_FILL) / (SOLID_BLOB_FILL - OPEN_FILL)),
    top: median(shapes.map((s) => s.peak)) >= TOP_LEVEL ? 1 : 0,
  };
  const plateau = hasDrawnPlateau(frame, mask, bounds);
  const score =
    Object.entries(WEIGHTS).reduce(
      (sum, [name, weight]) => sum + weight * parts[name],
      0,
    ) + (plateau ? PLATEAU_BONUS : 0);
  const isShort = units <= SHORT_LINE_UNITS;
  if (
    isShort &&
    parts.edge < SHORT_LINE_MIN_EDGE &&
    score < SHORT_LINE_MIN_SCORE
  ) {
    return null;
  }
  return {
    score: Math.min(score, 1),
    bounds,
    units,
    typical,
    plateau,
    complexity: strokeComplexity(shapes, mask, frame.width),
    shapeCount: shapes.length,
  };
}

function strayPenalty(strayCount) {
  const share =
    (strayCount - STRAYS_IGNORED) / (STRAYS_AT_MAX_PENALTY - STRAYS_IGNORED);
  return MAX_STRAY_PENALTY * clamp01(share);
}

function scoredLines(frame, chars, mask) {
  const lines = [];
  const groups = groupIntoLines(chars, horizontal);
  let strayCount = 0;
  for (const shapes of groups) {
    const line = scoreLine(shapes, horizontal, frame, mask);
    if (line) lines.push(line);
    else strayCount += shapes.length;
  }
  for (const shapes of groupIntoLines(chars, vertical)) {
    const line = scoreLine(shapes, vertical, frame, mask);
    if (line) lines.push({ ...line, score: line.score * VERTICAL_TEXT_FACTOR });
  }
  const penalty = strayPenalty(strayCount);
  return lines.filter(
    (line) => line.score >= MIN_SCORE + (line.plateau ? 0 : penalty),
  );
}

function boxesTouch(a, b, margin) {
  return (
    a.x0 - margin <= b.x1 &&
    b.x0 - margin <= a.x1 &&
    a.y0 - margin <= b.y1 &&
    b.y0 - margin <= a.y1
  );
}

// Merges lines that sit together into one block: a block of text is one thing
// for the curator to look at, however many lines it has.
function mergeIntoBlocks(lines) {
  const blocks = [];
  const byScore = [...lines].sort((a, b) => b.score - a.score);
  for (const line of byScore) {
    const margin = Math.ceil(1.4 * line.typical);
    const block = blocks.find((other) =>
      boxesTouch(other.bounds, line.bounds, margin),
    );
    if (block) {
      block.bounds = boundsOf([block.bounds, line.bounds]);
      block.complexity =
        (block.complexity * block.units + line.complexity * line.units) /
        (block.units + line.units);
      block.units += line.units;
      block.shapeCount += line.shapeCount;
      block.lines += 1;
      block.score = Math.min(block.score + 0.02, 1);
    } else {
      blocks.push({
        bounds: { ...line.bounds },
        score: line.score,
        units: line.units,
        typical: line.typical,
        complexity: line.complexity,
        shapeCount: line.shapeCount,
        lines: 1,
      });
    }
  }
  return blocks;
}

// The noise's standard deviation, from the differences between neighbours. Their
// median isn't moved by edges, or by text.
function noiseLevel(gray, width, height) {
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
  // For Gaussian noise, the median absolute difference of neighbours is 0.95 of
  // its standard deviation.
  return middle / 0.95;
}

function detectInFrame(frame) {
  const { gray, width, height } = frame;
  const integral = integralImage(gray, width, height);
  const noise = noiseLevel(gray, width, height);
  for (const [index, minContrast] of MIN_CONTRASTS.entries()) {
    const contrast = Math.max(minContrast, NOISE_MULTIPLES[index] * noise);
    const { mask, count } = standOutMask(
      gray,
      width,
      height,
      integral,
      contrast,
    );
    if (count === 0) return [];
    if (count > width * height * MAX_FOREGROUND_SHARE) continue;
    const shapes = connectedShapes(mask, gray, width, height);
    const chars = characterShapes(shapes, mask, width, height);
    if (chars.length > MAX_CHARS) continue;
    return mergeIntoBlocks(scoredLines(frame, chars, mask));
  }
  return [];
}

function toImageBox(block, factor, width, height) {
  const pad = Math.ceil(block.typical * 0.3);
  const x0 = Math.max((block.bounds.x0 - pad) * factor, 0);
  const y0 = Math.max((block.bounds.y0 - pad) * factor, 0);
  const x1 = Math.min((block.bounds.x1 + pad + 1) * factor, width) - 1;
  const y1 = Math.min((block.bounds.y1 + pad + 1) * factor, height) - 1;
  return {
    x: x0,
    y: y0,
    width: x1 - x0 + 1,
    height: y1 - y0 + 1,
    score: Number(block.score.toFixed(3)),
    characters: block.units,
    lines: block.lines,
    complexity: Number(block.complexity.toFixed(2)),
    shapeCount: block.shapeCount,
  };
}

function overlapShare(a, b) {
  const overlapWidth =
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const overlapHeight =
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (overlapWidth <= 0 || overlapHeight <= 0) return 0;
  const smaller = Math.min(a.width * a.height, b.width * b.height);
  return (overlapWidth * overlapHeight) / smaller;
}

// The bright and dark passes can find the same text. The higher score stays.
function dropOverlaps(boxes) {
  const kept = [];
  for (const box of [...boxes].sort((a, b) => b.score - a.score)) {
    if (!kept.some((other) => overlapShare(box, other) > 0.5)) kept.push(box);
  }
  return kept;
}

/**
 * Regions of the image that look like burned-in text.
 *
 * @param {object} image
 * @param {ArrayLike<number>} image.pixels
 * @param {number} image.width
 * @param {number} image.height
 * @param {number} [image.samplesPerPixel]
 * @returns {{x: number, y: number, width: number, height: number, score: number,
 *   characters: number, lines: number, complexity: number, shapeCount: number}[]}
 *   in image pixels, best first
 */
export function detectBurnedInText({
  pixels,
  width,
  height,
  samplesPerPixel = 1,
}) {
  const range = displayRange(pixels, width * height, samplesPerPixel);
  if (!range) return [];
  const source = { pixels, width, height, samplesPerPixel, range };
  const factor = poolFactor(width, height);

  const brightFrame = toGray8(source, factor, true);
  const darkFrame = toGray8(source, factor, false);
  darkFrame.gray = invert(darkFrame.gray);
  brightFrame.plateauMeaningful = hasRoomForPlateau(range);
  darkFrame.plateauMeaningful = brightFrame.plateauMeaningful;

  const blocks = [...detectInFrame(brightFrame), ...detectInFrame(darkFrame)];
  return dropOverlaps(
    blocks.map((block) => toImageBox(block, factor, width, height)),
  );
}

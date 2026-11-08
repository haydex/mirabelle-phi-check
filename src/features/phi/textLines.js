/**
 * The second stage of the burned-in text detector: asks of each shape whether it
 * looks like a letter or a digit, links those that do into lines, and measures each
 * line. See burnedInText.js.
 */

import {
  GRID,
  GRID_COLS,
  GRID_ROWS,
  characterCandidates,
  contrastLevels,
  deviationImage,
  newRunStore,
  noiseLevel,
  shapesAtLevel,
  surroundLevel,
} from "./textShapes";

// Below this a shape isn't taken as a character at all.
const KEEP_LOGIT = 0;
const LOGIT_CAP = 8;
const LINK_GAP_HEIGHTS = 1.5;
const MAX_HEIGHT_RATIO = 2.2;
const MIN_ACROSS_OVERLAP = 0.5;
const BASELINE_TOLERANCE_HEIGHTS = 0.12;
const MAX_STRAY_FROM_LINE_HEIGHTS = 0.35;
const PEAK_TOLERANCE = 14;
const TOP_LEVEL = 250;
const MIN_PLATEAU_SHARE = 0.2;
const MAX_PLATEAU_ELSEWHERE = 4;
const MIN_LEVELS_FOR_PLATEAU = 100;
const MAX_EIGHT_BIT_RANGE = 255;
const GLYPH_GRID_COLUMNS = 6;
const GLYPH_GRID_ROWS = 8;
const MIN_SHAPES_FOR_VARIETY = 4;
const GLYPH_NEIGHBOURS_COMPARED = 3;
const MIN_GLYPH_VARIETY = 0.12;
const MIN_VERTICAL_SHAPES = 3;
const MAX_WHOLE_WIDTH = 2.6;

const spanCache = new Map();
function spansFor(length, cells) {
  const key = length * 64 + cells;
  let spans = spanCache.get(key);
  if (spans) return spans;
  spans = [];
  const scale = cells / length;
  for (let i = 0; i < length; i += 1) {
    const from = i * scale;
    const to = (i + 1) * scale;
    const parts = [];
    for (
      let c = Math.floor(from);
      c <= Math.min(Math.ceil(to) - 1, cells - 1);
      c += 1
    ) {
      const overlap = Math.min(to, c + 1) - Math.max(from, c);
      if (overlap > 1e-6) parts.push(c, overlap);
    }
    spans.push(parts);
  }
  spanCache.set(key, spans);
  return spans;
}

// A shape's brightness between its surround and its peak, on the classifier's grid. rotation 1 and 2 stand a shape
// up that lies on its side: text reading downwards and upwards.
function softCells(shape, frame, store, rotation, soft) {
  const { gray, width } = frame;
  const w = shape.x1 - shape.x0 + 1;
  const h = shape.y1 - shape.y0 + 1;
  soft.fill(0);
  const surround = surroundLevel(shape, frame);
  const span = Math.max(shape.peak - surround, 1);
  const rowSpans = spansFor(rotation === 0 ? h : w, GRID_ROWS);
  const columnSpans = spansFor(rotation === 0 ? w : h, GRID_COLS);
  for (let run = shape.firstRun; run >= 0; run = store.next[run]) {
    const y = store.row[run];
    if (y < shape.y0 || y > shape.y1) continue;
    const from = Math.max(store.start[run], shape.x0);
    const to = Math.min(store.end[run], shape.x1);
    for (let x = from; x <= to; x += 1) {
      const level = (gray[y * width + x] - surround) / span;
      if (level <= 0) continue;
      const clamped = level > 1 ? 1 : level;
      let rowParts, columnParts;
      if (rotation === 0) {
        rowParts = rowSpans[y - shape.y0];
        columnParts = columnSpans[x - shape.x0];
      } else if (rotation === 1) {
        rowParts = rowSpans[w - 1 - (x - shape.x0)];
        columnParts = columnSpans[y - shape.y0];
      } else {
        rowParts = rowSpans[x - shape.x0];
        columnParts = columnSpans[h - 1 - (y - shape.y0)];
      }
      for (let r = 0; r < rowParts.length; r += 2) {
        const rowOffset = rowParts[r] * GRID_COLS;
        for (let c = 0; c < columnParts.length; c += 2) {
          soft[rowOffset + columnParts[c]] +=
            rowParts[r + 1] * columnParts[c + 1] * clamped;
        }
      }
    }
  }
}

// The classifier's answer, as a logit: above 0 is more like a character than not.
function shapeLogit(shape, frame, store, model, rotation) {
  const { hidden, inputs, w1, b1, w2, b2, input } = model;
  softCells(shape, frame, store, rotation, input);
  const w = shape.x1 - shape.x0 + 1;
  const h = shape.y1 - shape.y0 + 1;
  const across = rotation === 0 ? h : w;
  const along = rotation === 0 ? w : h;
  input[GRID] = Math.max(-2, Math.min(2, Math.log2(along / across))) / 2;
  input[GRID + 1] = Math.max(-1.5, Math.min(2, Math.log2(across / 12))) / 2;
  input[GRID + 2] = shape.area / (w * h);
  input[GRID + 3] = shape.clipped ? 1 : 0;
  input[GRID + 4] = across < 8 ? 1 : 0;
  let out = b2[0];
  for (let j = 0; j < hidden; j += 1) {
    let a = b1[j];
    const offset = j * inputs;
    for (let i = 0; i < inputs; i += 1) a += w1[offset + i] * input[i];
    if (a > 0) out += w2[j] * a;
  }
  return out;
}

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
  const smaller = Math.min(acrossA, acrossB);
  if (bigger / smaller > MAX_HEIGHT_RATIO) return false;
  if (axis.start(b) - axis.end(a) - 1 > LINK_GAP_HEIGHTS * bigger + 2)
    return false;
  const overlap =
    Math.min(axis.acrossEnd(a), axis.acrossEnd(b)) -
    Math.max(axis.acrossStart(a), axis.acrossStart(b)) +
    1;
  return overlap >= MIN_ACROSS_OVERLAP * smaller;
}

function rootOf(parent, i) {
  let root = i;
  while (parent[root] !== root) root = parent[root];
  while (parent[i] !== root) {
    const next = parent[i];
    parent[i] = root;
    i = next;
  }
  return root;
}

// Groups shapes that link along `axis`. A shape's partner is at most MAX_HEIGHT_RATIO taller, which bounds how far
// along the sorted list it can be, keeping this close to linear.
function groupsAlong(shapes, axis) {
  const sorted = [...shapes].sort((a, b) => axis.start(a) - axis.start(b));
  const parent = sorted.map((_, i) => i);
  for (let i = 0; i < sorted.length; i += 1) {
    const a = sorted[i];
    const reach =
      LINK_GAP_HEIGHTS *
        MAX_HEIGHT_RATIO *
        (axis.acrossEnd(a) - axis.acrossStart(a) + 1) +
      2;
    for (let j = i + 1; j < sorted.length; j += 1) {
      if (axis.start(sorted[j]) - axis.end(a) > reach) break;
      if (linked(a, sorted[j], axis))
        parent[rootOf(parent, j)] = rootOf(parent, i);
    }
  }
  const groups = new Map();
  sorted.forEach((shape, i) => {
    const root = rootOf(parent, i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(shape);
  });
  return [...groups.values()];
}

const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
const spread = (values) => {
  const m = mean(values);
  return Math.sqrt(
    values.reduce((sum, v) => sum + (v - m) ** 2, 0) / values.length,
  );
};
export const clamp01 = (v) => Math.min(Math.max(v, 0), 1);

function withoutStrays(shapes, axis, typical) {
  const tolerance = Math.max(
    1,
    Math.round(MAX_STRAY_FROM_LINE_HEIGHTS * typical),
  );
  const top = median(shapes.map((s) => axis.acrossStart(s)));
  const bottom = median(shapes.map((s) => axis.acrossEnd(s)));
  return shapes.filter(
    (s) =>
      Math.abs(axis.acrossStart(s) - top) <= tolerance ||
      Math.abs(axis.acrossEnd(s) - bottom) <= tolerance,
  );
}

function baselineAgreement(shapes, axis, typical) {
  const tolerance = Math.max(
    1,
    Math.round(BASELINE_TOLERANCE_HEIGHTS * typical),
  );
  const share = (values) => {
    const center = median(values);
    return (
      values.filter((v) => Math.abs(v - center) <= tolerance).length /
      values.length
    );
  };
  return Math.max(
    share(shapes.map((s) => axis.acrossEnd(s))),
    share(shapes.map((s) => axis.acrossStart(s))),
  );
}

export function boundsOf(shapes) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const s of shapes) {
    if (s.x0 < x0) x0 = s.x0;
    if (s.y0 < y0) y0 = s.y0;
    if (s.x1 > x1) x1 = s.x1;
    if (s.y1 > y1) y1 = s.y1;
  }
  return { x0, y0, x1, y1 };
}

function backgroundHistogram(frame, contrast, bounds, pad) {
  const { gray, width, height, deviation } = frame;
  const histogram = new Uint32Array(256);
  let total = 0;
  const x0 = Math.max(bounds.x0 - pad, 0);
  const x1 = Math.min(bounds.x1 + pad, width - 1);
  const y0 = Math.max(bounds.y0 - pad, 0);
  const y1 = Math.min(bounds.y1 + pad, height - 1);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const at = y * width + x;
      if (deviation[at] > contrast) continue;
      histogram[gray[at]] += 1;
      total += 1;
    }
  }
  let seen = 0;
  let middle = 0;
  while (middle < 255 && seen + histogram[middle] < total / 2) {
    seen += histogram[middle];
    middle += 1;
  }
  return { histogram, total, middle };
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

// How many of a frame's pixels hold exactly `value`. Counted once per value: the
// lines of a page share a few values, and counting the whole frame for each line
// adds up.
function frameCountOf(frame, value) {
  frame.valueCounts ??= new Map();
  let count = frame.valueCounts.get(value);
  if (count === undefined) {
    count = 0;
    for (let i = 0; i < frame.raw.length; i += 1) {
      if (frame.raw[i] === value) count += 1;
    }
    frame.valueCounts.set(value, count);
  }
  return count;
}

function isCommonValue(frame, value, count, bounds) {
  const { raw, width, height } = frame;
  const right = Math.min(bounds.x1, width - 1);
  const bottom = Math.min(bounds.y1, height - 1);
  let inside = 0;
  for (let y = Math.max(bounds.y0, 0); y <= bottom; y += 1) {
    for (let x = Math.max(bounds.x0, 0); x <= right; x += 1) {
      if (raw[y * width + x] === value) inside += 1;
    }
  }
  return frameCountOf(frame, value) - inside > count * MAX_PLATEAU_ELSEWHERE;
}

// Drawn text is one exact pixel value, in every character. Lossy compression blurs the values, so its absence
// proves nothing.
export function hasDrawnPlateau(frame, contrast, bounds) {
  const { raw, width, deviation, plateauMeaningful } = frame;
  if (!plateauMeaningful) return false;
  const counts = new Map();
  let total = 0;
  for (let y = bounds.y0; y <= bounds.y1; y += 1) {
    for (let x = bounds.x0; x <= bounds.x1; x += 1) {
      const at = y * width + x;
      if (deviation[at] <= contrast) continue;
      counts.set(raw[at], (counts.get(raw[at]) ?? 0) + 1);
      total += 1;
    }
  }
  if (total === 0) return false;
  let value = 0;
  let count = 0;
  counts.forEach((seen, level) => {
    if (seen > count) {
      value = level;
      count = seen;
    }
  });
  return (
    count / total >= MIN_PLATEAU_SHARE &&
    !isCommonValue(frame, value, count, bounds)
  );
}

// How abruptly the strokes rise from the background, as a share of their contrast.
function edgeSharpness(frame, contrast, bounds, peak, background) {
  const { gray, width, height, deviation } = frame;
  const span = Math.max(peak - background, 1);
  const steps = [];
  for (let y = bounds.y0; y <= bounds.y1; y += 1) {
    for (let x = bounds.x0; x <= bounds.x1; x += 1) {
      const at = y * width + x;
      if (deviation[at] <= contrast || gray[at] < peak - 0.25 * span) continue;
      let step = 0;
      if (x > 0) step = Math.max(step, gray[at] - gray[at - 1]);
      if (x < width - 1) step = Math.max(step, gray[at] - gray[at + 1]);
      if (y > 0) step = Math.max(step, gray[at] - gray[at - width]);
      if (y < height - 1) step = Math.max(step, gray[at] - gray[at + width]);
      if (step > 0.1 * span) steps.push(step);
    }
  }
  if (steps.length === 0) return 0;
  steps.sort((a, b) => a - b);
  return steps[Math.floor(steps.length * 0.75)] / span;
}

// Staples, ticks and rows of screws are one outline over and over. Even a run of zeros in an ID sits among other
// glyphs. Outlines are compared on a small grid, as the share of its cells that differ.
function glyphOutline(shape, frame, contrast) {
  const width = shape.x1 - shape.x0 + 1;
  const height = shape.y1 - shape.y0 + 1;
  const outline = new Uint8Array(GLYPH_GRID_COLUMNS * GLYPH_GRID_ROWS);
  for (let row = 0; row < GLYPH_GRID_ROWS; row += 1) {
    const y = shape.y0 + Math.floor(((row + 0.5) * height) / GLYPH_GRID_ROWS);
    for (let column = 0; column < GLYPH_GRID_COLUMNS; column += 1) {
      const x =
        shape.x0 + Math.floor(((column + 0.5) * width) / GLYPH_GRID_COLUMNS);
      outline[row * GLYPH_GRID_COLUMNS + column] =
        frame.deviation[y * frame.width + x] > contrast ? 1 : 0;
    }
  }
  return outline;
}

function glyphVariety(shapes, frame, contrast) {
  if (shapes.length < MIN_SHAPES_FOR_VARIETY) return 1;
  const outlines = shapes.map((s) => glyphOutline(s, frame, contrast));
  const differences = [];
  outlines.forEach((outline, index) => {
    const last = Math.min(
      index + GLYPH_NEIGHBOURS_COMPARED,
      outlines.length - 1,
    );
    for (let other = index + 1; other <= last; other += 1) {
      let different = 0;
      for (let i = 0; i < outline.length; i += 1)
        if (outline[i] !== outlines[other][i]) different += 1;
      differences.push(different / outline.length);
    }
  });
  return median(differences);
}

function peakAgreement(shapes) {
  const center = median(shapes.map((s) => s.peak));
  return (
    shapes.filter((s) => Math.abs(s.peak - center) <= PEAK_TOLERANCE).length /
    shapes.length
  );
}

export const hasRoomForPlateau = ({ low, high }) =>
  !(Number.isInteger(low) && Number.isInteger(high)) ||
  high - low >= MIN_LEVELS_FOR_PLATEAU;
export const hasDeepRange = ({ low, high }) =>
  !(Number.isInteger(low) && Number.isInteger(high)) ||
  high - low > MAX_EIGHT_BIT_RANGE;

// A shape wide enough to be a few letters run together, judged whole. Too wide for that, and the score says nothing.
function wholeLogit(shape, frame, store, model) {
  const w = shape.x1 - shape.x0 + 1;
  const h = shape.y1 - shape.y0 + 1;
  return w <= MAX_WHOLE_WIDTH * h
    ? shapeLogit(shape, frame, store, model, 0)
    : 0;
}

// How many other shapes crowd the band around a line, per character. A chance line in speckle has plenty.
function crowding(line, all, axis, typical) {
  const bounds = boundsOf(line);
  const from = axis.acrossStart(bounds) - typical;
  const to = axis.acrossEnd(bounds) + typical;
  const lineSet = new Set(line);
  let others = 0;
  for (const s of all) {
    if (lineSet.has(s)) continue;
    if (axis.acrossEnd(s) < from || axis.acrossStart(s) > to) continue;
    if (
      axis.end(s) < axis.start(bounds) - typical ||
      axis.start(s) > axis.end(bounds) + typical
    )
      continue;
    others += 1;
  }
  return others / line.length;
}

// Everything measured about a line of character-like shapes.
function measureLine(
  rawLine,
  axis,
  frame,
  contrast,
  level,
  groupSize,
  all,
  density,
  store,
  model,
) {
  const typicalLinked = median(
    rawLine.map((s) => axis.acrossEnd(s) - axis.acrossStart(s) + 1),
  );
  const shapes =
    rawLine.length >= 3 ? withoutStrays(rawLine, axis, typicalLinked) : rawLine;
  if (shapes.length < 2) return null;
  const across = shapes.map((s) => axis.acrossEnd(s) - axis.acrossStart(s) + 1);
  const typical = median(across);
  const bounds = boundsOf(shapes);
  const logits = shapes.map((s) => s.logit).sort((a, b) => a - b);
  const clipped = logits.map((v) => Math.min(v, LOGIT_CAP));
  const n = shapes.length;
  const ordered = [...shapes].sort((a, b) => axis.start(a) - axis.start(b));
  const gaps = [];
  for (let i = 1; i < ordered.length; i += 1)
    gaps.push(axis.start(ordered[i]) - axis.end(ordered[i - 1]) - 1);
  const pad = Math.ceil(typical / 2);
  const background = backgroundHistogram(frame, contrast, bounds, pad);
  const peak = median(shapes.map((s) => s.peak));
  let atPeak = 0;
  for (let v = Math.max(peak - PEAK_TOLERANCE, 0); v < 256; v += 1)
    atPeak += background.histogram[v];
  let near = 0;
  for (
    let v = Math.max(background.middle - 10, 0);
    v <= Math.min(background.middle + 10, 255);
    v += 1
  )
    near += background.histogram[v];
  const lineLength = axis.end(bounds) - axis.start(bounds) + 1;
  const thickness = axis.acrossEnd(bounds) - axis.acrossStart(bounds) + 1;
  const variety = glyphVariety(shapes, frame, contrast);
  if (variety < MIN_GLYPH_VARIETY) return null;
  const separateShapes = new Set(shapes.map((s) => s.parent ?? s)).size;
  return {
    shapes,
    bounds,
    axis,
    typical,
    peak,
    contrast,
    level,
    features: {
      n,
      pieceShare: shapes.filter((s) => s.clipped).length / n,
      separateShapes,
      parentLogit:
        separateShapes === 1 && shapes[0].parent
          ? wholeLogit(shapes[0].parent, frame, store, model)
          : 0,
      sumLogit: clipped.reduce((sum, v) => sum + v, 0),
      meanLogit: mean(clipped),
      minLogit: clipped[0],
      medianLogit: clipped[Math.floor(n / 2)],
      maxLogit: clipped[n - 1],
      secondLogit: clipped[n - 2],
      count2: clipped.filter((v) => v >= 2).length,
      count4: clipped.filter((v) => v >= 4).length,
      agreement: baselineAgreement(shapes, axis, typical),
      heightSpread: spread(across) / typical,
      gapMean: gaps.length ? mean(gaps) / typical : 0,
      gapSpread: gaps.length > 1 ? spread(gaps) / typical : 0,
      charShare: n / Math.max(groupSize, n),
      crowding: crowding(shapes, all, axis, typical),
      peakAgreement: peakAgreement(shapes),
      flatness: background.total ? near / background.total : 0,
      surroundAtPeak: background.total ? atPeak / background.total : 0,
      edge: edgeCloseness(bounds, frame.width, frame.height),
      top: peak >= TOP_LEVEL ? 1 : 0,
      typical,
      lengthInHeights: lineLength / Math.max(thickness, 1),
      variety,
      level,
      sharpness: edgeSharpness(
        frame,
        contrast,
        bounds,
        peak,
        background.middle,
      ),
      backgroundLevel: background.middle,
      contrastRatio: (peak - background.middle) / 255,
      vertical: axis === vertical ? 1 : 0,
      density,
      side: Math.min(frame.width, frame.height),
    },
  };
}

function negated(values) {
  const out = new Int16Array(values.length);
  for (let i = 0; i < values.length; i += 1) out[i] = -values[i];
  return out;
}

// All the lines found in one polarity, across the contrast levels.
export function linesInFrame(frame, model, visitLine) {
  const { gray, width, height } = frame;
  frame.deviation = frame.mirrorOf
    ? negated(frame.mirrorOf.deviation)
    : deviationImage(gray, width, height);
  const noise = noiseLevel(gray, width, height);
  const store = newRunStore();
  const levels = contrastLevels(noise);
  for (let level = 0; level < levels.length; level += 1) {
    const contrast = levels[level];
    const shapes = shapesAtLevel(frame, frame.deviation, contrast, store);
    if (shapes && shapes.length === 0) return;
    if (!shapes) continue;
    // However many there are: a page of text is thousands of characters.
    const candidates = characterCandidates(shapes, frame, store);
    const density = Math.log2(
      1 + (candidates.length * 10000) / (width * height),
    );
    linesAlong(
      candidates.filter((s) => !s.sideways),
      horizontal,
      frame,
      contrast,
      level,
      store,
      model,
      visitLine,
      density,
    );
    linesAlong(
      candidates.filter((s) => !s.clipped),
      vertical,
      frame,
      contrast,
      level,
      store,
      model,
      visitLine,
      density,
    );
  }
}

function classifyAlong(shape, axis, frame, store, model) {
  if (axis === horizontal) {
    if (shape.logitH === undefined)
      shape.logitH = shapeLogit(shape, frame, store, model, 0);
    return shape.logitH;
  }
  if (shape.logitV === undefined)
    shape.logitV = Math.max(
      shapeLogit(shape, frame, store, model, 1),
      shapeLogit(shape, frame, store, model, 2),
    );
  return shape.logitV;
}

function linesAlong(
  candidates,
  axis,
  frame,
  contrast,
  level,
  store,
  model,
  visitLine,
  density,
) {
  // Vertical text is rare and takes two looks per shape, so it has to show at least three.
  const fewest = axis === vertical ? MIN_VERTICAL_SHAPES : 2;
  const groups = groupsAlong(candidates, axis).filter(
    (g) => g.length >= fewest,
  );
  for (const group of groups) {
    const kept = [];
    for (const shape of group) {
      shape.logit = classifyAlong(shape, axis, frame, store, model);
      if (shape.logit >= KEEP_LOGIT) kept.push(shape);
    }
    if (kept.length < fewest) continue;
    for (const line of groupsAlong(kept, axis)) {
      if (line.length < fewest) continue;
      const measured = measureLine(
        line,
        axis,
        frame,
        contrast,
        level,
        group.length,
        group,
        density,
        store,
        model,
      );
      if (measured) visitLine({ ...measured, group, store });
    }
  }
}

// What the line model reads, in order.
export function lineFeatureVector(x) {
  return [
    Math.min(x.sumLogit, 48) / 8,
    Math.min(x.n, 12) / 4,
    x.n === 2 ? 1 : 0,
    x.n === 3 ? 1 : 0,
    x.meanLogit / 4,
    x.minLogit / 4,
    x.secondLogit / 4,
    x.pieceShare,
    x.charShare,
    Math.min(x.crowding, 3),
    x.agreement,
    Math.min(x.heightSpread, 1),
    Math.min(x.gapMean, 2),
    Math.min(x.gapSpread, 1),
    x.peakAgreement,
    x.flatness,
    x.surroundAtPeak,
    x.edge,
    x.top,
    Math.log2(Math.max(x.typical, 4) / 12),
    Math.min(x.lengthInHeights, 12) / 4,
    Math.min(x.variety, 0.5) * 2,
    x.level / 3,
    Math.min(x.sharpness, 1.5),
    x.contrastRatio,
    x.vertical,
    x.plateau * x.deep,
    x.plateau * (1 - x.deep),
    x.polarity,
    x.density,
    Math.max(Math.min(x.parentLogit, 8), -4) / 4,
    x.separateShapes === 1 ? 1 : 0,
    Math.min(x.separateShapes, 6) / 3,
    Math.log2(Math.max(x.side, 64) / 512),
  ];
}

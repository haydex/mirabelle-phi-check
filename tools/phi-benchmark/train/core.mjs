// The detector's first stage, so training sees what the detector sees, plus the extra
// input channels only the trainer compares.
import { GRID_COLS, GRID_ROWS, surroundLevel } from "../.build/detector.mjs";

export * from "../.build/detector.mjs";

const cellSpans = new Map();
// For each source index, the cells it covers and by how much (in cell units).
function cellSpansFor(length, cells) {
  const key = length * 64 + cells;
  let spans = cellSpans.get(key);
  if (spans) return spans;
  spans = [];
  const scale = cells / length;
  for (let i = 0; i < length; i += 1) {
    const from = i * scale;
    const to = (i + 1) * scale;
    const parts = [];
    for (let c = Math.floor(from); c <= Math.min(Math.ceil(to) - 1, cells - 1); c += 1) {
      const overlap = Math.min(to, c + 1) - Math.max(from, c);
      if (overlap > 1e-6) parts.push(c, overlap);
    }
    spans.push(parts);
  }
  cellSpans.set(key, spans);
  return spans;
}

// A shape as cells: `cover` is the mask's coverage of each cell; `half` the coverage by pixels above halfway from
// the surround to the peak, which undoes the thickening a low threshold gives bright text; `soft` the brightness
// between surround and peak. All scaled to 0..255.
export function cellsOf(shape, frame, store, out) {
  const { gray, width } = frame;
  const w = shape.x1 - shape.x0 + 1;
  const h = shape.y1 - shape.y0 + 1;
  const columnSpans = cellSpansFor(w, GRID_COLS);
  const rowSpans = cellSpansFor(h, GRID_ROWS);
  const { cover, half, soft } = out;
  cover.fill(0);
  half.fill(0);
  soft.fill(0);
  const surround = surroundLevel(shape, frame);
  const span = Math.max(shape.peak - surround, 1);
  for (let run = shape.firstRun; run >= 0; run = store.next[run]) {
    const y = store.row[run];
    if (y < shape.y0 || y > shape.y1) continue;
    const from = Math.max(store.start[run], shape.x0);
    const to = Math.min(store.end[run], shape.x1);
    if (from > to) continue;
    const rowParts = rowSpans[y - shape.y0];
    for (let x = from; x <= to; x += 1) {
      const level = (gray[y * width + x] - surround) / span;
      const clamped = level < 0 ? 0 : level > 1 ? 1 : level;
      const isHalf = level >= 0.5;
      const columnParts = columnSpans[x - shape.x0];
      for (let r = 0; r < rowParts.length; r += 2) {
        const rowOffset = rowParts[r] * GRID_COLS;
        for (let c = 0; c < columnParts.length; c += 2) {
          const weight = rowParts[r + 1] * columnParts[c + 1];
          const cell = rowOffset + columnParts[c];
          cover[cell] += weight;
          soft[cell] += weight * clamped;
          if (isHalf) half[cell] += weight;
        }
      }
    }
  }
  return { surround };
}


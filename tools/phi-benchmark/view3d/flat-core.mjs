// The flattened-view evaluation for one series: flattens as the scanner does, runs a detector
// on each view, and can paint invented labels into the front view. Numbers only.
import fs from "node:fs";
import path from "node:path";
import { volumeOfSeries, slicePixels, strokeDepthStats, loadProjectionCode } from "./flatlib.mjs";

const { createProjections, viewPicture, paddedPicture, withTallLettering } = await loadProjectionCode();
let maskIndexCache = null;

// As the scanner does: a short picture is looked at again padded, for lettering too tall for
// it. The scanner merges at its threshold, 0.7, so that's where the two looks are merged here,
// and the merge is taken whole, since it can leave out boxes of either look (lettering one
// source row tall). The plain look's weaker boxes follow, for the counts below 0.7.
function withPaddedLook(picture, boxes, detectBurnedInText) {
  const padded = paddedPicture(picture);
  const paddedBoxes = padded ? detectBurnedInText({ pixels: padded.pixels, width: padded.width, height: padded.height }) : [];
  const atGate = (list) => list.filter((b) => b.score >= 0.7);
  const weaker = boxes.filter((b) => b.score < 0.7);
  return [...withTallLettering(atGate(boxes), atGate(paddedBoxes), picture), ...withTallLettering(weaker, [], picture)];
}
const maskIndexOf = () => (maskIndexCache ??= JSON.parse(fs.readFileSync("masks/index.json")));

// Other shapes the app could be handed, from the environment: a decimated volume, a series
// with repeated positions, a short series.
const MIN_SLICES = Number(process.env.FLAT_MIN_SLICES ?? 20);
const DECIMATE_TO = Number(process.env.FLAT_DECIMATE ?? 0);
const ALLOW_REPEATS = process.env.FLAT_ALLOW_REPEATS === "1";

function decimated(vol) {
  if (!DECIMATE_TO || vol.slices.length <= DECIMATE_TO) return vol;
  const step = Math.ceil(vol.slices.length / DECIMATE_TO);
  const slices = vol.slices.filter((_, i) => i % step === 0);
  const spacing = [vol.spacing[0], vol.spacing[1], vol.spacing[2] * step];
  return { ...vol, slices, spacing, dimensions: [vol.dimensions[0], vol.dimensions[1], slices.length] };
}

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = (seed) => { let s = seed >>> 0; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; };
const maskCache = new Map();
const maskBytes = (m) => { if (!maskCache.has(m.id)) maskCache.set(m.id, fs.readFileSync(`masks/${m.id}.bin`)); return maskCache.get(m.id); };

function sampleLevels(vol) {
  const { slices, dimensions } = vol;
  const count = dimensions[0] * dimensions[1];
  const picks = Array.from({ length: 8 }, (_, i) => slices[Math.floor(((i + 0.5) * slices.length) / 8)]);
  const values = [];
  for (const entry of picks) {
    const px = slicePixels(entry, count);
    if (!px) continue;
    for (let i = 0; i < px.length; i += 17) values.push(px[i]);
  }
  values.sort((a, b) => a - b);
  return { low: values[0], p99: values[Math.floor(values.length * 0.99)] };
}

function bodyLevel(vol) {
  if (vol.modality === "CT") return -300;
  const { low, p99 } = sampleLevels(vol);
  return low + 0.12 * (p99 - low);
}

export function buildViews(vol, wantSurface) {
  const { dimensions, direction, slices } = vol;
  const builder = createProjections({ dimensions, direction });
  const count = dimensions[0] * dimensions[1];
  const front = builder.views.find((v) => v.key === "front");
  const surface = wantSurface ? new Int32Array(front.width * front.height).fill(-1) : null;
  const level = wantSurface ? bodyLevel(vol) : 0;
  const lowIsCamera = front.depth.sign > 0;
  const [stepI, stepJ, stepK] = front.strides;
  const depthAxis = front.depth.axis;
  let unreadable = 0;
  slices.forEach((entry, k) => {
    const px = slicePixels(entry, count);
    if (!px) { unreadable += 1; return; }
    builder.addSlice(k, px);
    if (!surface) return;
    for (let j = 0; j < dimensions[1]; j += 1) {
      const rowStart = j * dimensions[0];
      const rowOut = k * stepK + j * stepJ;
      for (let i = 0; i < dimensions[0]; i += 1) {
        if (px[rowStart + i] <= level) continue;
        const at = rowOut + i * stepI;
        const d = depthAxis === 2 ? k : depthAxis === 1 ? j : i;
        const was = surface[at];
        if (was < 0 || (lowIsCamera ? d < was : d > was)) surface[at] = d;
      }
    }
  });
  return { views: builder.views, front, surface, unreadable, lowIsCamera };
}

export const boxRow = (box, view, picture, spacing) => {
  const out = {
    x: box.x, y: box.y, width: box.width, height: box.height,
    score: box.score, characters: box.characters, lines: box.lines, complexity: box.complexity,
    shapeCount: box.shapeCount, onAnatomy: box.onAnatomy, isDrawn: box.isDrawn,
    boxRows: +(box.height / picture.stretch).toFixed(1),
  };
  const stats = strokeDepthStats(view, picture, box, spacing);
  if (stats) Object.assign(out, stats);
  return out;
};

// Resamples a mask's ink to the voxels it covers, averaging what falls in each.
function labelAlpha(m, bytes, rows, cols) {
  const alpha = new Float32Array(rows * cols);
  for (let r = 0; r < rows; r += 1) {
    const y0 = m.y0 + (r * m.inkH) / rows;
    const y1 = m.y0 + ((r + 1) * m.inkH) / rows;
    for (let c = 0; c < cols; c += 1) {
      const x0 = m.x0 + (c * m.inkW) / cols;
      const x1 = m.x0 + ((c + 1) * m.inkW) / cols;
      let sum = 0;
      let n = 0;
      for (let y = Math.floor(y0); y < Math.max(Math.ceil(y1), Math.floor(y0) + 1) && y < m.h; y += 1) {
        for (let x = Math.floor(x0); x < Math.max(Math.ceil(x1), Math.floor(x0) + 1) && x < m.w; x += 1) {
          sum += bytes[y * m.w + x];
          n += 1;
        }
      }
      alpha[r * cols + c] = n ? sum / n / 255 : 0;
    }
  }
  return alpha;
}

function softenAlpha(alpha, rows, cols) {
  const out = new Float32Array(alpha.length);
  const at = (r, c) => (r >= 0 && r < rows && c >= 0 && c < cols ? alpha[r * cols + c] : 0);
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) {
    out[r * cols + c] = (4 * at(r, c) + 2 * (at(r - 1, c) + at(r + 1, c) + at(r, c - 1) + at(r, c + 1)) + at(r - 1, c - 1) + at(r - 1, c + 1) + at(r + 1, c - 1) + at(r + 1, c + 1)) / 16;
  }
  return out;
}

function pictureLevels(view) {
  const finite = [];
  for (let i = 0; i < view.values.length; i += 3) if (Number.isFinite(view.values[i])) finite.push(view.values[i]);
  finite.sort((a, b) => a - b);
  const low = finite[0];
  return { low, max: finite.at(-1), p999: finite[Math.floor(finite.length * 0.999)], p99: finite[Math.floor(finite.length * 0.99)] };
}

function footprintShare(view, x0, r0, cols, rows, level) {
  const { width, height, values, flipAcross, flipDown } = view;
  let inside = 0;
  let total = 0;
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) {
    const fromX = flipAcross ? width - 1 - (x0 + c) : x0 + c;
    const fromRow = flipDown ? height - 1 - (r0 + r) : r0 + r;
    if (values[fromRow * width + fromX] > level) inside += 1;
    total += 1;
  }
  return inside / total;
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function placeLabel(view, picture, rows, cols, position, level, baseBoxes, r) {
  const margin = 2;
  const maxX = view.width - cols - margin;
  const maxR = view.height - rows - margin;
  if (maxX < margin || maxR < margin) return null;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const x0 = margin + Math.floor(r() * (maxX - margin + 1));
    const r0 = margin + Math.floor(r() * (maxR - margin + 1));
    const share = footprintShare(view, x0, r0, cols, rows, level);
    const fits = position === "clear" ? share <= 0.05 : share >= 0.85;
    if (!fits) continue;
    const truth = { x: x0, y: r0 * picture.stretch, width: cols, height: rows * picture.stretch };
    if (baseBoxes.some((b) => rectsOverlap(truth, b))) continue;
    return { x0, r0, truth, share };
  }
  return null;
}

// Paints straight into the view: a ray's brightest voxel is the brighter of what it
// held and the label, as long as the label doesn't replace that brightest voxel, and
// the plate sits in front of the anatomy, in air.
function paint(view, surface, lowIsCamera, place, rows, cols, alpha, value, floor, shape, plateDepth, noise, r) {
  const { width, height, values, depths, flipAcross, flipDown } = view;
  const undo = [];
  const toward = lowIsCamera ? -1 : 1;
  for (let row = 0; row < rows; row += 1) for (let c = 0; c < cols; c += 1) {
    const a = alpha[row * cols + c];
    if (a <= 0.02) continue;
    const fromX = flipAcross ? width - 1 - (place.x0 + c) : place.x0 + c;
    const fromRow = flipDown ? height - 1 - (place.r0 + row) : place.r0 + row;
    const at = fromRow * width + fromX;
    let voxel = floor * (1 - a) + value * a;
    if (noise) voxel += (r() + r() + r() + r() - 2) * 0.87 * noise * (a > 0.1 ? 1 : 0);
    if (voxel <= values[at]) continue;
    undo.push(at, values[at], depths[at]);
    values[at] = voxel;
    let depth = plateDepth;
    if (shape === "skin" && surface && surface[at] >= 0) depth = Math.max(surface[at] + toward, 0);
    // A plate three voxels thick: with noise, the brightest of the three is any of them.
    if (noise) depth = Math.max(depth + Math.floor(r() * 3) - 1, 0);
    depths[at] = depth;
  }
  return undo;
}
function restore(view, undo) {
  for (let i = 0; i < undo.length; i += 3) {
    view.values[undo[i]] = undo[i + 1];
    view.depths[undo[i]] = undo[i + 2];
  }
}

const overlapTruth = (t, b) => { const w = Math.min(t.x + t.width, b.x + b.width) - Math.max(t.x, b.x), h = Math.min(t.y + t.height, b.y + b.height) - Math.max(t.y, b.y); return w > 0 && h > 0 ? (w * h) / (t.width * t.height) : 0; };

const HEIGHTS_MM = [8, 12, 16, 24, 40];
const KINDS = ["long", "medium", "short"];
const POSITIONS = ["clear", "over"];
const VALUES = ["top", "bright", "mid"];
const VARIANTS = [
  { quality: "exact", shape: "flat" },
  { quality: "soft", shape: "flat" },
  { quality: "exact", shape: "skin" },
];

function pickMask(kind, rowsWanted, colsFit, aspectFactor, r) {
  const candidates = maskIndexOf().filter((m) => m.kind === kind && m.inkH >= Math.min(rowsWanted * 1.5, 100) && m.inkW / m.inkH * aspectFactor <= colsFit);
  if (!candidates.length) return null;
  return candidates[Math.floor(r() * candidates.length)];
}

export function runRecall(seriesName, vol, built, baseFrontBoxes, detectBurnedInText, hooks) {
  const { front, surface, lowIsCamera } = built;
  const { spacing, dimensions } = vol;
  const picture = viewPicture(front, spacing);
  const levels = pictureLevels(front);
  const acrossMm = spacing[front.across.axis];
  const downMm = spacing[front.down.axis];
  // Toward the camera from the anterior-most body voxel.
  let closest = lowIsCamera ? Infinity : -Infinity;
  if (surface) for (let i = 0; i < surface.length; i += 1) {
    const d = surface[i];
    if (d < 0) continue;
    if (lowIsCamera ? d < closest : d > closest) closest = d;
  }
  const depthCount = dimensions[front.depth.axis];
  if (!Number.isFinite(closest)) closest = lowIsCamera ? 4 : depthCount - 5;
  const plateDepth = lowIsCamera ? Math.max(closest - 3, 0) : Math.min(closest + 3, depthCount - 1);
  const silhouette = levels.low + 0.12 * (levels.p999 - levels.low);
  const valueOf = { top: levels.max, bright: levels.p999, mid: levels.low + 0.55 * (levels.max - levels.low) };
  const rows = [];
  const r = rng(hash(seriesName));
  for (const mm of HEIGHTS_MM) for (const kind of KINDS) for (const position of POSITIONS) for (const valueKind of VALUES) for (const variant of VARIANTS) {
    if (variant.shape === "skin" && position === "clear") continue;
    const labelRows = Math.round(mm / downMm);
    const row = { mm, kind, position, value: valueKind, ...variant, labelRows };
    if (labelRows < 3) { rows.push({ ...row, skipped: "tooFewRows" }); continue; }
    const colsFit = front.width * 0.9;
    const aspectFactor = labelRows * (downMm / acrossMm);
    const m = pickMask(kind, labelRows, colsFit, aspectFactor, r);
    if (!m) { rows.push({ ...row, skipped: "noFit" }); continue; }
    const cols = Math.max(Math.round((m.inkW / m.inkH) * aspectFactor), 3);
    if (labelRows > front.height * 0.5) { rows.push({ ...row, skipped: "noFit" }); continue; }
    const place = placeLabel(front, picture, labelRows, cols, position, silhouette, baseFrontBoxes, r);
    if (!place) { rows.push({ ...row, skipped: "noPlace" }); continue; }
    let alpha = labelAlpha(m, maskBytes(m), labelRows, cols);
    if (variant.quality === "soft") alpha = softenAlpha(alpha, labelRows, cols);
    const noise = variant.quality === "soft" ? 0.01 * (levels.p999 - levels.low) : 0;
    const undo = paint(front, surface, lowIsCamera, place, labelRows, cols, alpha, valueOf[valueKind], levels.low, variant.shape, plateDepth, noise, r);
    const painted = viewPicture(front, spacing);
    hooks?.before?.({ row, place, painted, m, cols });
    const boxes = withPaddedLook(painted, detectBurnedInText({ pixels: painted.pixels, width: painted.width, height: painted.height }), detectBurnedInText);
    hooks?.after?.({ row, place, painted, boxes, m, cols });
    const boxesR = detectBurnedInText({ pixels: painted.pixels, width: painted.width, height: painted.height, isRendered: true });
    const matchR = boxesR.filter((b) => overlapTruth(place.truth, b) >= 0.3).sort((a, b) => b.score - a.score);
    const match = boxes.filter((b) => overlapTruth(place.truth, b) >= 0.3).sort((a, b) => b.score - a.score);
    const out = { ...row, chars: m.chars, cols, stretch: painted.stretch, share: +place.share.toFixed(2), aliased: m.aliased, others: boxes.length - match.length, othersFlagged: boxes.filter((b) => b.score >= 0.8 && !match.includes(b)).length, othersAway: boxes.filter((b) => b.score >= 0.8 && overlapTruth(place.truth, b) === 0).length, othersAwayR: boxesR.filter((b) => b.score >= 0.6 && b.shapeCount >= 3 && overlapTruth(place.truth, b) === 0).length };
    if (match.length) out.box = boxRow(match[0], front, painted, spacing);
    if (matchR.length) out.boxR = boxRow(matchR[0], front, painted, spacing);
    rows.push(out);
    restore(front, undo);
  }
  return rows;
}


export function evaluateSeries(base, series, detectBurnedInText, recall, hooks) {
  const mod = series.split("-")[0];
  const out = { series, mod };
  const read = volumeOfSeries(path.join(base, series), { allowRepeats: ALLOW_REPEATS });
  if (read.skip) { out.skip = read.skip; out.fileCount = read.fileCount; return out; }
  if (read.slices.length < MIN_SLICES) { out.skip = "under20"; out.fileCount = read.fileCount; return out; }
  const vol = decimated(read);
  const built = buildViews(vol, recall);
  out.dims = vol.dimensions;
  out.slices = vol.slices.length;
  out.unreadable = built.unreadable;
  out.views = [];
  let frontBoxes = [];
  for (const view of built.views) {
    const picture = viewPicture(view, vol.spacing);
    const t0 = performance.now();
    const boxes = withPaddedLook(picture, detectBurnedInText({ pixels: picture.pixels, width: picture.width, height: picture.height }), detectBurnedInText);
    const ms = Math.round(performance.now() - t0);
    const boxesR = detectBurnedInText({ pixels: picture.pixels, width: picture.width, height: picture.height, isRendered: true });
    if (view.key === "front") frontBoxes = [...boxes, ...boxesR];
    const longest = Math.max(picture.width, picture.height);
    out.views.push({ key: view.key, width: picture.width, height: picture.height, stretch: picture.stretch, pool: Math.ceil(longest / 1024), ms, boxes: boxes.map((b) => boxRow(b, view, picture, vol.spacing)), boxesR: boxesR.map((b) => boxRow(b, view, picture, vol.spacing)) });
  }
  if (recall) out.trials = runRecall(series, vol, built, frontBoxes, detectBurnedInText, hooks);
  return out;
}

// One data-collection worker. Writes numeric records only; prints nothing about the data.
import { parentPort, workerData } from "node:worker_threads";
import fs from "node:fs";
import path from "node:path";
import { parseFile, technical, readFrame } from "../dicomio.mjs";
import * as core from "./core.mjs";
import { loadCorpus, paintLines, degraded, inkMap, isBar, rng, hash } from "./paint.mjs";
import { linesInFrame, loadModel } from "./lines.mjs";

const { outPath, root, corpusPrefix, modelPath } = workerData;
const lineModel = modelPath ? loadModel(JSON.parse(fs.readFileSync(modelPath))) : null;
const corpus = corpusPrefix ? loadCorpus(corpusPrefix) : null;
const out = fs.openSync(outPath, "w");
export const RECORD_BYTES = 32 + 3 * core.GRID;
const buffer = new ArrayBuffer(RECORD_BYTES * 512);
const header = new Int16Array(buffer);
const bytes = new Uint8Array(buffer);
let buffered = 0, written = 0;
const flush = () => { if (buffered) fs.writeSync(out, bytes, 0, buffered * RECORD_BYTES); written += buffered; buffered = 0; };
const cells = { cover: new Float32Array(core.GRID), half: new Float32Array(core.GRID), soft: new Float32Array(core.GRID) };
function save(shape, frame, store, meta) {
  const { surround } = core.cellsOf(shape, frame, store, cells);
  const at = buffered * RECORD_BYTES;
  const h = (buffered * RECORD_BYTES) / 2;
  header[h] = meta.label; header[h + 1] = meta.kind; header[h + 2] = shape.x1 - shape.x0 + 1; header[h + 3] = shape.y1 - shape.y0 + 1;
  header[h + 4] = shape.area; header[h + 5] = shape.peak; header[h + 6] = surround; header[h + 7] = meta.level;
  header[h + 8] = meta.polarity; header[h + 9] = meta.modality; header[h + 10] = meta.series; header[h + 11] = meta.split;
  header[h + 12] = meta.lossy; header[h + 13] = meta.hasNeighbour; header[h + 14] = meta.nFull; header[h + 15] = meta.charCode;
  for (let i = 0; i < core.GRID; i += 1) {
    bytes[at + 32 + i] = Math.min(255, Math.round(cells.cover[i] * 255));
    bytes[at + 32 + core.GRID + i] = Math.min(255, Math.round(cells.half[i] * 255));
    bytes[at + 32 + 2 * core.GRID + i] = Math.min(255, Math.round(cells.soft[i] * 255));
  }
  buffered += 1;
  if (buffered === 512) flush();
}

const kindOf = (shape) => (shape.clipped ? 1 : shape.sideways ? 2 : shape.isWideWhole ? 3 : 0);
const WIDE_WHOLE_MAX = 2.6;
// The wide shapes that pieces were cut from, narrow enough to be a pair or a trio.
function wideWholes(candidates) {
  const parents = new Set();
  for (const c of candidates) if (c.parent && c.parent.x1 - c.parent.x0 + 1 <= WIDE_WHOLE_MAX * (c.parent.y1 - c.parent.y0 + 1)) parents.add(c.parent);
  for (const p of parents) { p.isWideWhole = true; p.hasNeighbour = 1; }
  return [...parents];
}

// Whether a shape has a neighbour it could be read with. Only such shapes get classified at run time.
function markNeighbours(candidates) {
  const sorted = [...candidates].sort((a, b) => a.x0 - b.x0);
  const reach = sorted.reduce((m, s) => Math.max(m, s.y1 - s.y0 + 1), 0);
  for (let i = 0; i < sorted.length; i += 1) {
    const a = sorted[i];
    const ha = a.y1 - a.y0 + 1;
    for (let j = i + 1; j < sorted.length; j += 1) {
      const b = sorted[j];
      if (b.x0 - a.x1 > 1.5 * reach + 2) break;
      const hb = b.y1 - b.y0 + 1;
      const bigger = Math.max(ha, hb), smaller = Math.min(ha, hb);
      if (bigger / smaller > 2.2 || b.x0 - a.x1 - 1 > 1.5 * bigger + 2) continue;
      if (Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1 >= 0.5 * smaller) { a.hasNeighbour = 1; b.hasNeighbour = 1; }
    }
  }
}

function eachLevel(frame, visit) {
  const deviation = core.deviationImage(frame.gray, frame.width, frame.height);
  const noise = core.noiseLevel(frame.gray, frame.width, frame.height);
  const store = core.newRunStore();
  core.contrastLevels(noise).forEach((contrast, level) => {
    const shapes = core.shapesAtLevel(frame, deviation, contrast, store);
    if (!shapes) return;
    const candidates = core.characterCandidates(shapes, frame, store);
    // The shipped models were collected skipping levels this crowded. The detector no longer skips them.
    if (candidates.length > 4000) return;
    visit(candidates, store, level);
  });
}

function collectNegatives(job, frame, r) {
  const prepared = core.prepareFrames(frame);
  if (!prepared) return;
  [prepared.bright, prepared.dark].forEach((pooled, polarity) => {
    eachLevel(pooled, (candidates, store, level) => {
      markNeighbours(candidates);
      const linked = [...candidates.filter((s) => s.hasNeighbour), ...wideWholes(candidates)];
      const lone = candidates.filter((s) => !s.hasNeighbour);
      const take = (list, cap) => { const share = Math.min(1, cap / Math.max(list.length, 1)); for (const s of list) if (r() < share) save(s, pooled, store, { label: 0, kind: kindOf(s), level, polarity, modality: job.modality, series: job.series, split: job.split, lossy: 0, hasNeighbour: s.hasNeighbour ? 1 : 0, nFull: 0, charCode: 0 }); };
      take(linked, job.capLinked);
      take(lone, job.capLone);
    });
  });
}

// Labels a shape from the ink it covers. Returns null when it's a mix, a fragment or a bar: neither class.
function labelOf(shape, ink, lines, store, frame) {
  const counts = new Map();
  let onInk = 0;
  for (let run = shape.firstRun; run >= 0; run = store.next[run]) {
    const y = store.row[run];
    if (y < shape.y0 || y > shape.y1) continue;
    const from = Math.max(store.start[run], shape.x0), to = Math.min(store.end[run], shape.x1);
    for (let x = from; x <= to; x += 1) {
      const id = ink.map[y * frame.width + x];
      if (id) { onInk += 1; counts.set(id, (counts.get(id) ?? 0) + 1); }
    }
  }
  if (onInk === 0 || onInk / shape.area < 0.7) return null;
  let nFull = 0, best = 0, bestCount = 0;
  counts.forEach((count, id) => {
    if (count / (ink.glyphInk.get(id) ?? 1) >= 0.5) nFull += 1;
    if (count > bestCount) { bestCount = count; best = id; }
  });
  const line = lines[Math.floor((best - 1) / 256)];
  const ch = line.item.text[(best - 1) % 256] ?? " ";
  if (shape.clipped) return isBar(ch) ? null : { label: 1, nFull, charCode: ch.charCodeAt(0) };
  if (nFull === 0) return null;
  if (nFull === 1 && isBar(ch)) return null;
  return { label: 1, nFull, charCode: ch.charCodeAt(0) };
}

function collectHard(job, frame) {
  const prepared = core.prepareFrames(frame);
  if (!prepared) return;
  [prepared.bright, prepared.dark].forEach((pooled, polarity) => {
    linesInFrame(pooled, lineModel, (line) => {
      for (const s of line.shapes) save(s, pooled, line.store, { label: 0, kind: kindOf(s), level: line.level, polarity, modality: job.modality, series: job.series, split: job.split, lossy: 0, hasNeighbour: 1, nFull: 0, charCode: 0 });
    });
  });
}

function collectPositives(job, frame, tech, r) {
  const factor = core.poolFactor(frame.width, frame.height);
  const area = (frame.width / factor) * (frame.height / factor);
  const maxLines = Math.max(2, Math.min(30, Math.round(area / 16000)));
  const painted = paintLines(frame, tech, corpus, r, { maxLines, factor });
  if (!painted.lines.length) return;
  const { frame: final, lossy } = degraded(painted.frame, tech, r);
  const prepared = core.prepareFrames(final);
  if (!prepared) return;
  [prepared.bright, prepared.dark].forEach((pooled, polarity) => {
    const ink = inkMap(painted.lines, polarity === 1, factor, pooled.width, pooled.height);
    if (ink.glyphInk.size === 0) return;
    eachLevel(pooled, (candidates, store, level) => {
      for (const shape of [...candidates, ...wideWholes(candidates)]) {
        const tag = labelOf(shape, ink, painted.lines, store, pooled);
        if (tag) save(shape, pooled, store, { ...tag, kind: kindOf(shape), level, polarity, modality: job.modality, series: job.series, split: job.split, lossy, hasNeighbour: 1 });
      }
    });
  });
}

parentPort.on("message", (job) => {
  try {
    const ds = parseFile(path.join(root, job.file));
    const tech = technical(ds);
    const frame = readFrame(ds, Math.floor(tech.frames / 2), tech);
    if (frame) {
      const r = rng(hash(job.file) + job.seed * 7919);
      if (job.hard) collectHard(job, frame);
      else if (job.positive) collectPositives(job, frame, tech, r);
      else collectNegatives(job, frame, r);
    }
    flush();
    parentPort.postMessage({ done: true, written });
  } catch (e) {
    flush();
    parentPort.postMessage({ done: true, written, error: e.constructor.name });
  }
});

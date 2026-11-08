// Matches each file in the set with fake PHI to its curated twin by pixels, and writes where they differ, in pixels and in tags.
// Prints counts only. Writes each file's path, its size and how its pixels are stored (transfer syntax, photometric
// interpretation), and where it differs from its twin as tag numbers and rectangles: no other values are stored.
// usage: node pair.mjs <dataRoot> <syntheticCollection> <curatedCollection> <out.json>
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { parseFile, technical, readFrame, walkDicom } from "./dicomio.mjs";
const [root, synName, curName, outPath] = process.argv.slice(2);
const list = (name) => {
  const base = path.join(root, name);
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base).flatMap((series) => walkDicom(path.join(base, series)).map((file) => ({ file, series, modality: series.split("-")[0] })));
};
const digest = (frame) => crypto.createHash("md5").update(Buffer.from(frame.pixels.buffer, frame.pixels.byteOffset, frame.pixels.byteLength)).digest("hex");
// A coarse signature that survives small painted regions: the median-free mean of a grid of cells.
function coarse(frame) {
  const { pixels, width, height, samplesPerPixel: spp } = frame;
  const G = 16, sums = new Float64Array(G * G), counts = new Uint32Array(G * G);
  const stepX = Math.max(1, Math.floor(width / 128)), stepY = Math.max(1, Math.floor(height / 128));
  for (let y = 0; y < height; y += stepY) for (let x = 0; x < width; x += stepX) {
    const c = Math.floor((y * G) / height) * G + Math.floor((x * G) / width);
    sums[c] += pixels[(y * width + x) * spp]; counts[c]++;
  }
  return Array.from(sums, (s, i) => s / Math.max(counts[i], 1));
}
function describe(entry) {
  const ds = parseFile(entry.file);
  const tech = technical(ds);
  const frame = readFrame(ds, 0, tech);
  return { ...entry, ...tech, ok: Boolean(frame), hash: frame ? digest(frame) : null, sig: frame ? coarse(frame) : null };
}
function safeDescribe(entry) { try { return describe(entry); } catch (e) { return { ...entry, ok: false, error: e.constructor.name }; } }
const syn = list(synName).map(safeDescribe), cur = list(curName).map(safeDescribe);
console.log(`files: fake-PHI set ${syn.length} (${syn.filter((s) => s.ok).length} readable), curated ${cur.length} (${cur.filter((s) => s.ok).length} readable)`);
const byHash = new Map();
for (const c of cur) if (c.ok) (byHash.get(c.hash) ?? byHash.set(c.hash, []).get(c.hash)).push(c);
const byShape = new Map();
const shapeOf = (x) => `${x.modality}|${x.rows}x${x.cols}x${x.frames}x${x.spp}`;
for (const c of cur) if (c.ok) (byShape.get(shapeOf(c)) ?? byShape.set(shapeOf(c), []).get(shapeOf(c))).push(c);
const sigDistance = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length; };
function matchOf(s) {
  const same = byHash.get(s.hash)?.find((c) => !c.used);
  if (same) return { twin: same, identical: true };
  const candidates = (byShape.get(shapeOf(s)) ?? []).filter((c) => !c.used);
  let best = null, bestD = Infinity;
  for (const c of candidates) { const d = sigDistance(s.sig, c.sig); if (d < bestD) { bestD = d; best = c; } }
  return best ? { twin: best, identical: false, distance: bestD } : null;
}
// Connected rectangles of changed pixels, on a grid so that a line of text is one region.
function diffBoxes(a, b) {
  const { width, height, samplesPerPixel: spp } = a;
  if (b.width !== width || b.height !== height || b.samplesPerPixel !== spp) return { mismatch: true, boxes: [] };
  const CELL = 8, cols = Math.ceil(width / CELL), rows = Math.ceil(height / CELL);
  const grid = new Uint8Array(cols * rows);
  let changed = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = (y * width + x) * spp;
    let differs = false;
    for (let s = 0; s < spp; s++) if (a.pixels[at + s] !== b.pixels[at + s]) differs = true;
    if (differs) { changed++; grid[Math.floor(y / CELL) * cols + Math.floor(x / CELL)] = 1; }
  }
  const seen = new Uint8Array(grid.length), boxes = [];
  for (let i = 0; i < grid.length; i++) {
    if (!grid[i] || seen[i]) continue;
    const stack = [i]; seen[i] = 1;
    let x0 = cols, y0 = rows, x1 = 0, y1 = 0, cells = 0;
    while (stack.length) {
      const c = stack.pop(), cy = Math.floor(c / cols), cx = c % cols;
      cells++; x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const n = ny * cols + nx;
        if (grid[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
      }
    }
    boxes.push({ x: x0 * CELL, y: y0 * CELL, width: (x1 - x0 + 1) * CELL, height: (y1 - y0 + 1) * CELL, cells });
  }
  return { changed, share: changed / (width * height), boxes };
}
const VR_FROM_PARSER = (el) => el.vr ?? "";
function tagsOf(ds, prefix = "", out = new Map()) {
  for (const [tag, el] of Object.entries(ds.elements)) {
    if (tag === "x7fe00010") continue;
    if (el.items) { el.items.forEach((item, i) => item.dataSet && tagsOf(item.dataSet, `${prefix}${tag}.`, out)); continue; }
    const value = ds.byteArray.subarray(el.dataOffset, el.dataOffset + el.length);
    out.set(`${prefix}${tag}`, { vr: VR_FROM_PARSER(el), hash: crypto.createHash("md5").update(value).digest("hex"), length: el.length });
  }
  return out;
}
const pairs = [];
const stat = { pairs: 0, identical: 0, painted: 0, unmatched: 0, unreadable: 0, byModality: {} };
for (const s of syn) {
  const m = stat.byModality[s.modality] ??= { files: 0, identicalPixels: 0, paintedPixels: 0, unmatched: 0, unreadable: 0 };
  m.files++;
  if (!s.ok) { m.unreadable++; stat.unreadable++; continue; }
  const match = matchOf(s);
  if (!match) { m.unmatched++; stat.unmatched++; continue; }
  match.twin.used = true;
  const a = parseFile(s.file), b = parseFile(match.twin.file);
  const ta = technical(a), tb = technical(b);
  const tagsA = tagsOf(a), tagsB = tagsOf(b);
  const changed = [];
  for (const [tag, info] of tagsA) {
    const other = tagsB.get(tag);
    const state = !other ? "removed" : other.hash !== info.hash ? "changed" : null;
    if (state && info.length > 0) changed.push({ tag, vr: info.vr, state });
  }
  let pixel = null;
  if (!match.identical) {
    const fa = readFrame(a, 0, ta), fb = readFrame(b, 0, tb);
    pixel = diffBoxes(fa, fb);
  }
  const painted = Boolean(pixel && !pixel.mismatch && pixel.boxes.length > 0);
  m[painted ? "paintedPixels" : "identicalPixels"]++;
  stat.pairs++;
  pairs.push({ file: path.relative(root, s.file), twin: path.relative(root, match.twin.file), modality: s.modality, rows: s.rows, cols: s.cols, frames: s.frames, spp: s.spp, bits: s.bits, photometric: s.photometric, ts: s.ts, identical: match.identical, pixel, tags: changed });
}
fs.writeFileSync(outPath, JSON.stringify(pairs));
console.log(JSON.stringify(stat));

// Paints invented text onto one real slice in several ways and asks the detector to find it. Numbers only.
import { parentPort, workerData } from "node:worker_threads";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { parseFile, technical, readFrame } from "./dicomio.mjs";
const jpeg = createRequire(import.meta.url)("jpeg-js");
const { detector, root } = workerData;
const { detectBurnedInText } = await import(pathToFileURL(detector).href);
const index = JSON.parse(fs.readFileSync("masks/index.json"));
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = (seed) => { let s = seed >>> 0; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; };
function stats(frame) {
  const { pixels, width, height, samplesPerPixel: spp } = frame;
  const G = 16, cw = Math.ceil(width / G), ch = Math.ceil(height / G);
  const sum = new Float64Array(G * G), sq = new Float64Array(G * G), n = new Uint32Array(G * G);
  let min = Infinity, max = -Infinity;
  const step = Math.max(1, Math.floor(Math.max(width, height) / 512));
  for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) {
    const v = pixels[(y * width + x) * spp]; if (v < min) min = v; if (v > max) max = v;
    const c = Math.floor(y / ch) * G + Math.floor(x / cw); sum[c] += v; sq[c] += v * v; n[c]++;
  }
  const means = Array.from(sum, (s, i) => s / Math.max(n[i], 1));
  const sds = Array.from(sq, (s, i) => Math.sqrt(Math.max(s / Math.max(n[i], 1) - means[i] * means[i], 0)));
  return { G, cw, ch, means, sds, min, max };
}
function placeFor(position, st, frame, m, r) {
  const { width, height } = frame, cells = [];
  for (let i = 0; i < st.G * st.G; i++) cells.push(i);
  const range = Math.max(st.max - st.min, 1);
  const quietDark = cells.filter((c) => st.means[c] < st.min + 0.12 * range && st.sds[c] < 0.03 * range);
  const bright = cells.filter((c) => { const y = Math.floor(c / st.G), x = c % st.G; return y >= 3 && y <= 12 && x >= 3 && x <= 12 && st.means[c] > st.min + 0.15 * range; });
  const fromCell = (c) => ({ x: (c % st.G) * st.cw + Math.floor(r() * st.cw * 0.5), y: Math.floor(c / st.G) * st.ch + Math.floor(r() * st.ch * 0.5) });
  let at;
  if (position === "corner") { const right = r() < 0.5, bottom = r() < 0.5, mx = Math.round(width * 0.015) + 2, my = Math.round(height * 0.015) + 2; at = { x: right ? width - m.w - mx : mx, y: bottom ? height - m.h - my : my }; }
  else if (position === "background") { if (!quietDark.length) return null; at = fromCell(quietDark[Math.floor(r() * quietDark.length)]); }
  else if (position === "anatomy") { if (!bright.length) return null; at = fromCell(bright[Math.floor(r() * bright.length)]); }
  return { x: Math.max(0, Math.min(width - m.w, at.x)), y: Math.max(0, Math.min(height - m.h, at.y)) };
}
function valueFor(kind, frame, st, tech) {
  const typeMax = tech.bits === 8 ? 255 : tech.signed ? 3071 : 4095;
  if (kind === "typeMax") return Math.max(typeMax, st.max);
  if (kind === "imageMax") return st.max;
  if (kind === "mid") return st.min + (st.max - st.min) * 0.55;
  return st.max;
}
function burn(frame, m, bytes, at, value) {
  const { width, samplesPerPixel: spp } = frame;
  const px = frame.pixels.slice();
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const a = bytes[y * m.w + x] / 255; if (a <= 0) continue;
    const i = ((at.y + y) * width + at.x + x) * spp;
    for (let s = 0; s < Math.min(spp, 3); s++) px[i + s] = px[i + s] * (1 - a) + value * a;
  }
  return { ...frame, pixels: px };
}
function jpegRoundTrip(frame, quality) {
  const { width, height, samplesPerPixel: spp, pixels } = frame;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) { const a = i * spp; rgba[i * 4] = pixels[a]; rgba[i * 4 + 1] = pixels[spp === 3 ? a + 1 : a]; rgba[i * 4 + 2] = pixels[spp === 3 ? a + 2 : a]; rgba[i * 4 + 3] = 255; }
  const out = jpeg.decode(jpeg.encode({ data: rgba, width, height }, quality).data, { useTArray: true, formatAsRGBA: false });
  if (spp === 3) return { ...frame, pixels: out.data };
  const g = new Uint8Array(width * height); for (let i = 0; i < g.length; i++) g[i] = out.data[i * 3];
  return { ...frame, pixels: g };
}
function softened(frame, r) {
  // What lossy compression does to deep data: a slight blur and a little noise.
  const { width, height, samplesPerPixel: spp, pixels } = frame;
  if (spp !== 1) return frame;
  // Clamped to the type: lossy codecs saturate, they don't wrap around. The border stays as it was.
  const out = pixels.slice();
  const lowest = pixels instanceof Uint16Array || pixels instanceof Uint8Array ? 0 : pixels instanceof Int16Array ? -32768 : -Infinity;
  const highest = pixels instanceof Uint16Array ? 65535 : pixels instanceof Uint8Array ? 255 : pixels instanceof Int16Array ? 32767 : Infinity;
  const range = 40;
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x;
    const v = (pixels[i] * 4 + pixels[i - 1] + pixels[i + 1] + pixels[i - width] + pixels[i + width]) / 8 + (r() - 0.5) * range * 0.1;
    out[i] = v < lowest ? lowest : v > highest ? highest : v;
  }
  return { ...frame, pixels: out };
}
const overlap = (t, b) => { const w = Math.min(t.x + t.width, b.x + b.width) - Math.max(t.x, b.x), h = Math.min(t.y + t.height, b.y + b.height) - Math.max(t.y, b.y); return w > 0 && h > 0 ? (w * h) / (t.width * t.height) : 0; };
const POSITIONS = ["corner", "background", "anatomy"], VALUES = ["typeMax", "imageMax", "mid"], QUALITY = ["exact", "lossy"];
parentPort.on("message", ({ id, file, trials }) => {
  const out = { id, rows: [] };
  try {
    const ds = parseFile(path.join(root, file));
    const tech = technical(ds);
    const frame = readFrame(ds, Math.floor(tech.frames / 2), tech);
    if (!frame) { parentPort.postMessage(out); return; }
    const st = stats(frame);
    const r = rng(hash(file));
    const side = Math.min(frame.width, frame.height);
    for (let t = 0; t < trials; t++) {
      const position = POSITIONS[t % 3], value = VALUES[Math.floor(t / 3) % 3], quality = QUALITY[Math.floor(t / 9) % 2];
      const candidates = index.filter((m) => { const share = m.inkH / side; return m.w < frame.width * 0.9 && m.h < frame.height * 0.3 && m.inkH >= 6 && share >= 0.006 && share <= 0.06; });
      if (!candidates.length) continue;
      const m = candidates[Math.floor(r() * candidates.length)];
      const at = placeFor(position, st, frame, m, r);
      if (!at) continue;
      const bytes = fs.readFileSync(`masks/${m.id}.bin`);
      let painted = burn(frame, m, bytes, at, valueFor(value, frame, st, tech));
      if (quality === "lossy") painted = tech.bits === 8 ? jpegRoundTrip(painted, 60 + Math.floor(r() * 30)) : softened(painted, r);
      const truth = { x: at.x + m.x0, y: at.y + m.y0, width: m.inkW, height: m.inkH };
      const boxes = detectBurnedInText(painted);
      const hit = boxes.filter((b) => overlap(truth, b) >= 0.3);
      out.rows.push({ position, value, quality, kind: m.kind, chars: m.chars, inkH: m.inkH, share: +(m.inkH / side).toFixed(4), aliased: m.aliased, hit: hit.length > 0, score: hit.length ? Math.max(...hit.map((b) => b.score)) : 0, others: boxes.length - hit.length, side });
    }
  } catch (e) { out.error = e.constructor.name; }
  parentPort.postMessage(out);
});

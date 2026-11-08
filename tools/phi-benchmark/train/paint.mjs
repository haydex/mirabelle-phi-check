// Paints invented text from the corpus onto a real frame, widely varied, and keeps which glyph each pixel belongs
// to. Numbers only: nothing here prints or saves pixels.
import fs from "node:fs";
import { createRequire } from "node:module";
const jpeg = createRequire(import.meta.url)("jpeg-js");
export const rng = (seed) => { let s = seed >>> 0; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; };
export const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

export function loadCorpus(prefix) {
  const { fonts, items } = JSON.parse(fs.readFileSync(`${prefix}.index.json`));
  return { fonts, items, alpha: fs.readFileSync(`${prefix}.alpha.bin`) };
}

function maxFilter(a, w, h, wantMax) {
  const out = new Uint8Array(a.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = a[y * w + x];
    const take = (u) => { if (wantMax ? u > v : u < v) v = u; };
    if (x > 0) take(a[y * w + x - 1]);
    if (x < w - 1) take(a[y * w + x + 1]);
    if (y > 0) take(a[(y - 1) * w + x]);
    if (y < h - 1) take(a[(y + 1) * w + x]);
    out[y * w + x] = v;
  }
  return out;
}

function gaussianBlur(a, w, h, sigma) {
  const radius = Math.max(1, Math.ceil(2.5 * sigma));
  const kernel = []; let sum = 0;
  for (let i = -radius; i <= radius; i++) { const v = Math.exp((-i * i) / (2 * sigma * sigma)); kernel.push(v); sum += v; }
  const k = kernel.map((v) => v / sum);
  const tmp = new Float32Array(a.length), out = new Uint8Array(a.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -radius; i <= radius; i++) v += k[i + radius] * a[y * w + Math.min(w - 1, Math.max(0, x + i))]; tmp[y * w + x] = v; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -radius; i <= radius; i++) v += k[i + radius] * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x]; out[y * w + x] = v; }
  return out;
}

// The glyph's look: rasterised smooth, thresholded like a bitmap font, thickened, thinned, or blurred.
export function styledAlpha(corpus, item, r) {
  let a = new Uint8Array(corpus.alpha.buffer, corpus.alpha.byteOffset + item.offset, item.w * item.h);
  let { w, h } = item;
  let scale = 1;
  const u = r();
  let style = "smooth";
  if (u < 0.3) {
    const t = [64, 96, 128, 128, 160, 192][Math.floor(r() * 6)];
    a = a.map((v) => (v >= t ? 255 : 0));
    style = "thresh";
  } else if (u < 0.42 && item.size <= 16) {
    // A bitmap font: thresholded small, then enlarged by whole pixels.
    const k = r() < 0.6 ? 2 : 3;
    const big = new Uint8Array(w * k * h * k);
    for (let y = 0; y < h * k; y++) for (let x = 0; x < w * k; x++) big[y * w * k + x] = a[Math.floor(y / k) * w + Math.floor(x / k)] >= 128 ? 255 : 0;
    a = big; w *= k; h *= k; scale = k;
    style = "bitmap";
  } else if (u < 0.5) {
    a = maxFilter(a, w, h, true);
    style = "thick";
  } else if (u < 0.56 && item.size >= 14) {
    a = maxFilter(a, w, h, false);
    style = "thin";
  } else if (u < 0.72) {
    a = gaussianBlur(a, w, h, 0.35 + r() * 0.9);
    style = "blur";
  }
  return { a, w, h, scale, style };
}

export function frameStats(frame) {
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

function placeLine(position, st, frame, w, h, r) {
  const { width, height } = frame;
  if (w >= width - 2 || h >= height - 2) return null;
  const range = Math.max(st.max - st.min, 1);
  const cells = Array.from({ length: st.G * st.G }, (_, i) => i);
  const quietDark = cells.filter((c) => st.means[c] < st.min + 0.12 * range && st.sds[c] < 0.03 * range);
  const bright = cells.filter((c) => { const y = Math.floor(c / st.G), x = c % st.G; return y >= 2 && y <= 13 && x >= 2 && x <= 13 && st.means[c] > st.min + 0.15 * range; });
  const fromCell = (c) => ({ x: (c % st.G) * st.cw + Math.floor(r() * st.cw * 0.5), y: Math.floor(c / st.G) * st.ch + Math.floor(r() * st.ch * 0.5) });
  let at;
  if (position === "edge") {
    const right = r() < 0.5, bottom = r() < 0.5, mx = Math.round(width * 0.015) + 2, my = Math.round(height * 0.015) + 2;
    at = { x: right ? width - w - mx : mx, y: bottom ? height - h - my : my };
    if (r() < 0.5) at.x = Math.floor(r() * (width - w));
    else if (r() < 0.3) at.y = Math.floor(r() * (height - h));
  } else if (position === "background" && quietDark.length) at = fromCell(quietDark[Math.floor(r() * quietDark.length)]);
  else if (position === "anatomy" && bright.length) at = fromCell(bright[Math.floor(r() * bright.length)]);
  else at = { x: Math.floor(r() * (width - w)), y: Math.floor(r() * (height - h)) };
  return { x: Math.max(0, Math.min(width - w, at.x)), y: Math.max(0, Math.min(height - h, at.y)) };
}

function lineValue(st, tech, r) {
  const typeMax = tech.bits === 8 ? 255 : tech.signed ? 3071 : 4095;
  const u = r();
  if (u < 0.4) return { value: Math.max(typeMax, st.max), kind: "typeMax" };
  if (u < 0.7) return { value: st.max, kind: "imageMax" };
  return { value: st.min + (st.max - st.min) * (0.3 + 0.7 * r()), kind: "mid" };
}

// Paints a batch of lines. Returns the painted frame and, per polarity, each line's alpha and place.
function glyphColumns(item, scale, w) {
  const glyphAt = new Int16Array(w).fill(-1);
  for (let k = 0; k < item.text.length; k++) {
    const left = Math.floor((item.pad + item.advance[k]) * scale), right = Math.ceil((item.pad + item.advance[k + 1]) * scale);
    for (let x = Math.max(left, 0); x < Math.min(right, w); x++) glyphAt[x] = k;
  }
  return glyphAt;
}

function tilted(styled, item, degrees) {
  const { a, w, h, scale } = styled;
  const angle = (degrees * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const W = Math.ceil(Math.abs(w * cos) + Math.abs(h * sin)) + 2, H = Math.ceil(Math.abs(w * sin) + Math.abs(h * cos)) + 2;
  const out = new Uint8Array(W * H), ids = new Int16Array(W * H).fill(-1);
  const glyphAt = glyphColumns(item, scale, w);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x - W / 2, dy = y - H / 2;
    const sx = cos * dx + sin * dy + w / 2, sy = -sin * dx + cos * dy + h / 2;
    const x0 = Math.floor(sx), y0 = Math.floor(sy);
    if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) continue;
    const fx = sx - x0, fy = sy - y0;
    out[y * W + x] = a[y0 * w + x0] * (1 - fx) * (1 - fy) + a[y0 * w + x0 + 1] * fx * (1 - fy) + a[(y0 + 1) * w + x0] * (1 - fx) * fy + a[(y0 + 1) * w + x0 + 1] * fx * fy;
    ids[y * W + x] = glyphAt[Math.round(sx)];
  }
  return { ...styled, a: out, w: W, h: H, ids };
}

function rotated(styled, clockwise) {
  const { a, w, h } = styled;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = clockwise ? h - 1 - y : y;
    const ny = clockwise ? x : w - 1 - x;
    out[ny * h + nx] = a[y * w + x];
  }
  return { ...styled, a: out, w: h, h: w };
}

export function paintLines(frame, tech, corpus, r, { maxLines, minPooledInk = 4.5, maxPooledInk = 60, factor, rotateShare = 0 }) {
  const st = frameStats(frame);
  const { width, height, samplesPerPixel: spp } = frame;
  const px = frame.pixels.slice();
  const taken = [];
  const lines = [];
  let tries = 0;
  while (lines.length < maxLines && tries < maxLines * 6) {
    tries += 1;
    const item = corpus.items[Math.floor(r() * corpus.items.length)];
    const pooledSize = item.size / factor;
    if (pooledSize < minPooledInk || pooledSize > maxPooledInk * 1.4) continue;
    if (item.size / Math.min(width, height) > 0.1) continue;
    let styled = styledAlpha(corpus, item, r);
    const isVertical = r() < rotateShare;
    if (isVertical) styled = rotated(styled, r() < 0.5);
    else if (r() < 0.12) styled = tilted(styled, item, (r() < 0.5 ? -1 : 1) * (2 + r() * 23));
    const position = ["edge", "edge", "background", "anatomy", "anatomy", "random"][Math.floor(r() * 6)];
    const at = placeLine(position, st, frame, styled.w, styled.h, r);
    if (!at) continue;
    const margin = Math.ceil(item.size * 0.5);
    const clash = taken.some((b) => at.x - margin < b.x + b.w && b.x - margin < at.x + styled.w && at.y - margin < b.y + b.h && b.y - margin < at.y + styled.h);
    if (clash) continue;
    taken.push({ x: at.x, y: at.y, w: styled.w, h: styled.h });
    const isDark = r() < 0.15;
    const withBox = r() < 0.1;
    const { value: brightValue } = lineValue(st, tech, r);
    const textValue = isDark ? st.min : brightValue;
    if (withBox) {
      const boxValue = isDark ? Math.max(st.max, brightValue) : st.min;
      for (let y = at.y; y < at.y + styled.h; y++) for (let x = at.x; x < at.x + styled.w; x++) { const i = (y * width + x) * spp; for (let s = 0; s < Math.min(spp, 3); s++) px[i + s] = boxValue; }
    }
    for (let y = 0; y < styled.h; y++) for (let x = 0; x < styled.w; x++) {
      const alpha = styled.a[y * styled.w + x] / 255;
      if (alpha <= 0) continue;
      const i = ((at.y + y) * width + at.x + x) * spp;
      for (let s = 0; s < Math.min(spp, 3); s++) px[i + s] = px[i + s] * (1 - alpha) + textValue * alpha;
    }
    lines.push({ item, styled, at, isDark, position, withBox, isVertical });
  }
  return { frame: { ...frame, pixels: px }, lines };
}

function jpegRoundTrip(frame, quality) {
  const { width, height, samplesPerPixel: spp, pixels } = frame;
  const rgba = new Uint8Array(width * height * 4);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < width * height; i++) { const v = pixels[i * spp]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const scale = 255 / Math.max(hi - lo, 1);
  for (let i = 0; i < width * height; i++) {
    const a = i * spp;
    rgba[i * 4] = (pixels[a] - lo) * scale;
    rgba[i * 4 + 1] = (pixels[spp === 3 ? a + 1 : a] - lo) * scale;
    rgba[i * 4 + 2] = (pixels[spp === 3 ? a + 2 : a] - lo) * scale;
    rgba[i * 4 + 3] = 255;
  }
  const out = jpeg.decode(jpeg.encode({ data: rgba, width, height }, quality).data, { useTArray: true, formatAsRGBA: false, maxMemoryUsageInMB: 4096, maxResolutionInMP: 200 });
  const result = new Float32Array(width * height * spp);
  for (let i = 0; i < width * height; i++) for (let s = 0; s < spp; s++) result[i * spp + s] = out.data[i * 3 + Math.min(s, 2)] / scale + lo;
  return { ...frame, pixels: result };
}

function softened(frame, r, strength) {
  const { width, height, samplesPerPixel: spp, pixels } = frame;
  const out = new Float32Array(pixels.length);
  for (let s = 0; s < spp; s++) {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const at = (y * width + x) * spp + s;
      const left = x > 0 ? at - spp : at, right = x < width - 1 ? at + spp : at, up = y > 0 ? at - width * spp : at, down = y < height - 1 ? at + width * spp : at;
      out[at] = (pixels[at] * strength + pixels[left] + pixels[right] + pixels[up] + pixels[down]) / (strength + 4);
    }
  }
  return { ...frame, pixels: out };
}

function withNoise(frame, r, amount) {
  const out = new Float32Array(frame.pixels.length);
  for (let i = 0; i < out.length; i++) out[i] = frame.pixels[i] + (r() + r() + r() - 1.5) * amount;
  return { ...frame, pixels: out };
}

// What storage and transfer do to a whole frame.
export function degraded(frame, tech, r) {
  const u = r();
  if (u < 0.45) return { frame, lossy: 0 };
  if (frame.width * frame.height > 9e6 && u < 0.8) return { frame: softened(frame, r, 4), lossy: 1 };
  if (u < 0.65) {
    const st = frameStats(frame);
    const amount = (st.max - st.min) * (0.004 + r() * 0.02);
    return { frame: withNoise(softened(frame, r, 2 + Math.floor(r() * 4) * 2), r, amount), lossy: 1 };
  }
  if (u < 0.8) return { frame: softened(frame, r, 3 + Math.floor(r() * 3) * 2), lossy: 2 };
  return { frame: jpegRoundTrip(frame, 30 + Math.floor(r() * 65)), lossy: 3 };
}

const BARS = new Set("Il1|!ij.,:;'`-_^/\\()[]{}~\" ");
export const isBar = (ch) => BARS.has(ch);

// Which glyph of which line each pooled pixel is ink of; 0 for none. Ink is where alpha passes a fifth.
export function inkMap(lines, wantDark, factor, width, height) {
  const out = new Int32Array(width * height);
  const glyphInk = new Map();
  lines.forEach((line, lineIndex) => {
    if (line.isDark !== wantDark) return;
    const { styled, at, item } = line;
    const { a, w, h, scale, ids } = styled;
    const glyphAt = glyphColumns(item, scale, w);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const glyph = ids ? ids[y * w + x] : glyphAt[x];
      if (a[y * w + x] < 51 || glyph < 0) continue;
      const px = Math.floor((at.x + x) / factor), py = Math.floor((at.y + y) / factor);
      if (px >= width || py >= height) continue;
      const id = lineIndex * 256 + glyph + 1;
      const offset = py * width + px;
      if (out[offset] !== id) {
        if (out[offset] === 0) glyphInk.set(id, (glyphInk.get(id) ?? 0) + 1);
        out[offset] = id;
      }
    }
  });
  return { map: out, glyphInk };
}

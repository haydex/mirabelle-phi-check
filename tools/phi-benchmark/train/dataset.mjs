// Loads numeric shape records for training and evaluation. Nothing here prints.
import fs from "node:fs";
export const RECORD = 32 + 3 * 192;
const CHANNEL = { cover: 0, half: 1, soft: 2 };
export const EXTRAS = 5;

// Extra inputs beside the cells: aspect, size, fill, whether it's a part cut from a wider shape, ink's share of cells.
export function extrasOf(w, h, area, kind, out, at) {
  out[at] = Math.max(-2, Math.min(2, Math.log2(w / h))) / 2;
  out[at + 1] = Math.max(-1.5, Math.min(2, Math.log2(h / 12))) / 2;
  out[at + 2] = area / (w * h);
  out[at + 3] = kind === 1 ? 1 : 0;
  out[at + 4] = h < 8 ? 1 : 0;
}

export function loadRecords(files, keep, channels) {
  const parts = [];
  let total = 0;
  for (const file of files) {
    const buf = fs.readFileSync(file);
    const n = Math.floor(buf.length / RECORD);
    const head = new Int16Array(buf.buffer, buf.byteOffset, (n * RECORD) / 2);
    const chosen = [];
    for (let i = 0; i < n; i += 1) {
      const h = (i * RECORD) / 2;
      const meta = { label: head[h], kind: head[h + 1], w: head[h + 2], hh: head[h + 3], area: head[h + 4], peak: head[h + 5], surround: head[h + 6], level: head[h + 7], polarity: head[h + 8], modality: head[h + 9], series: head[h + 10], split: head[h + 11], lossy: head[h + 12], hasNeighbour: head[h + 13], nFull: head[h + 14], charCode: head[h + 15] };
      if (keep(meta, i)) chosen.push(i);
    }
    parts.push({ buf, head, chosen });
    total += chosen.length;
  }
  const dim = channels.length * 192;
  const x = new Uint8Array(total * dim);
  const extras = new Float32Array(total * EXTRAS);
  const label = new Uint8Array(total), hh = new Int16Array(total), kind = new Uint8Array(total), series = new Int16Array(total), modality = new Uint8Array(total), lossy = new Uint8Array(total), linked = new Uint8Array(total), level = new Uint8Array(total), charCode = new Int16Array(total), weight = new Float32Array(total);
  let at = 0;
  for (const { buf, head, chosen } of parts) {
    for (const i of chosen) {
      const start = i * RECORD;
      channels.forEach((name, c) => {
        const from = start + 32 + CHANNEL[name] * 192;
        x.set(buf.subarray(from, from + 192), at * dim + c * 192);
      });
      const h = start / 2;
      extrasOf(head[h + 2], head[h + 3], head[h + 4], head[h + 1], extras, at * EXTRAS);
      label[at] = head[h]; kind[at] = head[h + 1]; hh[at] = head[h + 3]; series[at] = head[h + 10]; modality[at] = head[h + 9]; lossy[at] = head[h + 12]; linked[at] = head[h + 13]; level[at] = head[h + 7]; charCode[at] = head[h + 15];
      at += 1;
    }
  }
  return { n: total, dim, x, extras, label, hh, kind, series, modality, lossy, linked, level, charCode, weight };
}

export function concat(a, b) {
  const merge = (name, ctor) => { const out = new ctor(a[name].length + b[name].length); out.set(a[name]); out.set(b[name], a[name].length); return out; };
  return { n: a.n + b.n, dim: a.dim, x: merge("x", Uint8Array), extras: merge("extras", Float32Array), label: merge("label", Uint8Array), hh: merge("hh", Int16Array), kind: merge("kind", Uint8Array), series: merge("series", Int16Array), modality: merge("modality", Uint8Array), lossy: merge("lossy", Uint8Array), linked: merge("linked", Uint8Array), level: merge("level", Uint8Array), charCode: merge("charCode", Int16Array), weight: merge("weight", Float32Array) };
}

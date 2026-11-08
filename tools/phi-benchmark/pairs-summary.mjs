// Summary of the twin comparison. Numbers and tag numbers only: how pixels are stored is told in kinds, not values.
import fs from "node:fs";
const UNCOMPRESSED = new Set(["1.2.840.10008.1.2", "1.2.840.10008.1.2.1", "1.2.840.10008.1.2.2", "1.2.840.10008.1.2.1.99"]);
const storageKind = (ts) => (UNCOMPRESSED.has(ts) ? "uncompressed" : ts === "1.2.840.10008.1.2.5" ? "rle" : String(ts).startsWith("1.2.840.10008.1.2.4.") ? "jpeg-family" : "other");
const colourKind = (photometric) => (String(photometric).startsWith("MONOCHROME") ? "grey" : "colour");
const pairs = JSON.parse(fs.readFileSync(process.argv[2]));
const by = {};
for (const p of pairs) {
  const m = by[p.modality] ??= { files: 0, painted: 0, boxes: 0, shares: [], heights: [], ts: {}, photo: {}, sizes: {}, frames: 0, mismatch: 0 };
  m.files++;
  m.ts[storageKind(p.ts)] = (m.ts[storageKind(p.ts)] ?? 0) + 1;
  m.photo[colourKind(p.photometric)] = (m.photo[colourKind(p.photometric)] ?? 0) + 1;
  m.sizes[`${p.cols}x${p.rows}`] = (m.sizes[`${p.cols}x${p.rows}`] ?? 0) + 1;
  if (p.frames > 1) m.frames++;
  if (p.pixel?.mismatch) m.mismatch++;
  if (p.pixel?.boxes?.length) { m.painted++; m.boxes += p.pixel.boxes.length; m.shares.push(p.pixel.share); for (const b of p.pixel.boxes) m.heights.push(b.height); }
}
const q = (a, f) => { if (!a.length) return "-"; const s = [...a].sort((x, y) => x - y); return s[Math.floor(f * (s.length - 1))]; };
const top = (o, n = 3) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k}:${v}`).join(" ");
for (const [k, m] of Object.entries(by)) {
  console.log(`${k.padEnd(3)} files ${String(m.files).padStart(5)} multiframe ${String(m.frames).padStart(3)} painted ${String(m.painted).padStart(4)} boxes ${String(m.boxes).padStart(4)} changedShare p50 ${Number(q(m.shares, 0.5) === "-" ? 0 : q(m.shares, 0.5)).toFixed(4)} height p10/p50/p90 ${q(m.heights, 0.1)}/${q(m.heights, 0.5)}/${q(m.heights, 0.9)} mismatch ${m.mismatch}`);
  console.log(`    ts ${top(m.ts)} | ${top(m.photo)} | ${top(m.sizes, 2)}`);
}
// Which tags the curators changed or removed, across files.
const tags = {};
for (const p of pairs) for (const t of p.tags) { const key = t.tag.split(".").at(-1); const e = tags[key] ??= { files: 0, vr: t.vr, nested: 0 }; e.files++; if (t.tag.includes(".")) e.nested++; }
const rows = Object.entries(tags).sort((a, b) => b[1].files - a[1].files);
console.log(`distinct tags changed by curation: ${rows.length}`);
console.log(rows.slice(0, 40).map(([t, e]) => `${t.slice(1)}${e.vr ? `(${e.vr})` : ""}:${e.files}`).join(" "));

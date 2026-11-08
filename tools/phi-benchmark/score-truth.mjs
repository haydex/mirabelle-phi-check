// How well a detector's boxes cover the regions the curators painted out. Numbers only.
// usage: node score-truth.mjs <pairs.json> <results.json> [-v]
import fs from "node:fs";
const pairs = JSON.parse(fs.readFileSync(process.argv[2]));
const results = new Map(JSON.parse(fs.readFileSync(process.argv[3])).map((r) => [r.file, r]));
const verbose = process.argv.includes("-v");
const by = {};
const overlapShare = (t, b) => { const w = Math.min(t.x + t.width, b.x + b.width) - Math.max(t.x, b.x), h = Math.min(t.y + t.height, b.y + b.height) - Math.max(t.y, b.y); return w > 0 && h > 0 ? (w * h) / (t.width * t.height) : 0; };
const rows = [];
for (const p of pairs) {
  if (!p.pixel?.boxes?.length) continue;
  const r = results.get(p.file);
  if (!r) continue;
  const m = by[p.modality] ??= { images: 0, imagesHit: 0, regions: 0, regionsHit: 0, smallMissed: 0, boxes: 0, extra: 0 };
  m.images++;
  const found = r.frames[0]?.boxes ?? [];
  const truth = p.pixel.boxes.filter((b) => b.cells >= 2);
  let any = false;
  for (const t of truth) {
    m.regions++;
    const covered = found.some((b) => overlapShare(t, b) > 0.1);
    if (covered) { m.regionsHit++; any = true; }
    if (verbose) rows.push(`${p.modality} ${p.cols}x${p.rows} region ${t.x},${t.y} ${t.width}x${t.height} ${covered ? "HIT" : "miss"} ${String(p.photometric).startsWith("MONOCHROME") ? "grey" : "colour"}`);
  }
  if (any) m.imagesHit++;
  m.boxes += found.length;
  m.extra += found.filter((b) => !truth.some((t) => overlapShare(t, b) > 0 || overlapShare(b, t) > 0)).length;
}
console.log("mod  images hit   regions hit   boxes outsideTruth");
for (const [k, m] of Object.entries(by)) console.log(k.padEnd(4), String(m.images).padStart(6), String(m.imagesHit).padStart(4), String(m.regions).padStart(8), String(m.regionsHit).padStart(5), String(m.boxes).padStart(6), String(m.extra).padStart(6));
if (verbose) console.log(rows.join("\n"));

// Counts from a flattened-view run. usage: node view3d/flat-report.mjs results/view3d-<name>.flat.json [minScore]
import fs from "node:fs";
const [file, minScoreArg = "0.8"] = process.argv.slice(2);
const MIN = Number(minScoreArg);
const rows = JSON.parse(fs.readFileSync(file)).filter((r) => r.views);
const mods = ["CT", "MR", "PT"];
const q = (values, p) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.min(Math.floor(p * s.length), s.length - 1)] : null; };
console.log(`--- false hits at score >= ${MIN} (every hit on these volumes is false)`);
console.log("mod  series  withHit  hits  hits/series  >=.9   front side top  | allBoxes  ms/view(median,max)");
for (const mod of mods) {
  const set = rows.filter((r) => r.mod === mod);
  const hits = set.flatMap((r) => r.views.flatMap((v) => v.boxes.filter((b) => b.score >= MIN).map((b) => ({ ...b, view: v.key }))));
  const withHit = set.filter((r) => r.views.some((v) => v.boxes.some((b) => b.score >= MIN))).length;
  const by = (k) => hits.filter((h) => h.view === k).length;
  const ms = set.flatMap((r) => r.views.map((v) => v.ms));
  console.log(mod.padEnd(4), String(set.length).padStart(6), String(withHit).padStart(8), String(hits.length).padStart(5), ((hits.length / Math.max(set.length, 1)).toFixed(2)).padStart(12), String(hits.filter((h) => h.score >= 0.9).length).padStart(5), String(by("front")).padStart(7), String(by("side")).padStart(4), String(by("top")).padStart(3), " |", String(set.flatMap((r) => r.views.flatMap((v) => v.boxes)).length).padStart(8), `  ${q(ms, 0.5)},${q(ms, 1)}`);
}
console.log("--- by modality and row stretch");
const stretches = {};
for (const r of rows) for (const v of r.views) { if (v.key === "top") continue; const k = `${r.mod} stretch ${v.stretch}`; const e = stretches[k] ??= { views: 0, hits: 0 }; e.views += 1; e.hits += v.boxes.filter((b) => b.score >= MIN).length; }
for (const [k, e] of Object.entries(stretches).sort()) console.log(`${k}: side/front views ${e.views}, hits ${e.hits}`);
console.log("--- features of hits (10%, 50%, 90%)");
const hits = rows.flatMap((r) => r.views.flatMap((v) => v.boxes.filter((b) => b.score >= MIN).map((b) => ({ ...b, view: v.key, stretch: v.stretch, mod: r.mod }))));
for (const key of ["score", "characters", "shapeCount", "complexity", "lines", "boxRows", "p90p10", "p90p10Mm", "within1", "within2", "within4", "within5Mm"]) {
  const vals = hits.map((h) => h[key]).filter((v) => v != null);
  console.log(`${key.padEnd(12)} ${q(vals, 0.1)}, ${q(vals, 0.5)}, ${q(vals, 0.9)}`);
}
console.log(`isDrawn ${hits.filter((h) => h.isDrawn).length}/${hits.length}, onAnatomy ${hits.filter((h) => h.onAnatomy).length}/${hits.length}`);
console.log("--- hits per series, per view");
for (const r of rows) {
  const counts = r.views.map((v) => `${v.key[0]}${v.boxes.filter((b) => b.score >= MIN).length}`).join(" ");
  if (r.views.some((v) => v.boxes.some((b) => b.score >= MIN))) console.log(`${r.series} ${r.slices} slices stretch ${r.views[0].stretch}: ${counts}`);
}

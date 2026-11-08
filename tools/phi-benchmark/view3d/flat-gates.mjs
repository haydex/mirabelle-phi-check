// What each gate on the flattened views would flag and find. Numbers only.
// usage: node view3d/flat-gates.mjs results/view3d-<name>.flat.json
import fs from "node:fs";
const [file] = process.argv.slice(2);
const rows = JSON.parse(fs.readFileSync(file)).filter((r) => r.views);
const trials = rows.flatMap((r) => (r.trials ?? []).filter((t) => !t.skipped).map((t) => ({ ...t, mod: r.mod, series: r.series })));
const GATES = [
  ["slice mode, >=.8", "boxes", (b) => b.score >= 0.8],
  ["now: slice mode, >=.7 (phiScanner)", "boxes", (b) => b.score >= 0.7],
  ["slice mode, >=.6", "boxes", (b) => b.score >= 0.6],
  ["rendered mode, >=.8", "boxesR", (b) => b.score >= 0.8],
  ["rendered mode, >=.7", "boxesR", (b) => b.score >= 0.7],
  ["rendered mode, >=.6", "boxesR", (b) => b.score >= 0.6],
  ["rendered >=.6, slab1>=.5", "boxesR", (b) => b.score >= 0.6 && b.slab1 >= 0.5],
  ["rendered >=.6, slab1>=.6", "boxesR", (b) => b.score >= 0.6 && b.slab1 >= 0.6],
  ["rendered >=.6, slab1>=.7", "boxesR", (b) => b.score >= 0.6 && b.slab1 >= 0.7],
  ["rendered >=.6, slab2>=.6", "boxesR", (b) => b.score >= 0.6 && b.slab2 >= 0.6],
  ["rendered >=.6, slab2>=.7", "boxesR", (b) => b.score >= 0.6 && b.slab2 >= 0.7],
  ["rendered >=.6, plane2>=.6", "boxesR", (b) => b.score >= 0.6 && b.planeShare2 >= 0.6],
  ["rendered >=.6, plane2>=.7", "boxesR", (b) => b.score >= 0.6 && b.planeShare2 >= 0.7],
  ["rendered >=.7, slab1>=.5", "boxesR", (b) => b.score >= 0.7 && b.slab1 >= 0.5],
  ["rendered >=.7, slab1>=.6", "boxesR", (b) => b.score >= 0.7 && b.slab1 >= 0.6],
  ["rendered >=.7, plane2>=.6", "boxesR", (b) => b.score >= 0.7 && b.planeShare2 >= 0.6],
  ["slice >=.6, shapes>=2", "boxes", (b) => b.score >= 0.6 && b.shapeCount >= 2],
  ["slice >=.6, shapes>=3", "boxes", (b) => b.score >= 0.6 && b.shapeCount >= 3],
  ["rendered >=.8, shapes>=2", "boxesR", (b) => b.score >= 0.8 && b.shapeCount >= 2],
  ["rendered >=.7, shapes>=2", "boxesR", (b) => b.score >= 0.7 && b.shapeCount >= 2],
  ["rendered >=.7, shapes>=3", "boxesR", (b) => b.score >= 0.7 && b.shapeCount >= 3],
  ["rendered >=.6, shapes>=2", "boxesR", (b) => b.score >= 0.6 && b.shapeCount >= 2],
  ["rendered >=.6, shapes>=3", "boxesR", (b) => b.score >= 0.6 && b.shapeCount >= 3],
  ["rendered >=.6, shapes>=4", "boxesR", (b) => b.score >= 0.6 && b.shapeCount >= 4],
  ["rendered >=.6, shapes>=3, slab1>=.5", "boxesR", (b) => b.score >= 0.6 && b.shapeCount >= 3 && b.slab1 >= 0.5],
];
const pct = (a, b) => (b ? `${a}/${b} ${Math.round((100 * a) / b)}%` : "-");
const SUBSETS = [
  ["exact flat", (t) => t.quality === "exact" && t.shape === "flat"],
  ["soft flat", (t) => t.quality === "soft" && t.shape === "flat"],
  ["exact skin", (t) => t.shape === "skin"],
];
const inScope = (t) => t.labelRows >= 8 && t.kind !== "short" && t.value !== "mid";
console.log("recall counts: labels >=8 real rows tall, long or medium, value top or p99.9");
for (const [name, key, gate] of GATES) {
  const fp = ["CT", "MR", "PT"].map((mod) => {
    const set = rows.filter((r) => r.mod === mod);
    const hits = set.flatMap((r) => r.views.flatMap((v) => (v[key] ?? []).filter(gate)));
    const withHit = set.filter((r) => r.views.some((v) => (v[key] ?? []).some(gate))).length;
    return `${mod} ${hits.length}(${withHit}/${set.length})`;
  }).join(" ");
  const boxKey = key === "boxes" ? "box" : "boxR";
  const rec = SUBSETS.map(([label, keep]) => {
    const set = trials.filter((t) => inScope(t) && keep(t));
    const hit = set.filter((t) => t[boxKey] && gate(t[boxKey])).length;
    const byMod = ["CT", "MR", "PT"].map((mod) => { const m = set.filter((t) => t.mod === mod); return `${mod} ${Math.round((100 * m.filter((t) => t[boxKey] && gate(t[boxKey])).length) / Math.max(m.length, 1))}`; }).join(" ");
    return `${label} ${pct(hit, set.length)} (${byMod})`;
  }).join(" | ");
  console.log(`${name.padEnd(30)} false: ${fp}  || ${rec}`);
}
const rowsBin = (n) => (n < 5 ? "3-4" : n < 8 ? "5-7" : n < 12 ? "8-11" : n < 20 ? "12-19" : ">=20");
const showBins = (label, key, gate, keep) => {
  const t = {};
  for (const tr of trials.filter((x) => x.kind !== "short" && x.value !== "mid" && keep(x))) { const k = `${tr.mod} ${rowsBin(tr.labelRows)}`; const e = (t[k] ??= { n: 0, hit: 0 }); e.n += 1; if (tr[key] && gate(tr[key])) e.hit += 1; }
  console.log(`${label}: ${Object.entries(t).sort().map(([k, e]) => `${k} ${e.hit}/${e.n} ${Math.round((100 * e.hit) / e.n)}%`).join("  ")}`);
};
console.log("\n--- by real rows tall, long or medium, value top or p99.9");
showBins("now, exact flat", "box", (b) => b.score >= 0.7, (t) => t.quality === "exact" && t.shape === "flat");
showBins("now, soft flat", "box", (b) => b.score >= 0.7, (t) => t.quality === "soft" && t.shape === "flat");
showBins("rendered >=.6 shapes>=3, exact flat", "boxR", (b) => b.score >= 0.6 && b.shapeCount >= 3, (t) => t.quality === "exact" && t.shape === "flat");
showBins("rendered >=.6 shapes>=3, soft flat", "boxR", (b) => b.score >= 0.6 && b.shapeCount >= 3, (t) => t.quality === "soft" && t.shape === "flat");
const q = (values, p) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.min(Math.floor(p * s.length), s.length - 1)] : null; };
const fpBoxes = rows.flatMap((r) => r.views.flatMap((v) => (v.boxesR ?? []).map((b) => ({ ...b, view: v.key, mod: r.mod }))));
const tpOf = (keep) => trials.filter((t) => t.boxR && inScope(t) && keep(t)).map((t) => t.boxR);
console.log(`\n--- rendered-mode boxes on text-free views (all false): ${fpBoxes.length}; by view front ${fpBoxes.filter((b) => b.view === "front").length} side ${fpBoxes.filter((b) => b.view === "side").length} top ${fpBoxes.filter((b) => b.view === "top").length}; per modality CT ${fpBoxes.filter((b) => b.mod === "CT").length} MR ${fpBoxes.filter((b) => b.mod === "MR").length} PT ${fpBoxes.filter((b) => b.mod === "PT").length}`);
console.log("feature: false boxes vs exact flat vs soft flat vs skin (10%, 50%, 90%)");
for (const key of ["score", "characters", "shapeCount", "complexity", "slab1", "slab2", "slabMm3", "planeShare2", "tilt", "smooth", "within2", "p90p10Mm"]) {
  const fmt = (set) => { const v = set.map((b) => b[key]).filter((x) => x != null); return `${q(v, 0.1)}, ${q(v, 0.5)}, ${q(v, 0.9)}`; };
  console.log(`${key.padEnd(12)} false ${fmt(fpBoxes)} | exact ${fmt(tpOf(SUBSETS[0][1]))} | soft ${fmt(tpOf(SUBSETS[1][1]))} | skin ${fmt(tpOf(SUBSETS[2][1]))}`);
}

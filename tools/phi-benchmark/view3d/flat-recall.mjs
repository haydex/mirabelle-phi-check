// Recall from a flattened-view run with painted labels. Numbers only.
// usage: node view3d/flat-recall.mjs results/view3d-<name>.flat.json [minScore]
import fs from "node:fs";
const [file, minScoreArg = "0.8"] = process.argv.slice(2);
const MIN = Number(minScoreArg);
const rows = JSON.parse(fs.readFileSync(file)).filter((r) => r.trials);
const trials = rows.flatMap((r) => r.trials.map((t) => ({ ...t, mod: r.mod, series: r.series })));
const run = trials.filter((t) => !t.skipped);
const skipped = {};
for (const t of trials.filter((t) => t.skipped)) { const k = `${t.mod} ${t.skipped}`; skipped[k] = (skipped[k] ?? 0) + 1; }
console.log(`trials run ${run.length}; not run ${JSON.stringify(skipped)}`);
const found = (t) => t.box && t.box.score >= MIN;
const rowsBin = (n) => (n < 5 ? "3-4" : n < 8 ? "5-7" : n < 12 ? "8-11" : n < 20 ? "12-19" : ">=20");
const table = (title, set, keyOf) => {
  const t = {};
  for (const r of set) { const k = keyOf(r); const e = t[k] ??= { n: 0, hit: 0, any: 0 }; e.n++; if (found(r)) e.hit++; if (r.box) e.any++; }
  console.log(`${title}: ${Object.entries(t).sort().map(([k, e]) => `${k} ${e.hit}/${e.n} ${Math.round((100 * e.hit) / e.n)}%`).join("  ")}`);
};
const resolved = run.filter((t) => t.labelRows >= 8);
console.log(`--- found at score >= ${MIN}`);
table("all, by modality", run, (t) => t.mod);
table("all, by real rows tall", run, (t) => rowsBin(t.labelRows));
table(">=8 rows, by modality", resolved, (t) => t.mod);
table(">=8 rows, by kind", resolved, (t) => t.kind);
table(">=8 rows, by position", resolved, (t) => t.position);
table(">=8 rows, by value", resolved, (t) => t.value);
table(">=8 rows, by quality and shape", resolved, (t) => `${t.quality}/${t.shape}`);
table(">=8 rows, modality x position", resolved, (t) => `${t.mod}/${t.position}`);
table(">=8 rows, modality x value", resolved, (t) => `${t.mod}/${t.value}`);
table(">=8 rows, position x value", resolved, (t) => `${t.position}/${t.value}`);
table(">=8 rows, exact flat, top value, long or medium", resolved.filter((t) => t.quality === "exact" && t.shape === "flat" && t.value === "top" && t.kind !== "short"), (t) => `${t.mod}/${t.position}`);
const easy = run.filter((t) => t.labelRows >= 12 && t.quality === "exact" && t.shape === "flat" && t.value === "top" && t.kind !== "short" && t.position === "clear");
table("easiest: >=12 rows, long/medium, exact, top value, clear of the patient", easy, (t) => t.mod);
const over = run.filter((t) => t.labelRows >= 12 && t.quality === "exact" && t.shape === "flat" && t.value === "top" && t.kind !== "short" && t.position === "over");
table("same but over the patient", over, (t) => t.mod);
const anyBox = run.filter((t) => t.box);
const q = (values, p) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.min(Math.floor(p * s.length), s.length - 1)] : null; };
console.log(`--- features of the box found on labels, at any score: ${anyBox.length} of ${run.length} (10%, 50%, 90%)`);
for (const key of ["score", "characters", "shapeCount", "complexity", "lines", "boxRows", "p90p10", "p90p10Mm", "within1", "within2", "within4", "within5Mm"]) {
  const line = ["flat", "skin"].map((shape) => { const vals = anyBox.filter((t) => t.shape === shape).map((t) => t.box[key]).filter((v) => v != null); return `${shape}: ${q(vals, 0.1)}, ${q(vals, 0.5)}, ${q(vals, 0.9)}`; }).join("   ");
  console.log(`${key.padEnd(12)} ${line}`);
}
console.log(`isDrawn ${anyBox.filter((t) => t.box.isDrawn).length}/${anyBox.length}, onAnatomy ${anyBox.filter((t) => t.box.onAnatomy).length}/${anyBox.length}`);
console.log(`other boxes in a painted picture, not touching the label: ${run.reduce((a, t) => a + (t.othersAway ?? 0), 0)} at >=.8 in slice mode, ${run.reduce((a, t) => a + (t.othersAwayR ?? 0), 0)} at >=.6 shapes>=3 in rendered mode, in ${run.length} trials`);

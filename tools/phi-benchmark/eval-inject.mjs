// Text found on real slices. usage: node eval-inject.mjs <dataRoot> <collection> <detector.js> <name> [workers] [framesPerModality] [trials]
import { Worker } from "node:worker_threads";
import fs from "node:fs";
import path from "node:path";
import { walkDicom } from "./dicomio.mjs";
const [root, collection, detectorSrc, name, workersArg = "6", perModalityArg = "120", trialsArg = "18"] = process.argv.slice(2);
const copy = path.resolve(`results/${name}.detector.mjs`);
fs.copyFileSync(detectorSrc, copy);
const base = path.join(root, collection);
const seriesByMod = {};
for (const s of fs.readdirSync(base)) { const m = s.split("-")[0]; (seriesByMod[m] ??= []).push(s); }
const jobs = [];
for (const [m, series] of Object.entries(seriesByMod)) {
  const files = [];
  // Spread across series, a few slices from each, evenly through it.
  for (const s of series) { const fs_ = walkDicom(path.join(base, s)); const take = Math.min(fs_.length, Math.max(1, Math.ceil(Number(perModalityArg) / series.length))); for (let i = 0; i < take; i++) files.push(path.relative(root, fs_[Math.floor(((i + 0.5) * fs_.length) / take)])); }
  files.slice(0, Number(perModalityArg)).forEach((file) => jobs.push({ modality: m, file }));
}
const rows = [];
let next = 0, finished = 0;
await new Promise((resolve) => {
  const pool = Array.from({ length: Number(workersArg) }, () => {
    const w = new Worker(new URL("./inject-worker.mjs", import.meta.url), { workerData: { detector: copy, root }, resourceLimits: { maxOldGenerationSizeMb: 8192 } });
    const feed = () => { if (next < jobs.length) { const id = next++; w.postMessage({ id, file: jobs[id].file, trials: Number(trialsArg) }); } else { w.terminate(); if (++finished === pool.length) resolve(); } };
    w.on("message", (r) => { for (const row of r.rows) rows.push({ modality: jobs[r.id].modality, ...row }); feed(); });
    w.on("error", (e) => { console.log("worker error", e.constructor.name); feed(); });
    w.once("online", feed);
    return w;
  });
});
fs.writeFileSync(`results/${name}.inject.json`, JSON.stringify(rows));
const table = (title, keyOf) => {
  const t = {};
  for (const r of rows) { const k = keyOf(r); const e = t[k] ??= { n: 0, hit: 0 }; e.n++; if (r.hit) e.hit++; }
  console.log(`${title}: ${Object.entries(t).sort().map(([k, e]) => `${k} ${e.hit}/${e.n} ${Math.round((100 * e.hit) / e.n)}%`).join("  ")}`);
};
console.log(`trials ${rows.length}, found ${rows.filter((r) => r.hit).length} (${Math.round((100 * rows.filter((r) => r.hit).length) / Math.max(rows.length, 1))}%)`);
table("modality", (r) => r.modality); table("position", (r) => r.position); table("value", (r) => r.value); table("quality", (r) => r.quality); table("kind", (r) => r.kind); table("aliased", (r) => String(r.aliased));
table("position×quality", (r) => `${r.position}/${r.quality}`);
table("inkH", (r) => (r.inkH < 10 ? "<10" : r.inkH < 16 ? "10-15" : r.inkH < 32 ? "16-31" : ">=32"));

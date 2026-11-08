// Collects labelled shapes as numeric records. Prints counts only.
// usage: node collect.mjs neg <out> <perSeries> <capLinked> <capLone> [mods]
//        node collect.mjs pos <out> <corpusPrefix> <splitWanted> <framesPerModJson> [seedOffset]
import { Worker } from "node:worker_threads";
import fs from "node:fs";
import path from "node:path";
import { walkDicom } from "../dicomio.mjs";
import { hash } from "./paint.mjs";
const ROOT = "../data";
const COLLECTION = "MIDI-B-Curated-Validation";
const MODS = ["CT", "MR", "PT", "US", "DX", "CR", "MG"];
export const splitOf = (series) => { const h = hash(series) % 5; return h <= 2 ? 0 : h === 3 ? 1 : 2; };
const [mode, out, ...args] = process.argv.slice(2);
const seriesAll = fs.readdirSync(path.join(ROOT, COLLECTION)).filter((s) => MODS.includes(s.split("-")[0])).sort();
const seriesIndex = new Map(seriesAll.map((s, i) => [s, i]));
const jobs = [];
let hardModel = null;
const evenly = (list, n) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / n)]));
const relative = (f) => path.relative(ROOT, f);
if (mode === "hard") {
  const [perSeries, modelPath, modsArg = "CT,MR,PT"] = args;
  hardModel = modelPath;
  for (const s of seriesAll) {
    const m = s.split("-")[0];
    if (!modsArg.split(",").includes(m) || splitOf(s) !== 0) continue;
    for (const f of evenly(walkDicom(path.join(ROOT, COLLECTION, s)), Number(perSeries))) jobs.push({ file: relative(f), hard: true, modality: MODS.indexOf(m), series: seriesIndex.get(s), split: splitOf(s), seed: 1 });
  }
} else if (mode === "neg") {
  const [perSeries, capLinked, capLone, modsArg = "CT,MR,PT"] = args;
  for (const s of seriesAll) {
    const m = s.split("-")[0];
    if (!modsArg.split(",").includes(m)) continue;
    for (const f of evenly(walkDicom(path.join(ROOT, COLLECTION, s)), Number(perSeries))) jobs.push({ file: relative(f), positive: false, modality: MODS.indexOf(m), series: seriesIndex.get(s), split: splitOf(s), seed: 1, capLinked: Number(capLinked), capLone: Number(capLone) });
  }
} else {
  const [corpusPrefix, splitWanted, framesJson, seedOffset = "0"] = args;
  const frames = JSON.parse(framesJson);
  for (const m of Object.keys(frames)) {
    const series = seriesAll.filter((s) => s.startsWith(`${m}-`) && String(splitOf(s)) === splitWanted);
    const perSeries = Math.ceil(frames[m] / Math.max(series.length, 1));
    const files = series.flatMap((s) => evenly(walkDicom(path.join(ROOT, COLLECTION, s)), perSeries).map((f) => ({ f, s })));
    for (let i = 0; i < frames[m]; i += 1) {
      const pickFrom = files[i % files.length];
      jobs.push({ file: relative(pickFrom.f), positive: true, modality: MODS.indexOf(m), series: seriesIndex.get(pickFrom.s), split: Number(splitWanted), seed: i + Number(seedOffset) });
    }
  }
}
// Shuffle so workers don't all hit the big frames together.
let seed = 99; const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
for (let i = jobs.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); [jobs[i], jobs[j]] = [jobs[j], jobs[i]]; }
const workers = Number(process.env.WORKERS ?? 3);
let next = 0, finished = 0, errors = 0;
const written = new Array(workers).fill(0);
await new Promise((resolve) => {
  for (let k = 0; k < workers; k += 1) {
    const w = new Worker(new URL("./collect-worker.mjs", import.meta.url), { workerData: { outPath: `${out}.${k}.bin`, root: ROOT, corpusPrefix: mode === "pos" ? args[0] : null, modelPath: hardModel }, resourceLimits: { maxOldGenerationSizeMb: 6000 } });
    const feed = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else w.terminate().then(() => { if (++finished === workers) resolve(); }); };
    w.on("message", (m) => { written[k] = m.written; if (m.error) errors += 1; if (next % 500 === 0) console.log(`${next}/${jobs.length} records ${written.reduce((a, b) => a + b, 0)}`); feed(); });
    w.on("error", (e) => { console.log("worker error", e.constructor.name); errors += 1; });
    w.once("online", feed);
  }
});
console.log(`jobs ${jobs.length} records ${written.reduce((a, b) => a + b, 0)} errors ${errors}`);

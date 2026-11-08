// Line-level measurements for clean CT, MR, PT frames and for painted frames. Prints counts only.
// usage: node lines-collect.mjs <model.json> <outPrefix> <perSeriesNeg> <framesJsonPos> [corpusPrefix] [posSplit]
import { Worker } from "node:worker_threads";
import fs from "node:fs";
import path from "node:path";
import { walkDicom } from "../dicomio.mjs";
import { hash } from "./paint.mjs";
const ROOT = "../data", COLLECTION = "MIDI-B-Curated-Validation";
const MODS = ["CT", "MR", "PT", "US", "DX", "CR", "MG"];
const splitOf = (series) => { const h = hash(series) % 5; return h <= 2 ? 0 : h === 3 ? 1 : 2; };
const [modelPath, outPrefix, perSeriesArg, framesJson, corpusPrefix = "data/train", posSplit = "0"] = process.argv.slice(2);
const seriesAll = fs.readdirSync(path.join(ROOT, COLLECTION)).filter((s) => MODS.includes(s.split("-")[0])).sort();
const evenly = (list, n) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / n)]));
const jobs = [];
let frameId = 0;
for (const s of seriesAll) {
  const m = s.split("-")[0];
  if (!["CT", "MR", "PT"].includes(m) || process.env.NO_CLEAN) continue;
  for (const f of evenly(walkDicom(path.join(ROOT, COLLECTION, s)), Number(perSeriesArg))) jobs.push({ file: path.relative(ROOT, f), positive: false, modality: MODS.indexOf(m), series: seriesAll.indexOf(s), split: splitOf(s), seed: 1, frameId: frameId++ });
}
const frames = JSON.parse(framesJson);
for (const m of Object.keys(frames)) {
  const series = seriesAll.filter((s) => s.startsWith(`${m}-`) && String(splitOf(s)) === posSplit);
  const perSeries = Math.ceil(frames[m] / Math.max(series.length, 1));
  const files = series.flatMap((s) => evenly(walkDicom(path.join(ROOT, COLLECTION, s)), perSeries).map((f) => ({ f, s })));
  for (let i = 0; i < frames[m]; i += 1) { const p = files[i % files.length]; jobs.push({ file: path.relative(ROOT, p.f), positive: true, modality: MODS.indexOf(m), series: seriesAll.indexOf(p.s), split: Number(posSplit), seed: 500000 + i, frameId: frameId++ }); }
}
let seed = 7; const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
for (let i = jobs.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); [jobs[i], jobs[j]] = [jobs[j], jobs[i]]; }
const workers = Number(process.env.WORKERS ?? 3);
const out = fs.createWriteStream(`${outPrefix}.jsonl`);
let next = 0, finished = 0, rows = 0, errors = 0, done = 0;
await new Promise((resolve) => {
  for (let k = 0; k < workers; k += 1) {
    const w = new Worker(new URL("./line-worker.mjs", import.meta.url), { workerData: { root: ROOT, corpusPrefix, modelPath }, resourceLimits: { maxOldGenerationSizeMb: 6000 } });
    const feed = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else w.terminate().then(() => { if (++finished === workers) resolve(); }); };
    w.on("message", (m) => { if (m.error) errors += 1; rows += m.rows.length; done += 1; out.write(`${JSON.stringify({ job: m.job, lines: m.lines ?? null, rows: m.rows })}\n`); if (done % 1000 === 0) console.log(`${done}/${jobs.length} rows ${rows}`); feed(); });
    w.on("error", (e) => { errors += 1; console.log("worker error", e.constructor.name); });
    w.once("online", feed);
  }
});
out.end();
console.log(`frames ${jobs.length} rows ${rows} errors ${errors}`);

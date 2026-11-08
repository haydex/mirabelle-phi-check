// Flattened views of real curated volumes through a detector. Counts only.
// usage: node view3d/flat-eval.mjs <detector.js> <name> [workers] [recall|norecall] [seriesRegex]
// cwd must be tools/phi-benchmark. Writes results/view3d-<name>.flat.json; read it with flat-report.mjs.
import { Worker } from "node:worker_threads";
import fs from "node:fs";
import path from "node:path";

const [detectorSrc, name, workersArg = "3", recallArg = "norecall", seriesRegex = "^(CT|MR|PT)-"] = process.argv.slice(2);
const base = path.resolve("data/MIDI-B-Curated-Validation");
if (base.includes("data-test")) throw new Error("data-test is held out");
const copy = path.resolve(`results/view3d-${name}.detector.mjs`);
fs.copyFileSync(detectorSrc, copy);
const pattern = new RegExp(seriesRegex);
const series = fs.readdirSync(base).filter((s) => pattern.test(s)).sort();
const recall = recallArg === "recall";
const results = [];
let next = 0, finished = 0, done = 0;
await new Promise((resolve) => {
  const pool = Array.from({ length: Number(workersArg) }, () => {
    const w = new Worker(new URL("./flat-worker.mjs", import.meta.url), { workerData: { detector: copy, base, recall }, resourceLimits: { maxOldGenerationSizeMb: 8192 } });
    const feed = () => {
      if (next < series.length) { const id = next++; w.postMessage({ id, series: series[id] }); }
      else { w.terminate(); if (++finished === pool.length) resolve(); }
    };
    w.on("message", (r) => { results.push(r); done += 1; if (done % 10 === 0) console.log(`${done}/${series.length}`); feed(); });
    w.on("error", (e) => { console.log("worker error", e.constructor.name, String(e.message).slice(0, 120).replace(/\/[^ ]*/g, "<path>")); results.push({ series: "?", error: e.constructor.name }); feed(); });
    w.once("online", feed);
    return w;
  });
});
results.sort((a, b) => a.series.localeCompare(b.series, undefined, { numeric: true }));
fs.writeFileSync(`results/view3d-${name}.flat.json`, JSON.stringify(results));
console.log(`series ${results.length}, run ${results.filter((r) => r.views).length}, skipped ${results.filter((r) => r.skip).length}, errors ${results.filter((r) => r.error).length}`);

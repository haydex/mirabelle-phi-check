// Runs a detector over every file of a collection in parallel and saves its boxes. Prints counts only.
// usage: node eval-slices.mjs <dataRoot> <collection> <detector.js> <outName> [workers] [maxFramesPerFile] [modalityFilter]
import { Worker } from "node:worker_threads";
import fs from "node:fs";
import path from "node:path";
import { walkDicom } from "./dicomio.mjs";
const [root, collection, detectorSrc, name, workersArg = "6", maxFramesArg = "5", filter] = process.argv.slice(2);
const copy = path.resolve(`results/${name}.detector.mjs`);
fs.copyFileSync(detectorSrc, copy);
const base = path.join(root, collection);
// STEP="CT=3,MR=3,PT=10" keeps every nth file of a series, for a quick run.
const steps = Object.fromEntries((process.env.STEP ?? "").split(",").filter(Boolean).map((p) => p.split("=")));
const all = fs.readdirSync(base).filter((s) => !filter || new RegExp(filter).test(s)).flatMap((series) => {
  const step = Number(steps[series.split("-")[0]] ?? 1);
  return walkDicom(path.join(base, series)).filter((_, i) => i % step === 0).map((f) => path.relative(root, f));
});
const results = new Array(all.length);
let next = 0, done = 0;
await new Promise((resolve) => {
  const pool = Array.from({ length: Number(workersArg) }, () => {
    const w = new Worker(new URL("./slice-worker.mjs", import.meta.url), { workerData: { detector: copy, root, maxFrames: Number(maxFramesArg) }, resourceLimits: { maxOldGenerationSizeMb: 8192 } });
    const feed = () => { if (next < all.length) { const id = next++; w.postMessage({ id, file: all[id] }); } else { w.terminate(); if (++finished === pool.length) resolve(); } };
    w.on("message", (r) => { results[r.id] = r; done++; if (done % 2000 === 0) console.log(`${done}/${all.length}`); feed(); });
    w.on("error", (e) => { console.log("worker error", e.constructor.name); feed(); });
    w.feed = feed;
    return w;
  });
  let finished = 0;
  pool.forEach((w) => w.once("online", () => w.feed()));
});
fs.writeFileSync(`results/${name}.json`, JSON.stringify(results.filter(Boolean)));
const by = {};
for (const r of results.filter(Boolean)) {
  const key = r.file.split(path.sep)[1].split("-")[0];
  const m = by[key] ??= { files: 0, frames: 0, unreadable: 0, errors: 0, hitFrames: 0, boxes: 0, likelyBoxes: 0, onAnatomy: 0, drawn: 0, ms: 0 };
  m.files++;
  if (r.unreadable) m.unreadable++;
  if (r.error) m.errors++;
  for (const f of r.frames) { m.frames++; m.ms += f.ms; if (f.boxes.length) m.hitFrames++; m.boxes += f.boxes.length; m.likelyBoxes += f.boxes.filter((b) => b.score >= 0.85).length; m.onAnatomy += f.boxes.filter((b) => b.onAnatomy).length; m.drawn += f.boxes.filter((b) => b.isDrawn).length; }
}
console.log("mod  files frames  hitFrames  boxes  >=.85  onAnat  drawn  ms/frame unread err");
for (const [k, m] of Object.entries(by)) console.log(k.padEnd(4), String(m.files).padStart(5), String(m.frames).padStart(6), String(m.hitFrames).padStart(10), String(m.boxes).padStart(6), String(m.likelyBoxes).padStart(6), String(m.onAnatomy).padStart(7), String(m.drawn).padStart(6), String(Math.round(m.ms / Math.max(m.frames, 1))).padStart(9), String(m.unreadable).padStart(6), String(m.errors).padStart(3));

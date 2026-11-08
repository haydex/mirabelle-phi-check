// One worker: runs a detector over a list of files. Numbers only.
import { parentPort, workerData } from "node:worker_threads";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";
import { parseFile, technical, readFrame } from "./dicomio.mjs";
const { detector, root, maxFrames } = workerData;
const { detectBurnedInText } = await import(pathToFileURL(detector).href);
parentPort.on("message", ({ id, file }) => {
  const out = { id, file, frames: [] };
  try {
    const ds = parseFile(path.join(root, file));
    const tech = technical(ds);
    const count = tech.frames;
    const picks = count <= maxFrames ? Array.from({ length: count }, (_, i) => i) : Array.from({ length: maxFrames }, (_, i) => Math.floor((i * (count - 1)) / (maxFrames - 1)));
    out.modality = tech.modality; out.width = tech.cols; out.height = tech.rows; out.ts = tech.ts;
    for (const frameIndex of picks) {
      const frame = readFrame(ds, frameIndex, tech);
      if (!frame) { out.unreadable = true; continue; }
      const t0 = performance.now();
      const boxes = detectBurnedInText(frame);
      out.frames.push({ frame: frameIndex, ms: Math.round(performance.now() - t0), boxes });
    }
  } catch (e) { out.error = e.constructor.name; }
  parentPort.postMessage(out);
});

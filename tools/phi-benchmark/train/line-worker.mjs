// Records what's measured about each line on painted and clean frames. Numbers only.
import { parentPort, workerData } from "node:worker_threads";
import fs from "node:fs";
import path from "node:path";
import { parseFile, technical, readFrame } from "../dicomio.mjs";
import * as core from "./core.mjs";
import { linesInFrame, loadModel, hasRoomForPlateau, hasDeepRange, hasDrawnPlateau } from "./lines.mjs";
import { loadCorpus, paintLines, degraded, rng, hash } from "./paint.mjs";
const { root, corpusPrefix, modelPath } = workerData;
const model = loadModel(JSON.parse(fs.readFileSync(modelPath)));
const corpus = corpusPrefix ? loadCorpus(corpusPrefix) : null;
function runFrame(frame, job, painted) {
  const prepared = core.prepareFrames(frame);
  if (!prepared) return [];
  const { factor, range, bright, dark } = prepared;
  const rows = [];
  [bright, dark].forEach((pooled, polarity) => {
    pooled.plateauMeaningful = hasRoomForPlateau(range);
    pooled.isDeepData = hasDeepRange(range);
    linesInFrame(pooled, model, (line) => {
      const box = { x0: line.bounds.x0 * factor, y0: line.bounds.y0 * factor, x1: (line.bounds.x1 + 1) * factor, y1: (line.bounds.y1 + 1) * factor };
      let lineId = -1;
      if (painted) {
        // On a painted line only if most of it falls on one.
        painted.forEach((p, id) => {
          if (p.isDark !== (polarity === 1)) return;
          const px0 = p.at.x, py0 = p.at.y, px1 = p.at.x + p.styled.w, py1 = p.at.y + p.styled.h;
          const iw = Math.min(box.x1, px1) - Math.max(box.x0, px0), ih = Math.min(box.y1, py1) - Math.max(box.y0, py0);
          if (iw > 0 && ih > 0 && (iw * ih) / ((box.x1 - box.x0) * (box.y1 - box.y0)) >= 0.7) lineId = id;
        });
        if (lineId < 0) return; // Anatomy on a painted frame: left to the clean frames.
      }
      const plateau = hasDrawnPlateau(pooled, line.contrast, line.bounds) ? 1 : 0;
      rows.push({ ...line.features, plateau, polarity, lineId, deep: pooled.isDeepData ? 1 : 0, side: Math.min(pooled.width, pooled.height), factor });
    });
  });
  return rows;
}
parentPort.on("message", (job) => {
  const out = { rows: [], painted: 0 };
  try {
    const ds = parseFile(path.join(root, job.file));
    const tech = technical(ds);
    const frame = readFrame(ds, Math.floor(tech.frames / 2), tech);
    if (frame) {
      const r = rng(hash(job.file) + job.seed * 7919);
      if (job.positive) {
        const factor = core.poolFactor(frame.width, frame.height);
        const area = (frame.width / factor) * (frame.height / factor);
        const painted = paintLines(frame, tech, corpus, r, { maxLines: Math.max(2, Math.min(30, Math.round(area / 16000))), factor, rotateShare: 0.08 });
        const { frame: final, lossy } = degraded(painted.frame, tech, r);
        out.lines = painted.lines.map((p, id) => ({ id, len: p.item.text.replace(/[^A-Za-z0-9]/g, "").length, position: p.position, isDark: p.isDark, size: p.item.size, factor, lossy, isVertical: p.isVertical }));
        out.rows = runFrame(final, job, painted.lines);
      } else out.rows = runFrame(frame, job, null);
    }
  } catch (e) { out.error = e.constructor.name; }
  parentPort.postMessage({ ...out, job: { modality: job.modality, split: job.split, series: job.series, positive: job.positive, frameId: job.frameId } });
});

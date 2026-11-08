// Do the app's modules answer exactly as the detector that was measured? Compares boxes on real frames. Prints counts only.
import fs from "node:fs";
import path from "node:path";
import { parseFile, technical, readFrame, walkDicom } from "./dicomio.mjs";
const [a, b] = process.argv.slice(2);
fs.copyFileSync(a, "results/same-a.mjs"); fs.copyFileSync(b, "results/same-b.mjs");
const A = await import(new URL("results/same-a.mjs", `file://${process.cwd()}/`).href);
const B = await import(new URL("results/same-b.mjs", `file://${process.cwd()}/`).href);
const root = "data/MIDI-B-Synthetic-Validation";
let frames = 0, boxes = 0, different = 0, unreadable = 0;
for (const s of fs.readdirSync(root)) {
  const files = walkDicom(path.join(root, s)).filter((_, i) => i % 40 === 0).slice(0, 3);
  for (const f of files) {
    // An error can carry the file's path, so it's only counted.
    let frame;
    try { const ds = parseFile(f); frame = readFrame(ds, 0, technical(ds)); } catch { unreadable++; continue; }
    if (!frame) continue;
    const plain = (boxes) => JSON.stringify(boxes.map(({ x, y, width, height, score, characters, lines, shapeCount, onAnatomy, isDrawn }) => ({ x, y, width, height, score, characters, lines, shapeCount, onAnatomy, isDrawn })));
    const ra = plain(A.detectBurnedInText(frame)), rb = plain(B.detectBurnedInText(frame));
    frames++; boxes += JSON.parse(ra).length; if (ra !== rb) different++;
  }
}
console.log(`frames ${frames}, boxes ${boxes}, frames with different answers ${different}, unreadable files ${unreadable}`);

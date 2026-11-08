// How many flags a curator would face per exam, by modality. Numbers only.
import fs from "node:fs";
import path from "node:path";
const files = process.argv.slice(2);
fs.copyFileSync(new URL("../../src/features/phi/textRegions.js", import.meta.url).pathname, "results/tr.mjs");
const { textFindings } = await import(new URL("results/tr.mjs", `file://${process.cwd()}/`).href);
const q = (a, f) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(f * s.length))] : "-"; };
for (const file of files) {
  const results = JSON.parse(fs.readFileSync(file));
  const series = new Map();
  for (const r of results) { const key = r.file.split(path.sep).slice(0, 2).join("/"); (series.get(key) ?? series.set(key, []).get(key)).push(r); }
  const by = {};
  for (const [key, list] of series) {
    const m = key.split("/")[1].split("-")[0];
    list.sort((a, b) => (a.file < b.file ? -1 : 1));
    const frames = list.flatMap((f) => f.frames.map((fr) => ({ f, fr })));
    const slices = frames.map(({ fr }, i) => ({ imageId: `${i}`, sliceIndex: i, boxes: fr.boxes })).filter((s) => s.boxes.length);
    const findings = textFindings(slices, { width: list[0].width, height: list[0].height }, frames.length);
    (by[m] ??= []).push(findings.length);
  }
  console.log(path.basename(file));
  for (const [m, a] of Object.entries(by)) console.log(`  ${m}: exams ${a.length}, with flags ${a.filter((x) => x).length}, flags per exam median ${q(a, 0.5)} p90 ${q(a, 0.9)} max ${Math.max(...a)}`);
}

// What a curator would see on whole series of the curated set: regions after the series logic. Numbers only.
// usage: node series-flags.mjs <results.json> [textRegions.js]
import fs from "node:fs";
import path from "node:path";
const results = JSON.parse(fs.readFileSync(process.argv[2]));
const src = process.argv[3] && !process.argv[3].startsWith("-") ? process.argv[3] : new URL("../../src/features/phi/textRegions.js", import.meta.url).pathname;
const copy = `results/textRegions.${process.pid}.mjs`;
fs.copyFileSync(src, copy);
const { textFindings } = await import(new URL(copy, `file://${process.cwd()}/`).href);
const series = new Map();
for (const r of results) { const key = r.file.split(path.sep).slice(0, 2).join("/"); (series.get(key) ?? series.set(key, []).get(key)).push(r); }
const by = {};
for (const [key, files] of series) {
  const modality = key.split("/")[1].split("-")[0];
  const m = by[modality] ??= { series: 0, flagged: 0, flags: 0, likely: 0 };
  m.series++;
  files.sort((a, b) => (a.file < b.file ? -1 : 1));
  const frames = files.flatMap((f) => f.frames.map((fr) => ({ f, fr })));
  const slices = frames.map(({ f, fr }, i) => ({ imageId: `${i}`, sliceIndex: i, boxes: fr.boxes })).filter((s) => s.boxes.length);
  const size = { width: files[0].width, height: files[0].height };
  const findings = textFindings(slices, size, frames.length);
  if (findings.length) m.flagged++;
  m.flags += findings.length;
  m.likely += findings.filter((x) => x.severity === "likely").length;
}
fs.rmSync(copy);
console.log(Object.entries(by).map(([k, m]) => `${k} ${m.flagged}/${m.series} series flagged, ${m.flags} flags, ${m.likely} likely`).join(" | "));

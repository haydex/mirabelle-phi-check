// Counts from an on-screen tour. usage: node view3d/screen-report.mjs results/view3d-<name>.screen.json [verbose]
import fs from "node:fs";
const [file, verbose] = process.argv.slice(2);
const rows = JSON.parse(fs.readFileSync(file)).filter((r) => r.stops);
const q = (values, p) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.min(Math.floor(p * s.length), s.length - 1)] : null; };
// The app's gate (phi3dMarks): a character height of at least 3.6% of the pane. Tours run at one pane size.
const paneHeight = rows.flatMap((r) => r.stops).find((s) => s.canvas)?.canvas[1] ?? 389;
const current = (b) => b.score >= 0.7 && b.characterHeight >= 0.036 * paneHeight;
for (const mod of ["CT", "MR", "PT", "ALL"]) {
  const set = rows.filter((r) => mod === "ALL" || r.mod === mod);
  if (!set.length) continue;
  const stops = set.flatMap((r) => r.stops);
  const flagged = stops.filter((s) => s.boxes.some(current));
  const chip = stops.filter((s) => s.chip === "is-flagged");
  console.log(`${mod}: series ${set.length}, with a hit ${set.filter((r) => r.stops.some((s) => s.boxes.some(current))).length}; stops ${stops.length}, with any box ${stops.filter((s) => s.boxes.length).length}, flagged by the current filter ${flagged.length} (${(flagged.length / stops.length * 100).toFixed(0)}%), chip says flagged ${chip.length}; timeouts ${stops.filter((s) => s.timedOut).length}, same picture ${stops.filter((s) => s.samePicture).length}`);
  console.log(`   median lit share ${q(stops.map((s) => s.litShare), 0.5)}, canvas ${stops[0].canvas}, median ms/stop ${q(stops.map((s) => s.ms), 0.5)}, detect ms median ${q(stops.map((s) => s.detectMs).filter((x) => x != null), 0.5)}`);
}
const all = rows.flatMap((r) => r.stops.flatMap((s) => s.boxes.map((b) => ({ ...b, mod: r.mod, stop: s.stop }))));
const pass = all.filter(current);
console.log(`--- all boxes ${all.length}, passing the current filter ${pass.length}`);
for (const key of ["score", "characters", "shapeCount", "complexity", "lines", "width", "height"]) {
  console.log(`${key.padEnd(11)} all ${q(all.map((b) => b[key]), 0.1)}, ${q(all.map((b) => b[key]), 0.5)}, ${q(all.map((b) => b[key]), 0.9)}   passing ${q(pass.map((b) => b[key]), 0.1)}, ${q(pass.map((b) => b[key]), 0.5)}, ${q(pass.map((b) => b[key]), 0.9)}`);
}
console.log(`isDrawn all ${all.filter((b) => b.isDrawn).length}, passing ${pass.filter((b) => b.isDrawn).length}`);
console.log("--- by stop: flagged / series");
const names = [...new Set(rows.flatMap((r) => r.stops.map((s) => s.stop)))];
console.log(names.map((n) => `${n} ${rows.filter((r) => r.stops.find((s) => s.stop === n)?.boxes.some(current)).length}/${rows.filter((r) => r.stops.some((s) => s.stop === n)).length}`).join("  "));
console.log("--- flattened views in the app vs detector boxes, slices with boxes, card counts");
for (const r of rows) {
  const flagged = r.stops.filter((s) => s.boxes.some(current)).length;
  console.log(`${r.series} ${r.slices}/${r.totalSlices} slices ${r.dims.join("x")}: stops flagged ${flagged}/${r.stops.length}, any box ${r.stops.filter((s) => s.boxes.length).length}; flat boxes ${r.flat.map((f) => f.boxes.length).join("/")} at >=.8 ${r.flat.flatMap((f) => f.boxes).filter((b) => b.score >= 0.8).length}; slice msgs ${r.sliceMessages}, slices with boxes ${r.slicesWithBoxes}; cards flat ${r.stateAfter.flatCards} screen ${r.stateAfter.screenCards} slices ${r.stateAfter.sliceCards}; page errors ${r.pageErrors}, console errors ${r.consoleErrors}, unknown api ${r.unknownApi}, swapped ${r.swapped}`);
  if (verbose) for (const s of r.stops) if (s.boxes.length) console.log(`   ${s.stop} lit ${s.litShare}: ${s.boxes.map((b) => `${current(b) ? "HIT " : ""}s=${b.score} ch=${b.characters} sh=${b.shapeCount} cx=${b.complexity} ${b.width}x${b.height} l=${b.lines}`).join("  ;  ")}`);
}

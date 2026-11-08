// What each filter on the on-screen check would flag on text-free tours and find on painted
// labels. Numbers only. usage: node view3d/screen-gates.mjs "<fp1.screen.json,fp2,...>" "<paint1.paint.json,...>"
import fs from "node:fs";
const [fpArg, paintArg = ""] = process.argv.slice(2);
const read = (arg) => arg.split(",").filter(Boolean).flatMap((f) => JSON.parse(fs.readFileSync(f)));
const fpRows = read(fpArg).filter((r) => r.stops);
const paintRows = read(paintArg).filter((r) => r.labels);
const ratio = (b) => b.characters / Math.max(b.shapeCount, 1);
// The app's gate (phi3dMarks): a character height of at least 3.6% of the pane. Tours run at one pane size.
const paneHeight = fpRows.flatMap((r) => r.stops).find((s) => s.canvas)?.canvas[1] ?? 389;
const FILTERS = [
  ["now: s>=.7 height>=3.6% of pane", (b) => b.score >= 0.7 && b.characterHeight >= 0.036 * paneHeight],
  ["s>=.7 sh>=2", (b) => b.score >= 0.7 && b.shapeCount >= 2],
  ["s>=.7 sh>=3", (b) => b.score >= 0.7 && b.shapeCount >= 3],
  ["s>=.7 sh>=4", (b) => b.score >= 0.7 && b.shapeCount >= 4],
  ["s>=.7 sh>=5", (b) => b.score >= 0.7 && b.shapeCount >= 5],
  ["s>=.7 sh>=3 ch/sh<=2", (b) => b.score >= 0.7 && b.shapeCount >= 3 && ratio(b) <= 2],
  ["s>=.7 sh>=4 ch/sh<=2", (b) => b.score >= 0.7 && b.shapeCount >= 4 && ratio(b) <= 2],
  ["s>=.7 sh>=3 ch/sh<=1.5", (b) => b.score >= 0.7 && b.shapeCount >= 3 && ratio(b) <= 1.5],
  ["s>=.7 sh>=4 ch/sh<=1.5", (b) => b.score >= 0.7 && b.shapeCount >= 4 && ratio(b) <= 1.5],
  ["s>=.8 sh>=3 ch/sh<=2", (b) => b.score >= 0.8 && b.shapeCount >= 3 && ratio(b) <= 2],
  ["s>=.8 sh>=4 ch/sh<=2", (b) => b.score >= 0.8 && b.shapeCount >= 4 && ratio(b) <= 2],
  ["s>=.72 sh>=3 ch/sh<=2", (b) => b.score >= 0.72 && b.shapeCount >= 3 && ratio(b) <= 2],
  ["s>=.74 sh>=3 ch/sh<=2", (b) => b.score >= 0.74 && b.shapeCount >= 3 && ratio(b) <= 2],
  ["s>=.76 sh>=3 ch/sh<=2", (b) => b.score >= 0.76 && b.shapeCount >= 3 && ratio(b) <= 2],
  ["s>=.78 sh>=3 ch/sh<=2", (b) => b.score >= 0.78 && b.shapeCount >= 3 && ratio(b) <= 2],
  ["s>=.77 sh>=3 ch/sh<=2", (b) => b.score >= 0.77 && b.shapeCount >= 3 && ratio(b) <= 2],
  ["s>=.77 sh>=4 ch/sh<=2", (b) => b.score >= 0.77 && b.shapeCount >= 4 && ratio(b) <= 2],
  ["s>=.77 sh>=3 ch/sh<=1.5", (b) => b.score >= 0.77 && b.shapeCount >= 3 && ratio(b) <= 1.5],
];
const overlap = (t, b) => { const w = Math.min(t.x + t.width, b.x + b.width) - Math.max(t.x, b.x), h = Math.min(t.y + t.height, b.y + b.height) - Math.max(t.y, b.y); return w > 0 && h > 0 ? (w * h) / Math.max(t.width * t.height, 1) : 0; };
const labels = paintRows.flatMap((r) => r.labels.filter((l) => !l.skipped).map((l) => ({ ...l, mod: r.mod, geometry: r.geometry, series: r.series })));
// The stops facing a label: nearly as wide on screen as it gets, zoom aside.
const zoomOf = (name) => (/z2$/.test(name) ? 2 : /z15$/.test(name) ? 1.5 : 1);
const facing = (label) => {
  const widest = Math.max(...label.perStop.map((s) => s.rect.width / zoomOf(s.stop)));
  return label.perStop.filter((s) => s.rect.width / zoomOf(s.stop) >= 0.8 * widest && s.inCanvas > 0);
};
// Boxes on the painted volumes that aren't on a label are false too.
const strayStops = paintRows.flatMap((r) => (r.tour ?? []).map((t, s) => ({ series: r.series, mod: r.mod, stop: t.stop, boxes: t.boxes.filter((b) => !r.labels.filter((l) => !l.skipped).some((l) => overlap(l.perStop[s].rect, b) > 0 || overlap(b, l.perStop[s].rect) > 0)) })));
const pct = (a, b) => (b ? `${a}/${b} ${Math.round((100 * a) / b)}%` : "-");
const mods = ["CT", "MR", "PT"];
console.log("filter | false: stops flagged of text-free tour (series with any) per modality | stray on painted volumes | recall of labels at any facing stop: bright, soft");
for (const [name, gate] of FILTERS) {
  const fp = mods.map((mod) => {
    const set = fpRows.filter((r) => r.mod === mod);
    if (!set.length) return null;
    const stops = set.flatMap((r) => r.stops);
    return `${mod} ${stops.filter((s) => s.boxes.some(gate)).length}/${stops.length} (${set.filter((r) => r.stops.some((s) => s.boxes.some(gate))).length}/${set.length})`;
  }).filter(Boolean).join(" ");
  const stray = strayStops.filter((s) => s.boxes.some(gate)).length;
  const rec = ["bright", "soft"].map((v) => {
    const set = labels.filter((l) => l.valueKind === v);
    return `${v} ${pct(set.filter((l) => facing(l).some((s) => s.boxes.some(gate))).length, set.length)}`;
  }).join(", ");
  const byMod = mods.map((mod) => { const set = labels.filter((l) => l.mod === mod); return set.length ? `${mod} ${Math.round((100 * set.filter((l) => facing(l).some((s) => s.boxes.some(gate))).length) / set.length)}` : null; }).filter(Boolean).join(" ");
  console.log(`${name.padEnd(34)} | ${fp} | ${stray}/${strayStops.length} | ${rec} (${byMod})`);
}
const q = (values, p) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.min(Math.floor(p * s.length), s.length - 1)] : null; };
const fpBoxes = fpRows.flatMap((r) => r.stops.flatMap((s) => s.boxes));
const tpBoxes = labels.flatMap((l) => facing(l).flatMap((s) => s.boxes));
console.log(`\nfalse boxes ${fpBoxes.length}, boxes on labels ${tpBoxes.length} (10%, 50%, 90%)`);
for (const [key, f] of [["score", (b) => b.score], ["characters", (b) => b.characters], ["shapeCount", (b) => b.shapeCount], ["chars/shape", ratio], ["lines", (b) => b.lines]]) {
  const v = (set) => set.map(f);
  console.log(`${key.padEnd(12)} false ${q(v(fpBoxes), 0.1)}, ${q(v(fpBoxes), 0.5)}, ${q(v(fpBoxes), 0.9)} | labels ${q(v(tpBoxes), 0.1)}, ${q(v(tpBoxes), 0.5)}, ${q(v(tpBoxes), 0.9)}`);
}

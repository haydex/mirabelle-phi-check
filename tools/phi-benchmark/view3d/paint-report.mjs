// What the 3D checks found of the painted labels. Numbers only.
// usage: node view3d/paint-report.mjs results/view3d-<name>.paint.json [...more]
import fs from "node:fs";
const files = process.argv.slice(2);
const rows = files.flatMap((f) => JSON.parse(fs.readFileSync(f))).filter((r) => r.labels);
const overlap = (t, b) => { const w = Math.min(t.x + t.width, b.x + b.width) - Math.max(t.x, b.x), h = Math.min(t.y + t.height, b.y + b.height) - Math.max(t.y, b.y); return w > 0 && h > 0 ? (w * h) / Math.max(t.width * t.height, 1) : 0; };
// The app's gate (phi3dMarks): a character height of at least 3.6% of the pane. Tours run at one pane size.
const paneHeight = rows.flatMap((r) => r.tour ?? []).find((t) => t.canvas)?.canvas[1] ?? 389;
const current = (b) => b.score >= 0.7 && b.characterHeight >= 0.036 * paneHeight;
const labels = rows.flatMap((r) => r.labels.filter((l) => !l.skipped).map((l) => {
  // In the app the three flattened views go in the order the volume's layouts give: front is first.
  const frontBoxes = r.flatBoxes[0] ?? [];
  const flat = frontBoxes.filter((b) => overlap(l.truth, b) >= 0.3);
  return { ...l, series: r.series, mod: r.mod, geometry: r.geometry, flat, sliceFlag: r.state.sliceCards };
}));
console.log(`labels planned ${rows.flatMap((r) => r.labels).length}, painted ${labels.length}, not placed ${rows.flatMap((r) => r.labels).filter((l) => l.skipped).length}`);
const FILTERS = [
  ["now: >=.7, height>=3.6% of the pane", current],
  [">=.7, shapes>=2", (b) => b.score >= 0.7 && b.shapeCount >= 2],
  [">=.7, shapes>=3", (b) => b.score >= 0.7 && b.shapeCount >= 3],
  [">=.6, shapes>=3", (b) => b.score >= 0.6 && b.shapeCount >= 3],
  [">=.6, any", (b) => b.score >= 0.6],
];
const pct = (a, b) => (b ? `${a}/${b} ${Math.round((100 * a) / b)}%` : "-");
// The stops facing a label: nearly as wide on screen as it gets, zoom aside.
const zoomOf = (name) => (/z2$/.test(name) ? 2 : /z15$/.test(name) ? 1.5 : 1);
const facing = (label) => {
  const widest = Math.max(...label.perStop.map((s) => s.rect.width / zoomOf(s.stop)));
  return label.perStop.filter((s) => s.rect.width / zoomOf(s.stop) >= 0.8 * widest && s.inCanvas > 0);
};
for (const [name, gate] of FILTERS) {
  const parts = ["CT", "MR", "PT"].map((mod) => {
    const set = labels.filter((l) => l.mod === mod);
    if (!set.length) return null;
    const byKind = {};
    for (const l of set) { const e = (byKind[l.name] ??= { n: 0, hit: 0 }); e.n += 1; if (facing(l).some((s) => s.boxes.some(gate))) e.hit += 1; }
    return `${mod}: ${Object.entries(byKind).map(([k, e]) => `${k} ${pct(e.hit, e.n)}`).join("  ")}`;
  }).filter(Boolean);
  console.log(`${name}\n   ${parts.join("\n   ")}`);
}
console.log("--- flattened front view (in the app, score >= .8), same labels");
for (const mod of ["CT", "MR", "PT"]) {
  const set = labels.filter((l) => l.mod === mod);
  if (!set.length) continue;
  const by = {};
  for (const l of set) { const e = (by[l.name] ??= { n: 0, hit: 0, any: 0 }); e.n += 1; if (l.flat.some((b) => b.score >= 0.8)) e.hit += 1; if (l.flat.length) e.any += 1; }
  console.log(`${mod}: ${Object.entries(by).map(([k, e]) => `${k} ${pct(e.hit, e.n)} (any box ${e.any})`).join("  ")}`);
}
const q = (values, p) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.min(Math.floor(p * s.length), s.length - 1)] : null; };
const found = labels.flatMap((l) => facing(l).flatMap((s) => s.boxes.map((b) => ({ ...b, name: l.name, mod: l.mod, chars: l.chars }))));
console.log(`--- boxes on labels at facing stops: ${found.length} (10%, 50%, 90%)`);
for (const key of ["score", "characters", "shapeCount", "complexity", "lines", "width", "height"]) console.log(`${key.padEnd(11)} ${q(found.map((b) => b[key]), 0.1)}, ${q(found.map((b) => b[key]), 0.5)}, ${q(found.map((b) => b[key]), 0.9)}`);
console.log("--- label places on canvas: width, height, level p10/p50/p90 at the widest facing stop (median over labels)");
for (const name of [...new Set(labels.map((l) => l.name))]) for (const mod of ["CT", "MR", "PT"]) {
  const set = labels.filter((l) => l.name === name && l.mod === mod);
  if (!set.length) continue;
  const top = set.map((l) => facing(l)[0]).filter(Boolean);
  console.log(`${mod} ${name}: n ${set.length}, rows ${q(set.map((l) => l.labelRows), 0.5)}, canvas w ${q(top.map((s) => Math.round(s.rect.width)), 0.5)} h ${q(top.map((s) => Math.round(s.rect.height)), 0.5)}, levels ${q(top.map((s) => s.p10), 0.5)}/${q(top.map((s) => s.p50), 0.5)}/${q(top.map((s) => s.p90), 0.5)}`);
}

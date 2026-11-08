// Fits the line model: logistic regression on what's measured about a line. Prints scores only.
// usage: node fit-lines.mjs <lines.jsonl> <out.json>
import fs from "node:fs";
import { lineFeatureVector } from "./lines.mjs";
const [file, outPath, heldFile] = process.argv.slice(2);
const rows = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const featureOf = lineFeatureVector;
const clean = rows.filter((r) => !r.job.positive), painted = rows.filter((r) => r.job.positive);
const neg = clean.flatMap((r) => r.rows.map((x) => ({ f: featureOf(x), split: r.job.split, modality: r.job.modality })));
const pos = painted.flatMap((r) => r.rows.map((x) => ({ f: featureOf(x) })));
const d = neg[0].f.length;
const trainNeg = neg.filter((x) => x.split === 0);
const all = [...trainNeg.map((x) => x.f), ...pos.map((x) => x.f)];
const mu = new Array(d).fill(0), sd = new Array(d).fill(0);
for (const f of all) f.forEach((v, i) => { mu[i] += v / all.length; });
for (const f of all) f.forEach((v, i) => { sd[i] += (v - mu[i]) ** 2 / all.length; });
sd.forEach((v, i) => { sd[i] = Math.sqrt(v) || 1; });
const std = (f) => f.map((v, i) => (v - mu[i]) / sd[i]);
const data = [...trainNeg.map((x) => ({ z: std(x.f), y: 0 })), ...pos.map((x) => ({ z: std(x.f), y: 1 }))];
const wNeg = data.length / (2 * trainNeg.length), wPos = data.length / (2 * pos.length);
const w = new Array(d).fill(0);
let b = 0;
const velocity = new Array(d + 1).fill(0);
for (let epoch = 0; epoch < 3000; epoch += 1) {
  const g = new Array(d).fill(0);
  let gb = 0;
  for (const { z, y } of data) {
    let o = b;
    for (let i = 0; i < d; i += 1) o += w[i] * z[i];
    const p = 1 / (1 + Math.exp(-o));
    const e = (p - y) * (y ? wPos : wNeg);
    for (let i = 0; i < d; i += 1) g[i] += e * z[i];
    gb += e;
  }
  const lr = 0.3;
  for (let i = 0; i < d; i += 1) { g[i] = g[i] / data.length + 1e-3 * w[i]; velocity[i] = 0.9 * velocity[i] + g[i]; w[i] -= lr * velocity[i]; }
  velocity[d] = 0.9 * velocity[d] + gb / data.length;
  b -= lr * velocity[d];
}
const zOf = (f) => { const z = std(f); let o = b; for (let i = 0; i < d; i += 1) o += w[i] * z[i]; return o; };
const names = ["sumLogit", "n", "n2", "n3", "meanLogit", "minLogit", "secondLogit", "pieceShare", "charShare", "crowding", "agreement", "heightSpread", "gapMean", "gapSpread", "peakAgree", "flatness", "surroundAtPeak", "edge", "top", "logH", "length", "variety", "level", "sharpness", "contrast", "vertical", "plateauDeep", "plateau8", "polarity", "density", "parentLogit", "oneParent", "separate", "logSide"];
console.log(names.map((n, i) => `${n} ${w[i].toFixed(2)}`).join(" "));
const frames = (m, s) => clean.filter((r) => r.job.modality === m && (s === undefined || r.job.split === s)).length;
const report = (label, s) => {
  const scored = neg.filter((x) => s === undefined || x.split === s).map((x) => ({ ...x, o: zOf(x.f) }));
  const lines = painted.flatMap((r) => r.lines.map((l) => ({ ...l, best: Math.max(-99, ...r.rows.filter((x) => x.lineId === l.id).map((x) => zOf(featureOf(x)))) }))).filter((l) => l.len >= 2);
  console.log(`--- ${label}: threshold, painted-line recall, false lines per 1000 frames CT MR PT`);
  for (const t of [0, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8]) {
    const rec = (f) => { const a = lines.filter(f); return `${((100 * a.filter((l) => l.best >= t).length) / Math.max(a.length, 1)).toFixed(0)}%`; };
    const fp = [0, 1, 2].map((m) => ((1000 * scored.filter((x) => x.modality === m && x.o >= t).length) / Math.max(frames(m, s), 1)).toFixed(1).padStart(6)).join(" ");
    console.log(`${String(t).padEnd(4)} all ${rec(() => true).padEnd(5)} len2 ${rec((l) => l.len === 2).padEnd(5)} len3-4 ${rec((l) => l.len === 3 || l.len === 4).padEnd(5)} len5+ ${rec((l) => l.len >= 5).padEnd(5)} lossy ${rec((l) => l.lossy > 0).padEnd(5)} | ${fp}`);
  }
};
const heldLines = heldFile ? fs.readFileSync(heldFile, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : null;
report("train-split negatives", 0);
report("validation-split negatives", 1);
report("test-split negatives", 2);
if (heldLines) {
  const lines = heldLines.flatMap((r) => (r.lines ?? []).map((l) => ({ ...l, best: Math.max(-99, ...r.rows.filter((x) => x.lineId === l.id).map((x) => zOf(featureOf(x)))) }))).filter((l) => l.len >= 2);
  console.log("--- held-out fonts on test series: threshold, painted-line recall");
  for (const t of [-99, -2, 0, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8]) {
    const rec = (g) => { const a = lines.filter(g); return `${((100 * a.filter((l) => l.best >= t).length) / Math.max(a.length, 1)).toFixed(0)}%`; };
    console.log(`${String(t).padEnd(4)} all ${rec(() => true).padEnd(5)} len2 ${rec((l) => l.len === 2).padEnd(5)} len3-4 ${rec((l) => l.len === 3 || l.len === 4).padEnd(5)} len5+ ${rec((l) => l.len >= 5).padEnd(5)} lossy ${rec((l) => l.lossy > 0).padEnd(5)} vertical ${rec((l) => l.isVertical).padEnd(5)}`);
  }
}
fs.writeFileSync(outPath, JSON.stringify({ names, mu, sd, w, b }));

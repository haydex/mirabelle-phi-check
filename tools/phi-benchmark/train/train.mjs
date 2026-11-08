// Trains the character classifier and reports held-out accuracy: negatives from series never trained on, positives
// in fonts never trained on, on those same unseen series. Prints scores only.
// usage: node train.mjs <channels,comma> <hidden> <epochs> <outModel.json> [maxPerClass] [extraNegFiles,comma]
import fs from "node:fs";
import { loadRecords, concat, EXTRAS } from "./dataset.mjs";
import { newModel, trainer, scoreAll } from "./mlp.mjs";
const [channelsArg = "half", hiddenArg = "32", epochsArg = "6", outPath = "model.json", maxArg = "300000", extraNeg = ""] = process.argv.slice(2);
const HARD_WEIGHT = Number(process.env.HARD_WEIGHT ?? 3);
const channels = channelsArg.split(",");
const hidden = Number(hiddenArg);
const dir = "data/rec";
const list = (prefix) => fs.readdirSync(dir).filter((f) => f.startsWith(`${prefix}.`) && f.endsWith(".bin")).map((f) => `${dir}/${f}`);
const usable = (m) => m.kind !== 2;
const trainPos = loadRecords(list("postrain"), usable, channels);
const negSets = (process.env.NEG_SETS ?? "neg").split(",");
const heldNegSet = process.env.HELD_NEG ?? "neg";
const trainNeg = loadRecords(negSets.flatMap(list), (m) => usable(m) && m.split === 0, channels);
const hardFiles = extraNeg ? fs.readdirSync(dir).filter((f) => extraNeg.split(",").some((p) => f.startsWith(`${p}.`)) && f.endsWith(".bin")).map((f) => `${dir}/${f}`) : [];
const hardNeg = hardFiles.length ? loadRecords(hardFiles, (m) => usable(m) && m.split === 0, channels) : null;
if (hardNeg) console.log(`hard negatives ${hardNeg.n}`);
const val = concat(loadRecords(list("posheld"), (m) => usable(m) && m.series % 2 === 0, channels), loadRecords(list(heldNegSet), (m) => usable(m) && m.split === 1, channels));
const test = concat(loadRecords(list("posheld"), (m) => usable(m) && m.series % 2 === 1, channels), loadRecords(list(heldNegSet), (m) => usable(m) && m.split === 2, channels));
console.log(`train pos ${trainPos.n} neg ${trainNeg.n}; val pos ${val.label.reduce((a, b) => a + b, 0)} of ${val.n}; test pos ${test.label.reduce((a, b) => a + b, 0)} of ${test.n}`);
const firstHard = trainPos.n + trainNeg.n;
const train = hardNeg ? concat(concat(trainPos, trainNeg), hardNeg) : concat(trainPos, trainNeg);
const inputs = train.dim + EXTRAS;
const inputOf = (data, i, input) => {
  const from = i * data.dim;
  for (let k = 0; k < data.dim; k += 1) input[k] = data.x[from + k] / 255;
  const e = i * EXTRAS;
  for (let k = 0; k < EXTRAS; k += 1) input[data.dim + k] = data.extras[e + k];
};
let seed = 2024;
const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
// Weights: the classes count equally; among negatives, shapes with a neighbour matter more, being what gets classified.
let posCount = 0, negCount = 0;
for (let i = 0; i < train.n; i += 1) { if (train.label[i]) { train.weight[i] = 1; posCount += 1; } else { train.weight[i] = train.linked[i] ? 1 : 0.3; negCount += train.weight[i]; } }
for (let i = 0; i < train.n; i += 1) if (!train.label[i]) train.weight[i] *= posCount / negCount;
for (let i = firstHard; i < train.n; i += 1) train.weight[i] *= HARD_WEIGHT;
const model = newModel(inputs, hidden, r);
const opt = trainer(model, { lr: 2e-3, l2: 1e-6 });
const order = Int32Array.from({ length: train.n }, (_, i) => i);
const epochs = Number(epochsArg);
const maxPerEpoch = Math.min(train.n, 2 * Number(maxArg));
const batch = 128;
const input = new Float32Array(inputs);
function report(name, data) {
  const scores = scoreAll(model, data, inputOf);
  const pos = [], neg = [];
  for (let i = 0; i < data.n; i += 1) (data.label[i] ? pos : neg).push(scores[i]);
  neg.sort((a, b) => b - a);
  const atFpr = (f) => { const t = neg[Math.floor(f * neg.length)]; return { t, tpr: pos.filter((s) => s > t).length / pos.length }; };
  const auc = (() => { const sorted = [...pos].sort((a, b) => a - b); let at = 0, rank = 0; const ascNeg = [...neg].reverse(); for (const s of sorted) { while (at < ascNeg.length && ascNeg[at] < s) at += 1; rank += at; } return rank / (pos.length * neg.length); })();
  const correct = (() => { let c = 0; for (let i = 0; i < data.n; i += 1) if ((scores[i] > 0) === (data.label[i] === 1)) c += 1; return c; })();
  const balanced = (pos.filter((s) => s > 0).length / pos.length + neg.filter((s) => s <= 0).length / neg.length) / 2;
  const f = [0.05, 0.01, 0.001].map((x) => { const a = atFpr(x); return `TPR@FPR${x} ${(100 * a.tpr).toFixed(1)}%(t=${a.t.toFixed(2)})`; }).join(" ");
  console.log(`${name}: AUC ${auc.toFixed(4)} balanced ${(100 * balanced).toFixed(1)}% acc ${((100 * correct) / data.n).toFixed(1)}% ${f}`);
  return scores;
}
function byHeight(data, scores) {
  const buckets = [[0, 7, "h<7"], [7, 10, "h7-9"], [10, 16, "h10-15"], [16, 30, "h16-29"], [30, 9999, "h>=30"]];
  const rows = buckets.map(([lo, hi, name]) => {
    const pos = [], neg = [];
    for (let i = 0; i < data.n; i += 1) if (data.hh[i] >= lo && data.hh[i] < hi) (data.label[i] ? pos : neg).push(scores[i]);
    neg.sort((a, b) => b - a);
    const t = neg[Math.floor(0.01 * neg.length)] ?? 0;
    return `${name} n+${pos.length} n-${neg.length} TPR@1% ${pos.length ? ((100 * pos.filter((s) => s > t).length) / pos.length).toFixed(1) : "-"}%`;
  });
  console.log(`  by height: ${rows.join(" | ")}`);
  const lossy = [0, 1, 2, 3].map((l) => { const pos = []; const neg = []; for (let i = 0; i < data.n; i += 1) { if (data.label[i] && data.lossy[i] === l) pos.push(scores[i]); if (!data.label[i]) neg.push(scores[i]); } neg.sort((a, b) => b - a); const t = neg[Math.floor(0.01 * neg.length)] ?? 0; return `lossy${l} ${pos.length ? ((100 * pos.filter((s) => s > t).length) / pos.length).toFixed(1) : "-"}%`; });
  const kinds = [0, 1, 3].map((k) => { const pos = []; const neg = []; for (let i = 0; i < data.n; i += 1) { if (data.kind[i] !== k) continue; (data.label[i] ? pos : neg).push(scores[i]); } neg.sort((a, b) => b - a); const t = neg[Math.floor(0.01 * neg.length)] ?? 0; return `kind${k} n+${pos.length} n-${neg.length} ${pos.length ? ((100 * pos.filter((s) => s > t).length) / pos.length).toFixed(1) : "-"}%`; });
  console.log(`  ${lossy.join(" ")} | ${kinds.join(" ")}`);
}
for (let epoch = 0; epoch < epochs; epoch += 1) {
  const t0 = performance.now();
  opt.setLr(2e-3 * 0.5 * (1 + Math.cos((Math.PI * epoch) / epochs)) + 5e-5);
  for (let i = train.n - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); const tmp = order[i]; order[i] = order[j]; order[j] = tmp; }
  let loss = 0, seen = 0;
  for (let b = 0; b < maxPerEpoch; b += 1) {
    const i = order[b];
    inputOf(train, i, input);
    loss += opt.addSample(input, train.label[i], train.weight[i]);
    seen += 1;
    if (seen % batch === 0) opt.step(batch);
  }
  console.log(`epoch ${epoch} loss ${(loss / seen).toFixed(4)} ${((performance.now() - t0) / 1000).toFixed(0)}s`);
  report("  val", val);
}
const valScores = report("VAL", val);
byHeight(val, valScores);
const testScores = report("TEST", test);
byHeight(test, testScores);
fs.writeFileSync(outPath, JSON.stringify({ channels, inputs, hidden, w1: model.w1 ? Array.from(model.w1) : null, b1: model.b1 ? Array.from(model.b1) : null, w2: Array.from(model.w2), b2: Array.from(model.b2) }));

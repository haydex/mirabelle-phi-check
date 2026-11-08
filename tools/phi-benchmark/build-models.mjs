// Writes src/features/phi/textModels.js from the trained models. usage: node build-models.mjs <char.json> <line.json> <out.js> [min] [strong] [full]
import fs from "node:fs";
const [charPath, linePath, outPath, minE = "2.5", strongE = "5", fullE = "8"] = process.argv.slice(2);
const char = JSON.parse(fs.readFileSync(charPath));
const line = JSON.parse(fs.readFileSync(linePath));
const toBase64 = (typed) => Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength).toString("base64");
const quantize = (values, Type, top) => {
  const peak = values.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9);
  const scale = peak / top;
  return { scale, data: Type.from(values, (v) => Math.round(v / scale)) };
};
const w1 = quantize(char.w1, Int8Array, 127), b1 = quantize(char.b1, Int16Array, 32767), w2 = quantize(char.w2, Int16Array, 32767), b2 = quantize(char.b2, Int16Array, 32767);
const list = (a) => `[\n${a.map((v) => `    ${Number(v.toFixed(4))},`).join("\n")}\n  ]`;
fs.writeFileSync(outPath, `/**
 * The burned-in text detector's trained numbers. Generated: don't edit by hand.
 * tools/phi-benchmark/README.md says how they're made, and docs/phi-check.md what
 * they were measured on. No image data is in here, only the models' weights,
 * trained on TCIA's MIDI-B-Curated-Validation (CC BY 4.0,
 * https://doi.org/10.7937/cf2p-aw56). The README has the citation it requires.
 */

const decodeBase64 = (text) => {
  const bytes = atob(text);
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) out[i] = bytes.charCodeAt(i);
  return out.buffer;
};
const scaled = (typed, scale) => Float32Array.from(typed, (v) => v * scale);

// Does a shape look like a character? One hidden layer of ${char.hidden} units over ${char.inputs} inputs:
// the shape on a grid, plus a few measurements of it. Stored as bytes.
export const CHARACTER_MODEL = {
  hidden: ${char.hidden},
  inputs: ${char.inputs},
  w1: scaled(
    new Int8Array(
      decodeBase64(
        "${toBase64(w1.data)}",
      ),
    ),
    ${w1.scale},
  ),
  b1: scaled(
    new Int16Array(
      decodeBase64(
        "${toBase64(b1.data)}",
      ),
    ),
    ${b1.scale},
  ),
  w2: scaled(
    new Int16Array(
      decodeBase64(
        "${toBase64(w2.data)}",
      ),
    ),
    ${w2.scale},
  ),
  b2: scaled(new Int16Array(decodeBase64("${toBase64(b2.data)}")), ${b2.scale}),
  input: new Float32Array(${char.inputs}),
};

// Is a line of such shapes text? A logistic model over lineFeatureVector.
export const LINE_MODEL = {
  mu: ${list(line.mu)},
  sd: ${list(line.sd)},
  w: ${list(line.w)},
  b: ${Number(line.b.toFixed(4))},
};

// The line model's output: below MIN a line isn't reported, at STRONG it scores
// "likely", and at FULL it scores 1.
export const MIN_EVIDENCE = ${minE};
export const STRONG_EVIDENCE = ${strongE};
export const FULL_EVIDENCE = ${fullE};
`);
console.log(`wrote ${outPath}: ${(fs.statSync(outPath).size / 1024).toFixed(0)} KB`);

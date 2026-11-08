// Renders invented text with Chrome's rasteriser into a corpus: alpha masks plus each glyph's extent.
// Excludes the 12 fonts the benchmark's masks/ use, so the injection score is on fonts the classifier never saw.
// usage: node render-corpus.mjs <lines> <outPrefix> <train|held> [seed]
import fs from "node:fs";
import { chromium } from "playwright-core";
const [linesArg = "2000", outPrefix = "data/corpus", which = "train", seedArg = "777"] = process.argv.slice(2);
const TRAIN_FONTS = ["Helvetica Neue", "Avenir", "Avenir Next", "Avenir Next Condensed", "Futura", "Gill Sans", "Optima", "Geneva", "Microsoft Sans Serif", "DIN Condensed", "PT Sans", "PT Sans Narrow", "PT Serif", "Courier", "Times", "Baskerville", "Didot", "Hoefler Text", "Cochin", "Charter", "Iowan Old Style", "Rockwell", "American Typewriter", "Arial Black", "Arial Rounded MT Bold", "Impact", "Skia", "Seravek", "Sukhumvit Set", "STIX Two Text", "Copperplate", "Comic Sans MS", "SF Mono", "SF Pro Text", "Kohinoor Devanagari", "Noto Sans Kannada", "Apple SD Gothic Neo", "Hiragino Sans", "Athelas", "Big Caslon"];
const HELD_FONTS = ["Lucida Grande", "PT Mono", "Palatino", "DIN Alternate", "Marion", "Tamil Sangam MN"];
const FONTS = which === "held" ? HELD_FONTS : TRAIN_FONTS;
let seed = Number(seedArg) >>> 0;
const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const pick = (a) => a[Math.floor(rand() * a.length)];
const randint = (a, b) => a + Math.floor(rand() * (b - a + 1));
const UP = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", LO = "abcdefghijklmnopqrstuvwxyz", DIG = "0123456789";
const CV = "BCDFGHJKLMNPRSTVWZ", VW = "AEIOUY";
const nonsense = (n) => { let s = ""; for (let i = 0; i < n; i++) s += i % 2 ? pick(VW) : pick(CV); return s; };
const cap = (s) => s[0] + s.slice(1).toLowerCase();
const digits = (n) => { let s = ""; for (let i = 0; i < n; i++) s += pick(DIG); return s; };
const pad = (n) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const uniform = (set, n) => { let s = ""; for (let i = 0; i < n; i++) s += pick(set); return s; };
const GENERATORS = [
  () => `${nonsense(randint(3, 8))}, ${nonsense(randint(3, 7))}`,
  () => `${nonsense(randint(3, 8))}^${nonsense(randint(3, 7))}`,
  () => `${cap(nonsense(randint(3, 8)))} ${cap(nonsense(randint(3, 9)))}`,
  () => `${pad(randint(1, 28))}/${pad(randint(1, 12))}/${randint(1930, 2030)}`,
  () => `${randint(1930, 2030)}-${pad(randint(1, 12))}-${pad(randint(1, 28))}`,
  () => `${pad(randint(1, 28))}-${pick(MONTHS)}-${randint(1930, 2030)}`,
  () => `${pad(randint(0, 23))}:${pad(randint(0, 59))}:${pad(randint(0, 59))}`,
  () => `${pick(["MRN", "ID", "ACC", "PID", "No"])} ${digits(randint(4, 10))}`,
  () => digits(randint(2, 12)),
  () => uniform(UP, randint(2, 4)),
  () => uniform(UP + DIG, randint(2, 8)),
  () => uniform(LO, randint(3, 10)),
  () => uniform(UP + LO + DIG, randint(3, 16)),
  () => `${uniform(UP, randint(2, 3))} ${uniform(UP + DIG, randint(2, 6))}`,
  () => `${cap(nonsense(randint(4, 9)))} ${pick(["Hospital", "Clinic", "Radiology", "Imaging", "Medical Ctr"])}`,
  () => `${digits(randint(2, 3))}${pick(["Y", "M", "F", " kV", " mA", " mm"])}`,
];
const SIZES = [[7, 2], [8, 4], [9, 5], [10, 6], [11, 6], [12, 7], [13, 6], [14, 6], [15, 4], [16, 5], [18, 5], [20, 5], [22, 4], [24, 4], [28, 3], [32, 3], [36, 2], [40, 2], [48, 2], [56, 1], [64, 1], [80, 1], [96, 1]];
const weightedSize = () => { const total = SIZES.reduce((n, [, w]) => n + w, 0); let r = rand() * total; for (const [size, w] of SIZES) { r -= w; if (r <= 0) return size; } return 12; };
const WEIGHTS = [[300, 2], [400, 6], [500, 1], [700, 3], [900, 1]];
const weightedWeight = () => { const total = WEIGHTS.reduce((n, [, w]) => n + w, 0); let r = rand() * total; for (const [weight, w] of WEIGHTS) { r -= w; if (r <= 0) return weight; } return 400; };
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage();
// Keep only fonts Chrome really has: a missing one falls back, measuring the same as the fallback.
const available = await page.evaluate((fonts) => {
  const ctx = document.createElement("canvas").getContext("2d");
  const width = (font) => { ctx.font = font; return ctx.measureText("QuickWafers 0123456789 MRNgy").width; };
  return fonts.filter((f) => width(`20px "${f}", monospace`) !== width("20px monospace") || width(`20px "${f}", serif`) !== width("20px serif"));
}, FONTS);
console.log(`fonts ${FONTS.length} available ${available.length}`);
const items = [];
for (let i = 0; i < Number(linesArg); i++) {
  items.push({ id: i, text: pick(GENERATORS)(), size: weightedSize(), font: pick(available), weight: weightedWeight(), italic: rand() < 0.08, spacing: rand() < 0.25 ? (rand() - 0.6) * 0.1 : 0 });
}
const alphaOut = fs.openSync(`${outPrefix}.alpha.bin`, "w");
const index = [];
let offset = 0;
for (let i = 0; i < items.length; i += 50) {
  const batch = items.slice(i, i + 50);
  const out = await page.evaluate((batch) => batch.map((it) => {
    const probe = document.createElement("canvas").getContext("2d");
    const fontCss = `${it.italic ? "italic " : ""}${it.weight} ${it.size}px "${it.font}"`;
    probe.font = fontCss;
    const spacingPx = it.spacing * it.size;
    const advance = [0];
    for (let k = 1; k <= it.text.length; k++) advance.push(probe.measureText(it.text.slice(0, k)).width + spacingPx * k);
    const pad = Math.ceil(it.size * 0.3) + 2;
    const w = Math.ceil(advance[it.text.length]) + 2 * pad, h = Math.ceil(it.size * 1.5) + 2;
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.fillStyle = "#000"; x.fillRect(0, 0, w, h); x.fillStyle = "#fff"; x.font = fontCss; x.textBaseline = "top";
    // Whole-string rasterising when letters aren't respaced, so kerning and subpixel placement are the rasteriser's own.
    if (spacingPx === 0) x.fillText(it.text, pad, 1); else for (let k = 0; k < it.text.length; k++) x.fillText(it.text[k], pad + advance[k], 1);
    const d = x.getImageData(0, 0, w, h).data;
    const row = new Uint8Array(w * h);
    for (let p = 0; p < row.length; p++) row[p] = d[p * 4];
    let s = ""; for (let p = 0; p < row.length; p += 8192) s += String.fromCharCode(...row.subarray(p, p + 8192));
    return { w, h, b64: btoa(s), advance, pad };
  }), batch);
  out.forEach((m, k) => {
    const it = batch[k];
    const bytes = Buffer.from(m.b64, "base64");
    fs.writeSync(alphaOut, bytes);
    index.push({ id: it.id, offset, w: m.w, h: m.h, pad: m.pad, size: it.size, weight: it.weight, italic: it.italic, font: available.indexOf(it.font), text: it.text, advance: m.advance.map((v) => +v.toFixed(2)) });
    offset += bytes.length;
  });
}
fs.closeSync(alphaOut);
fs.writeFileSync(`${outPrefix}.index.json`, JSON.stringify({ fonts: available, items: index }));
await browser.close();
console.log(`lines ${index.length} bytes ${offset}`);
process.exit(0);

// A library of text masks from a real font rasteriser: invented strings, many fonts and sizes, smooth and aliased (like a scanner's bitmap font).
import fs from "node:fs";
import { chromium } from "playwright-core";
const FONTS = ["Arial", "Helvetica", "Courier New", "Menlo", "Monaco", "Times New Roman", "Verdana", "Tahoma", "Trebuchet MS", "Georgia", "Arial Narrow", "Andale Mono"];
const STRINGS = {
  // All invented, and meant to look it: ZZ names, the year 1900, counting digits, a ZZ hospital.
  long: ["ZZKELLER, ANNA 01/23/1900", "MRN 1234567  ACC 98765", "ZZ Test Medical Ctr", "DOE^JANE  F  067Y", "ZZ QUILL 12-Mar-1900 10:44", "ID: 1234-56  DOB 01/23/1900", "ZZ TEST HOSPITAL RADIOLOGY"],
  medium: ["ZZKELLER ANNA", "MRN 1234567", "01/23/1900", "DOE^JANE", "12:44:08", "PORTABLE", "TECH: JB", "PA ERECT"],
  short: ["QUILL", "JDS", "ABC", "1900", "AP", "JB"],
  single: ["R", "L"],
};
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 80, 96, 128];
let seed = 12345; const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; const pick = (a) => a[Math.floor(rand() * a.length)];
const items = [];
for (const size of SIZES) for (const [kind, strings] of Object.entries(STRINGS)) for (let n = 0; n < (kind === "single" ? 3 : 8); n++) {
  items.push({ id: items.length, kind, text: pick(strings), size, font: pick(FONTS), weight: rand() < 0.3 ? 700 : 400, aliased: rand() < 0.4 });
}
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage();
const index = [];
for (let i = 0; i < items.length; i += 40) {
  const batch = items.slice(i, i + 40);
  const out = await page.evaluate((batch) => batch.map((it) => {
    const probe = document.createElement("canvas").getContext("2d");
    probe.font = `${it.weight} ${it.size}px "${it.font}"`;
    const w = Math.ceil(probe.measureText(it.text).width) + 4, h = Math.ceil(it.size * 1.4) + 2;
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.fillStyle = "#000"; x.fillRect(0, 0, w, h); x.fillStyle = "#fff"; x.font = probe.font; x.textBaseline = "top"; x.fillText(it.text, 2, 1);
    const d = x.getImageData(0, 0, w, h).data;
    let s = ""; const row = new Uint8Array(w * h);
    for (let p = 0; p < row.length; p++) row[p] = it.aliased ? (d[p * 4] >= 128 ? 255 : 0) : d[p * 4];
    for (let p = 0; p < row.length; p += 8192) s += String.fromCharCode(...row.subarray(p, p + 8192));
    return { w, h, b64: btoa(s) };
  }), batch);
  out.forEach((m, k) => { const it = batch[k]; const bytes = Buffer.from(m.b64, "base64"); let x0 = m.w, y0 = m.h, x1 = -1, y1 = -1; for (let y = 0; y < m.h; y++) for (let xx = 0; xx < m.w; xx++) if (bytes[y * m.w + xx] > 60) { x0 = Math.min(x0, xx); x1 = Math.max(x1, xx); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } fs.writeFileSync(`masks/${it.id}.bin`, bytes); index.push({ id: it.id, kind: it.kind, size: it.size, weight: it.weight, aliased: it.aliased, chars: it.text.replace(/\s/g, "").length, w: m.w, h: m.h, x0, y0, x1, y1, inkH: y1 - y0 + 1, inkW: x1 - x0 + 1 }); });
}
fs.writeFileSync("masks/index.json", JSON.stringify(index));
await browser.close();
console.log(`${index.length} masks`);
process.exit(0);

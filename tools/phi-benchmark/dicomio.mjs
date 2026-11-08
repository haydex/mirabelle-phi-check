// Reads pixels and only technical header fields. Nothing here prints or returns patient values.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { isMainThread } from "node:worker_threads";
const require = createRequire(new URL("../../package.json", import.meta.url));
export const dicomParser = require("dicom-parser");
const jpeg = createRequire(import.meta.url)("jpeg-js");

// A failed read's error names the file, and a folder or a file name within a series can say who it's
// about. So the error that leaves here, and any that stops a tool, tells only what kind it was.
export function parseFile(file) {
  let bytes;
  try { bytes = fs.readFileSync(file); } catch (error) { throw new Error(`couldn't read a data file (${error?.code ?? error?.constructor?.name})`); }
  return dicomParser.parseDicom(new Uint8Array(bytes));
}
if (isMainThread) {
  for (const event of ["uncaughtException", "unhandledRejection"]) {
    process.on(event, (error) => { console.error(`stopped by ${error?.constructor?.name ?? typeof error}; details withheld, as they can name a data file`); process.exit(1); });
  }
}

export function walkDicom(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkDicom(p));
    else if (e.name.toLowerCase().endsWith(".dcm")) out.push(p);
  }
  return out.sort();
}

export function technical(ds) {
  const rows = ds.uint16("x00280010"), cols = ds.uint16("x00280011");
  return {
    rows, cols,
    frames: Number(ds.intString("x00280008") ?? 1) || 1,
    spp: ds.uint16("x00280002") ?? 1,
    bits: ds.uint16("x00280100") ?? 16,
    signed: (ds.uint16("x00280103") ?? 0) === 1,
    planar: ds.uint16("x00280006") ?? 0,
    photometric: (ds.string("x00280004") ?? "").trim(),
    ts: ds.string("x00020010") ?? "1.2.840.10008.1.2",
    modality: (ds.string("x00080060") ?? "").trim(),
  };
}

const UNCOMPRESSED = new Set(["1.2.840.10008.1.2", "1.2.840.10008.1.2.1", "1.2.840.10008.1.2.2", "1.2.840.10008.1.2.1.99"]);
const JPEG_BASELINE = new Set(["1.2.840.10008.1.2.4.50", "1.2.840.10008.1.2.4.51"]);
const RLE = "1.2.840.10008.1.2.5";

function rleDecode(frame, rows, cols, spp, bytesPerSample) {
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const segments = view.getInt32(0, true);
  const offsets = Array.from({ length: segments }, (_, i) => view.getInt32(4 + i * 4, true));
  const count = rows * cols;
  const out = new Uint8Array(count * spp * bytesPerSample);
  for (let s = 0; s < segments; s++) {
    const sample = Math.floor(s / bytesPerSample);
    const byteIndex = bytesPerSample - 1 - (s % bytesPerSample); // RLE stores the most significant byte first
    let at = offsets[s];
    const end = s + 1 < segments ? offsets[s + 1] : frame.length;
    let px = 0;
    while (at < end && px < count) {
      const n = (frame[at++] << 24) >> 24;
      if (n >= 0) {
        for (let i = 0; i <= n && px < count; i++) { out[(px++ * spp + sample) * bytesPerSample + byteIndex] = frame[at++]; }
      } else if (n !== -128) {
        const v = frame[at++];
        for (let i = 0; i <= -n && px < count; i++) { out[(px++ * spp + sample) * bytesPerSample + byteIndex] = v; }
      }
    }
  }
  return out;
}

function typed(bytes, tech) {
  const { bits, signed } = tech;
  if (bits === 8) return bytes;
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return signed ? new Int16Array(copy) : new Uint16Array(copy);
}

function fragmentFrame(ds, element, frameIndex, frames) {
  // A single frame is all the fragments, and its offset table is usually empty, which readEncapsulatedImageFrame refuses.
  if (frames === 1) {
    return dicomParser.readEncapsulatedPixelDataFromFragments(ds, element, 0, element.fragments.length);
  }
  if (element.basicOffsetTable?.length) {
    return dicomParser.readEncapsulatedImageFrame(ds, element, frameIndex);
  }
  if (element.fragments.length === frames) {
    return dicomParser.readEncapsulatedPixelDataFromFragments(ds, element, frameIndex, 1);
  }
  const table = dicomParser.createJPEGBasicOffsetTable(ds, element);
  return dicomParser.readEncapsulatedImageFrame(ds, element, frameIndex, table);
}

function toRgbFromYbr(px, count, spp) {
  for (let i = 0; i < count; i++) {
    const a = i * spp, y = px[a], cb = px[a + 1], cr = px[a + 2];
    px[a] = Math.max(0, Math.min(255, y + 1.402 * (cr - 128)));
    px[a + 1] = Math.max(0, Math.min(255, y - 0.344136 * (cb - 128) - 0.714136 * (cr - 128)));
    px[a + 2] = Math.max(0, Math.min(255, y + 1.772 * (cb - 128)));
  }
  return px;
}

function deplanarize(px, count) {
  const out = new px.constructor(count * 3);
  for (let i = 0; i < count; i++) { out[i * 3] = px[i]; out[i * 3 + 1] = px[count + i]; out[i * 3 + 2] = px[2 * count + i]; }
  return out;
}

function paletteToRgb(ds, px, count) {
  const read = (tag) => {
    const el = ds.elements[tag];
    if (!el) return null;
    const desc = [ds.uint16(`${tag.slice(0, 5)}1${tag.slice(6, 7)}0${tag.slice(8)}`, 0)];
    return { el };
  };
  const lut = (data, desc) => {
    const entries = ds.uint16(desc, 0) || 65536, first = ds.int16(desc, 1) ?? 0, depth = ds.uint16(desc, 2);
    const el = ds.elements[data];
    const raw = new Uint16Array(entries);
    for (let i = 0; i < entries; i++) raw[i] = depth > 8 ? ds.uint16(data, i) >> 8 : el ? ds.byteArray[el.dataOffset + i] : 0;
    return { raw, first, entries };
  };
  const r = lut("x00281201", "x00281101"), g = lut("x00281202", "x00281102"), b = lut("x00281203", "x00281103");
  const out = new Uint8Array(count * 3);
  const at = (t, v) => t.raw[Math.max(0, Math.min(t.entries - 1, v - t.first))];
  for (let i = 0; i < count; i++) { out[i * 3] = at(r, px[i]); out[i * 3 + 1] = at(g, px[i]); out[i * 3 + 2] = at(b, px[i]); }
  return out;
}

/**
 * One frame's pixels as the viewer would hand them to the detector.
 * @returns {{pixels, width, height, samplesPerPixel} | null} null for an encoding this reader can't decode
 */
export function readFrame(ds, frameIndex = 0, tech = technical(ds)) {
  const element = ds.elements.x7fe00010;
  if (!element || !tech.rows || !tech.cols) return null;
  const count = tech.rows * tech.cols;
  let px;
  if (UNCOMPRESSED.has(tech.ts)) {
    const bytesPerFrame = count * tech.spp * (tech.bits >> 3);
    const start = element.dataOffset + bytesPerFrame * frameIndex;
    if (start + bytesPerFrame > ds.byteArray.length) return null;
    px = typed(ds.byteArray.subarray(start, start + bytesPerFrame), tech);
    if (tech.spp === 3 && tech.planar === 1) px = deplanarize(px, count);
  } else if (JPEG_BASELINE.has(tech.ts)) {
    const decoded = jpeg.decode(fragmentFrame(ds, element, frameIndex, tech.frames), { useTArray: true, formatAsRGBA: false, maxMemoryUsageInMB: 2048, maxResolutionInMP: 200 });
    px = decoded.data; // jpeg-js has already converted to RGB (or grey)
    if (tech.spp === 1 && decoded.data.length === count * 3) { const g = new Uint8Array(count); for (let i = 0; i < count; i++) g[i] = decoded.data[i * 3]; px = g; }
    if (tech.spp === 3) return { pixels: px, width: tech.cols, height: tech.rows, samplesPerPixel: 3 };
  } else if (tech.ts === RLE) {
    const raw = rleDecode(fragmentFrame(ds, element, frameIndex, tech.frames), tech.rows, tech.cols, tech.spp, tech.bits >> 3);
    px = typed(raw, tech);
  } else {
    return null;
  }
  if (tech.photometric.startsWith("YBR_FULL") && tech.spp === 3) px = toRgbFromYbr(Uint8Array.from(px), count, 3);
  if (tech.photometric === "PALETTE COLOR") return { pixels: paletteToRgb(ds, px, count), width: tech.cols, height: tech.rows, samplesPerPixel: 3 };
  return { pixels: px, width: tech.cols, height: tech.rows, samplesPerPixel: tech.spp };
}

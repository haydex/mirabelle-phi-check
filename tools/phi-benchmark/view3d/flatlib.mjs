// Shared by the flattened-view tools. Reads pixels and geometry only; nothing here
// prints or returns a tag value, a file name or a picture.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { dicomParser, parseFile, technical, readFrame, walkDicom } from "../dicomio.mjs";

const REPO_PHI = new URL("../../../src/features/phi", import.meta.url).pathname;

// The repo's own flattening code, read fresh so these tools follow any change to it.
// It imports "./headZone" without an extension, which node can't resolve, so a copy
// with that one line rewritten goes under results/.
export async function loadProjectionCode(workDir = "results/view3d-src") {
  fs.mkdirSync(workDir, { recursive: true });
  const headTo = path.resolve(workDir, `headZone.${process.pid}.mjs`);
  const projTo = path.resolve(workDir, `volumeProjections.${process.pid}.mjs`);
  fs.writeFileSync(headTo, fs.readFileSync(path.join(REPO_PHI, "headZone.js"), "utf8"));
  const source = fs
    .readFileSync(path.join(REPO_PHI, "volumeProjections.js"), "utf8")
    .replace(/from "\.\/headZone"/, `from ${JSON.stringify(pathToFileURL(headTo).href)}`);
  fs.writeFileSync(projTo, source);
  return import(pathToFileURL(projTo).href);
}

export async function loadDetector(file, name) {
  const copy = path.resolve(`results/view3d-${name}.detector.mjs`);
  fs.copyFileSync(file, copy);
  return { copy, ...(await import(pathToFileURL(copy).href)) };
}

const floats = (ds, tag, count) => {
  if (!ds.elements[tag]) return null;
  const out = [];
  for (let i = 0; i < count; i += 1) out.push(ds.floatString(tag, i));
  return out.every(Number.isFinite) ? out : null;
};

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dotted = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function encodingClass(ts) {
  if (["1.2.840.10008.1.2", "1.2.840.10008.1.2.1", "1.2.840.10008.1.2.2", "1.2.840.10008.1.2.1.99"].includes(ts)) return "raw";
  if (["1.2.840.10008.1.2.4.50", "1.2.840.10008.1.2.4.51"].includes(ts)) return "jpegBaseline";
  if (ts === "1.2.840.10008.1.2.5") return "rle";
  return "otherCompressed";
}

function headerOf(file) {
  const bytes = new Uint8Array(fs.readFileSync(file));
  return dicomParser.parseDicom(bytes, { untilTag: "x7fe00010" });
}

// A series as the viewer's volume would hold it, or the reason it wouldn't be one.
export function volumeOfSeries(dir, { allowRepeats = false } = {}) {
  const files = walkDicom(dir);
  const slices = [];
  let first = null;
  let encoding = null;
  for (const file of files) {
    const ds = headerOf(file);
    const tech = technical(ds);
    if (tech.frames > 1) return { skip: "multiframe", fileCount: files.length };
    const iop = floats(ds, "x00200037", 6);
    const ipp = floats(ds, "x00200032", 3);
    if (!iop || !ipp) return { skip: "noGeometry", fileCount: files.length };
    const ps = floats(ds, "x00280030", 2) ?? [1, 1];
    const slope = ds.floatString("x00281053") ?? 1;
    const intercept = ds.floatString("x00281052") ?? 0;
    if (!first) {
      first = { iop, ps, rows: tech.rows, cols: tech.cols, modality: tech.modality, bits: tech.bits, signed: tech.signed };
      encoding = encodingClass(tech.ts);
    }
    if (tech.rows !== first.rows || tech.cols !== first.cols) return { skip: "mixedSize", fileCount: files.length };
    if (iop.some((v, i) => Math.abs(v - first.iop[i]) > 1e-3)) return { skip: "mixedOrientation", fileCount: files.length };
    slices.push({ file, ipp, slope, intercept });
  }
  if (!first) return { skip: "noFiles", fileCount: 0 };
  const rowCos = first.iop.slice(0, 3);
  const colCos = first.iop.slice(3, 6);
  const normal = cross(rowCos, colCos);
  for (const s of slices) s.along = dotted(s.ipp, normal);
  slices.sort((a, b) => a.along - b.along);
  const gaps = [];
  for (let i = 1; i < slices.length; i += 1) gaps.push(slices[i].along - slices[i - 1].along);
  const sorted = [...gaps].sort((a, b) => a - b);
  const typicalGap = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const duplicates = gaps.filter((g) => g < 1e-3).length;
  if (!allowRepeats && slices.length > 1 && duplicates > 0) return { skip: "repeatedPositions", fileCount: files.length, duplicates };
  const zSpacing = slices.length > 1 ? (slices.at(-1).along - slices[0].along) / (slices.length - 1) : 1;
  const uneven = typicalGap > 0 && sorted.at(-1) > typicalGap * 1.5;
  return {
    modality: first.modality,
    bits: first.bits,
    signed: first.signed,
    encoding,
    dimensions: [first.cols, first.rows, slices.length],
    // Pixel Spacing is [between rows, between columns].
    spacing: [first.ps[1], first.ps[0], zSpacing],
    direction: [...rowCos, ...colCos, ...normal],
    slices,
    uneven,
    fileCount: files.length,
  };
}

// One slice's values as the viewer's image holds them: the modality's scaling applied.
export function slicePixels(entry, expected) {
  const ds = parseFile(entry.file);
  const tech = technical(ds);
  const frame = readFrame(ds, 0, tech);
  if (!frame || frame.samplesPerPixel !== 1 || frame.pixels.length !== expected) return null;
  const { pixels } = frame;
  const { slope, intercept } = entry;
  if (slope === 1 && intercept === 0) return pixels;
  const out = new Float32Array(pixels.length);
  for (let i = 0; i < pixels.length; i += 1) out[i] = pixels[i] * slope + intercept;
  return out;
}

// A hit's stroke pixels and their depths, chosen the repo's way, and how flat they lie.
// A gate on these could use numbers the scanner already holds.
export function strokeDepthStats(view, picture, box, spacing, strokeShare = 0.6) {
  const { width, height, values, depths, flipAcross, flipDown } = view;
  const fromX = (x) => (flipAcross ? width - 1 - x : x);
  const fromRow = (row) => (flipDown ? height - 1 - row : row);
  const rowOf = (y) => Math.floor(y / picture.stretch);
  const xs = [fromX(box.x), fromX(box.x + box.width - 1)];
  const rs = [fromRow(rowOf(box.y)), fromRow(rowOf(box.y + box.height - 1))];
  const [ax0, ax1] = [Math.min(...xs), Math.max(...xs)];
  const [dn0, dn1] = [Math.min(...rs), Math.max(...rs)];
  let low = Infinity;
  let high = -Infinity;
  for (let d = dn0; d <= dn1; d += 1) for (let a = ax0; a <= ax1; a += 1) {
    const v = values[d * width + a];
    if (v < low) low = v;
    if (v > high) high = v;
  }
  const cutoff = low + strokeShare * (high - low);
  const points = [];
  const isStroke = new Map();
  for (let d = dn0; d <= dn1; d += 1) for (let a = ax0; a <= ax1; a += 1) {
    const at = d * width + a;
    if (values[at] >= cutoff) { points.push([a, d, depths[at]]); isStroke.set(at, depths[at]); }
  }
  const n = points.length;
  if (!n) return null;
  const found = points.map((p) => p[2]).sort((p, q) => p - q);
  const median = found[Math.floor(n / 2)];
  const within = (r) => found.filter((f) => Math.abs(f - median) <= r).length / n;
  const depthMm = spacing[view.depth.axis];
  const p10 = found[Math.floor(n * 0.1)];
  const p90 = found[Math.floor((n - 1) * 0.9)];
  // The best slab: the most strokes within a given half-thickness of one depth.
  const slabShare = (half) => {
    let best = 0;
    let lo = 0;
    for (let hi = 0; hi < n; hi += 1) {
      while (found[hi] - found[lo] > 2 * half) lo += 1;
      if (hi - lo + 1 > best) best = hi - lo + 1;
    }
    return best / n;
  };
  // A plane through them, kept to its inliers, for a plate that isn't square-on.
  let plane = { a: 0, b: 0, c: found[Math.floor(n / 2)] };
  const residual = (p) => Math.abs(p[2] - (plane.a * p[0] + plane.b * p[1] + plane.c));
  const solve = (set) => {
    let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sz = 0, sxz = 0, syz = 0;
    for (const [x, y, z] of set) { sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; sz += z; sxz += x * z; syz += y * z; }
    const m = set.length;
    const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, m]];
    const B = [sxz, syz, sz];
    for (let i = 0; i < 3; i += 1) {
      let pivot = i;
      for (let r = i + 1; r < 3; r += 1) if (Math.abs(A[r][i]) > Math.abs(A[pivot][i])) pivot = r;
      if (Math.abs(A[pivot][i]) < 1e-9) return null;
      [A[i], A[pivot]] = [A[pivot], A[i]];
      [B[i], B[pivot]] = [B[pivot], B[i]];
      for (let r = i + 1; r < 3; r += 1) { const f = A[r][i] / A[i][i]; for (let c = i; c < 3; c += 1) A[r][c] -= f * A[i][c]; B[r] -= f * B[i]; }
    }
    const c = B[2] / A[2][2];
    const b = (B[1] - A[1][2] * c) / A[1][1];
    const a = (B[0] - A[0][1] * b - A[0][2] * c) / A[0][0];
    return { a, b, c };
  };
  let inliers = points.filter((p) => Math.abs(p[2] - median) <= 8);
  for (let round = 0; round < 4 && inliers.length >= 8; round += 1) {
    const next = solve(inliers);
    if (!next) break;
    plane = next;
    inliers = points.filter((p) => residual(p) <= Math.max(2, 8 - 2 * round));
  }
  const planeShare2 = points.filter((p) => residual(p) <= 2).length / n;
  const tilt = Math.hypot(plane.a * spacing[view.depth.axis] / spacing[view.across.axis], plane.b * spacing[view.depth.axis] / spacing[view.down.axis]);
  // How smoothly depth runs along the strokes.
  let pairs = 0;
  let close = 0;
  for (const [at, depth] of isStroke) {
    for (const next of [at + 1, at + width]) {
      const other = isStroke.get(next);
      if (other === undefined) continue;
      pairs += 1;
      if (Math.abs(other - depth) <= 1) close += 1;
    }
  }
  return {
    strokePx: n,
    p90p10: p90 - p10,
    p90p10Mm: +((p90 - p10) * depthMm).toFixed(1),
    within1: +within(1).toFixed(3),
    within2: +within(2).toFixed(3),
    within4: +within(4).toFixed(3),
    slab1: +slabShare(1).toFixed(3),
    slab2: +slabShare(2).toFixed(3),
    slab4: +slabShare(4).toFixed(3),
    slabMm3: +slabShare(Math.max(1, 3 / depthMm)).toFixed(3),
    planeShare2: +planeShare2.toFixed(3),
    tilt: +tilt.toFixed(2),
    smooth: pairs ? +(close / pairs).toFixed(3) : 0,
  };
}

export { technical, readFrame, walkDicom, parseFile, dicomParser };

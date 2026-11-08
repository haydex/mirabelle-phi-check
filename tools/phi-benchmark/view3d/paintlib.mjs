// Plans invented labels as voxels in a real volume, and patches them into a slice's file
// bytes in memory when it's served. Nothing is written to disk. Numbers only.
import fs from "node:fs";
import { dicomParser } from "../dicomio.mjs";
import { loadProjectionCode } from "./flatlib.mjs";
import { buildViews } from "./flat-core.mjs";

const { viewPicture } = await loadProjectionCode();
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const rng = (seed) => { let s = hash(String(seed)); return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; };

const maskIndex = () => JSON.parse(fs.readFileSync("masks/index.json"));

// A central run of slices, so spacing stays what the scanner gave.
export function windowed(vol, maxSlices) {
  const start = Math.max(0, Math.floor((vol.slices.length - maxSlices) / 2));
  const slices = vol.slices.slice(start, start + maxSlices);
  return { ...vol, slices, dimensions: [vol.dimensions[0], vol.dimensions[1], slices.length] };
}

function resample(m, bytes, rows, cols) {
  const alpha = new Float32Array(rows * cols);
  for (let r = 0; r < rows; r += 1) {
    const y0 = m.y0 + (r * m.inkH) / rows;
    const y1 = m.y0 + ((r + 1) * m.inkH) / rows;
    for (let c = 0; c < cols; c += 1) {
      const x0 = m.x0 + (c * m.inkW) / cols;
      const x1 = m.x0 + ((c + 1) * m.inkW) / cols;
      let sum = 0;
      let n = 0;
      for (let y = Math.floor(y0); y < Math.max(Math.ceil(y1), Math.floor(y0) + 1) && y < m.h; y += 1) {
        for (let x = Math.floor(x0); x < Math.max(Math.ceil(x1), Math.floor(x0) + 1) && x < m.w; x += 1) {
          sum += bytes[y * m.w + x];
          n += 1;
        }
      }
      alpha[r * cols + c] = n ? sum / n / 255 : 0;
    }
  }
  return alpha;
}

function levelsOf(view) {
  const finite = [];
  for (let i = 0; i < view.values.length; i += 3) if (Number.isFinite(view.values[i])) finite.push(view.values[i]);
  finite.sort((a, b) => a - b);
  return { low: finite[0], max: finite.at(-1), p999: finite[Math.floor(finite.length * 0.999)] };
}

function share(view, x0, r0, cols, rows, level) {
  const { width, height, values, flipAcross, flipDown } = view;
  let inside = 0;
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) {
    const fromX = flipAcross ? width - 1 - (x0 + c) : x0 + c;
    const fromRow = flipDown ? height - 1 - (r0 + r) : r0 + r;
    if (values[fromRow * width + fromX] > level) inside += 1;
  }
  return inside / (rows * cols);
}

function pickMask(index, kind, rowsWanted, colsFit, aspect, r) {
  const fits = index.filter((m) => m.kind === kind && m.inkH >= Math.min(rowsWanted * 1.5, 100) && (m.inkW / m.inkH) * aspect <= colsFit);
  return fits.length ? fits[Math.floor(r() * fits.length)] : null;
}

// A plate turned by `yawDeg` round the vertical axis through its centre. The text runs
// along the plate; `thickVoxels` is its thickness along the view's depth when square-on.
function strokesOf({ view, x0, r0, cols, rows, alpha, plateDepth, lowIsCamera, yawDeg, thickVoxels, spacing, dimensions }) {
  const acrossMm = spacing[view.across.axis];
  const depthMm = spacing[view.depth.axis];
  const theta = (yawDeg * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const halfThick = (thickVoxels * depthMm) / 2;
  const toCamera = lowIsCamera ? -1 : 1;
  const widthMm = cols * acrossMm;
  const xCentre = x0 + cols / 2;
  const xSpan = Math.ceil((Math.abs(widthMm / 2 * cos) + halfThick) / acrossMm) + 1;
  const depthSpan = Math.ceil((Math.abs(widthMm / 2 * sin) + halfThick) / depthMm) + 1;
  const depthCount = dimensions[view.depth.axis];
  const strokes = [];
  for (let r = 0; r < rows; r += 1) {
    const pictureRow = r0 + r;
    const fromRow = view.flipDown ? view.height - 1 - pictureRow : pictureRow;
    for (let x = Math.floor(xCentre - xSpan); x <= Math.ceil(xCentre + xSpan); x += 1) {
      if (x < 0 || x >= view.width) continue;
      for (let d = plateDepth - depthSpan; d <= plateDepth + depthSpan; d += 1) {
        if (d < 0 || d >= depthCount) continue;
        const dx = (x - xCentre) * acrossMm;
        const dz = (d - plateDepth) * depthMm * toCamera;
        const t = dx * cos + dz * sin;
        const s = -dx * sin + dz * cos;
        if (Math.abs(s) > halfThick) continue;
        const c = Math.floor(t / acrossMm + cols / 2);
        if (c < 0 || c >= cols) continue;
        const a = alpha[r * cols + c];
        if (a <= 0.02) continue;
        const fromX = view.flipAcross ? view.width - 1 - x : x;
        const ijk = [];
        ijk[view.across.axis] = fromX;
        ijk[view.down.axis] = fromRow;
        ijk[view.depth.axis] = d;
        strokes.push({ i: ijk[0], j: ijk[1], k: ijk[2], a });
      }
    }
  }
  return strokes;
}

// Lettering raised off the skin, following it: each stroke stands on the first voxel the
// ray meets, as a raised plastic label would.
function skinStrokes({ view, x0, r0, cols, rows, alpha, lowIsCamera, spacing, dimensions, plateDepth }, surface, raisedMm) {
  const depthMm = spacing[view.depth.axis];
  const raised = Math.max(1, Math.round(raisedMm / depthMm));
  const toCamera = lowIsCamera ? -1 : 1;
  const depthCount = dimensions[view.depth.axis];
  const strokes = [];
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) {
    const a = alpha[r * cols + c];
    if (a <= 0.02) continue;
    const fromX = view.flipAcross ? view.width - 1 - (x0 + c) : x0 + c;
    const fromRow = view.flipDown ? view.height - 1 - (r0 + r) : r0 + r;
    const seen = surface[fromRow * view.width + fromX];
    const base = seen >= 0 ? seen : plateDepth;
    for (let step = 1; step <= raised; step += 1) {
      const d = base + toCamera * step;
      if (d < 0 || d >= depthCount) continue;
      const ijk = [];
      ijk[view.across.axis] = fromX;
      ijk[view.down.axis] = fromRow;
      ijk[view.depth.axis] = d;
      strokes.push({ i: ijk[0], j: ijk[1], k: ijk[2], a });
    }
  }
  return strokes;
}

function cornersOf({ view, x0, r0, cols, rows, plateDepth, lowIsCamera, yawDeg, spacing }) {
  const acrossMm = spacing[view.across.axis];
  const depthMm = spacing[view.depth.axis];
  const theta = (yawDeg * Math.PI) / 180;
  const toCamera = lowIsCamera ? -1 : 1;
  const out = [];
  for (const [t, r] of [[-cols / 2, r0], [cols / 2, r0], [-cols / 2, r0 + rows], [cols / 2, r0 + rows]]) {
    const dxMm = t * acrossMm * Math.cos(theta);
    const dzMm = t * acrossMm * Math.sin(theta);
    const x = x0 + cols / 2 + dxMm / acrossMm;
    const d = plateDepth + (dzMm / depthMm) * toCamera;
    const fromX = view.flipAcross ? view.width - 1 - x : x;
    const fromRow = view.flipDown ? view.height - 1 - r : r;
    const ijk = [];
    ijk[view.across.axis] = fromX;
    ijk[view.down.axis] = fromRow;
    ijk[view.depth.axis] = d;
    out.push(ijk);
  }
  return out;
}

export function worldOf(vol, [i, j, k]) {
  const { direction, spacing, slices } = vol;
  const origin = slices[0].ipp;
  return [0, 1, 2].map((axis) => origin[axis] + i * spacing[0] * direction[axis] + j * spacing[1] * direction[3 + axis] + k * spacing[2] * direction[6 + axis]);
}

/**
 * Plans labels for a volume.
 * @param {object} vol from windowed()
 * @param {object[]} specs { name, kind, rowsAtLeast, mmAtLeast, valueKind, position, yawDeg }
 * @returns {{labels: object[], patches: Map<number, object[]>}}
 */
export function planLabels(vol, specs, seed) {
  const built = buildViews(vol, true);
  const { front, surface, lowIsCamera } = built;
  const { spacing, dimensions, modality } = vol;
  const picture = viewPicture(front, spacing);
  const levels = levelsOf(front);
  const r = rng(seed);
  const index = maskIndex();
  const acrossMm = spacing[front.across.axis];
  const downMm = spacing[front.down.axis];
  let closest = lowIsCamera ? Infinity : -Infinity;
  for (let i = 0; i < surface.length; i += 1) {
    const d = surface[i];
    if (d < 0) continue;
    if (lowIsCamera ? d < closest : d > closest) closest = d;
  }
  const depthCount = dimensions[front.depth.axis];
  if (!Number.isFinite(closest)) closest = lowIsCamera ? 4 : depthCount - 5;
  const baseDepth = lowIsCamera ? Math.max(closest - 3, 2) : Math.min(closest + 3, depthCount - 3);
  const silhouette = levels.low + 0.12 * (levels.p999 - levels.low);
  const valueOf = (kind) => {
    if (kind === "bright") return modality === "CT" ? Math.max(3000, levels.p999) : levels.max;
    if (modality === "CT") return 120;
    return levels.low + 0.4 * (levels.p999 - levels.low);
  };
  const taken = [];
  const labels = [];
  const patches = new Map();
  for (const spec of specs) {
    const labelRows = Math.max(spec.rowsAtLeast ?? 8, Math.round((spec.mmAtLeast ?? 16) / downMm));
    const aspect = labelRows * (downMm / acrossMm);
    const m = pickMask(index, spec.kind, labelRows, front.width * 0.8, aspect, r);
    if (!m) { labels.push({ ...spec, skipped: "noFit", labelRows }); continue; }
    const cols = Math.max(Math.round((m.inkW / m.inkH) * aspect), 3);
    let placed = null;
    for (let attempt = 0; attempt < 400 && !placed; attempt += 1) {
      const x0 = 2 + Math.floor(r() * Math.max(front.width - cols - 4, 1));
      const r0 = 2 + Math.floor(r() * Math.max(front.height - labelRows - 4, 1));
      const inside = share(front, x0, r0, cols, labelRows, silhouette);
      if (spec.position === "clear" ? inside > 0.3 : inside < 0.85) continue;
      // Labels well apart, so the detector can't merge two into one stronger block.
      const gap = Number(process.env.PAINT_GAP_ROWS ?? 4);
      const rect = { x: x0 - gap, y: r0 - gap, w: cols + 2 * gap, h: labelRows + 2 * gap };
      if (taken.some((o) => o.x < rect.x + rect.w && rect.x < o.x + o.w && o.y < rect.y + rect.h && rect.y < o.y + o.h)) continue;
      taken.push(rect);
      placed = { x0, r0, inside };
    }
    if (!placed) { labels.push({ ...spec, skipped: "noPlace", labelRows, cols }); continue; }
    const alpha = resample(m, fs.readFileSync(`masks/${m.id}.bin`), labelRows, cols);
    const value = valueOf(spec.valueKind);
    const noise = spec.valueKind === "soft" ? 0.01 * (levels.p999 - levels.low) : 0;
    const geometry = { view: front, x0: placed.x0, r0: placed.r0, cols, rows: labelRows, alpha, plateDepth: baseDepth, lowIsCamera, yawDeg: spec.yawDeg ?? 0, thickVoxels: 3, spacing, dimensions };
    const strokes = spec.shape === "skin" ? skinStrokes(geometry, surface, spec.raisedMm ?? 3) : strokesOf(geometry);
    for (const s of strokes) {
      if (!patches.has(s.k)) patches.set(s.k, []);
      patches.get(s.k).push({ at: s.j * dimensions[0] + s.i, a: s.a, value: value + (noise ? (r() + r() + r() + r() - 2) * 0.87 * noise : 0) });
    }
    if (spec.shape === "skin") {
      const under = [];
      for (let row = 0; row < labelRows; row += 1) for (let c = 0; c < cols; c += 1) {
        const fromX = front.flipAcross ? front.width - 1 - (placed.x0 + c) : placed.x0 + c;
        const fromRow = front.flipDown ? front.height - 1 - (placed.r0 + row) : placed.r0 + row;
        const seen = surface[fromRow * front.width + fromX];
        if (seen >= 0) under.push(seen);
      }
      under.sort((a, b) => a - b);
      if (under.length) geometry.plateDepth = under[Math.floor(under.length / 2)];
    }
    const corners = cornersOf(geometry).map((ijk) => worldOf(vol, ijk));
    labels.push({ ...spec, labelRows, cols, chars: m.chars, x0: placed.x0, r0: placed.r0, plateDepth: baseDepth, inside: +placed.inside.toFixed(2), stretch: picture.stretch, corners, truth: { x: placed.x0, y: placed.r0 * picture.stretch, width: cols, height: labelRows * picture.stretch } });
  }
  return { labels, patches, front: { width: front.width, height: front.height, stretch: picture.stretch } };
}

// Reads a slice from disk and, in memory only, writes the label's voxels into its pixels.
export function patchedSlice(entry, list, tech) {
  const body = fs.readFileSync(entry.file);
  if (!list?.length) return body;
  const ds = dicomParser.parseDicom(new Uint8Array(body.buffer, body.byteOffset, body.length));
  const start = ds.elements.x7fe00010.dataOffset;
  const { slope, intercept } = entry;
  const low = tech.signed ? -32768 : 0;
  const high = tech.signed ? 32767 : 65535;
  for (const { at, a, value } of list) {
    const offset = start + at * 2;
    const stored = tech.signed ? body.readInt16LE(offset) : body.readUInt16LE(offset);
    const real = stored * slope + intercept;
    const mixed = real * (1 - a) + value * a;
    const back = Math.min(high, Math.max(low, Math.round((mixed - intercept) / slope)));
    if (tech.signed) body.writeInt16LE(back, offset);
    else body.writeUInt16LE(back, offset);
  }
  return body;
}

export const LABEL_SPECS = {
  flat: [
    { name: "bright-over", kind: "medium", valueKind: "bright", position: "over", yawDeg: 0 },
    { name: "soft-over", kind: "medium", valueKind: "soft", position: "over", yawDeg: 0 },
    { name: "bright-over-long", kind: "long", valueKind: "bright", position: "over", yawDeg: 0 },
    { name: "soft-over-long", kind: "long", valueKind: "soft", position: "over", yawDeg: 0 },
    { name: "bright-clear", kind: "medium", valueKind: "bright", position: "clear", yawDeg: 0 },
    { name: "soft-clear", kind: "medium", valueKind: "soft", position: "clear", yawDeg: 0 },
  ],
  skin: [
    { name: "soft-skin", kind: "medium", valueKind: "soft", position: "over", yawDeg: 0, shape: "skin" },
    { name: "soft-skin-long", kind: "long", valueKind: "soft", position: "over", yawDeg: 0, shape: "skin" },
    { name: "bright-skin", kind: "medium", valueKind: "bright", position: "over", yawDeg: 0, shape: "skin" },
  ],
  oblique: [
    { name: "bright-over-45", kind: "medium", valueKind: "bright", position: "over", yawDeg: 45 },
    { name: "soft-over-45", kind: "medium", valueKind: "soft", position: "over", yawDeg: 45 },
    { name: "bright-over-long-45", kind: "long", valueKind: "bright", position: "over", yawDeg: 45 },
  ],
};

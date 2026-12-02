/**
 * A numbers-only readout of what the 3D pane is showing, for tuning the PHI check
 * on a real exam without anyone but its curator seeing it.
 *
 * A curator zooms the 3D pane onto something the check missed, such as lettering
 * stitched on clothing, and runs this from the browser's console:
 *
 *   copy(await mirabellePhiNumbers())
 *
 * It looks along the pane's own line of sight, builds a few pictures of the
 * surface there (how far it stands proud, how dense it is, what lies before the
 * body) and says how each one fares with the detector and the reader. What comes
 * back is counts, sizes in millimetres, densities, scores and the reader's
 * verdicts. No pixel, no picture and no word that was read is in it, and nothing
 * leaves the page but what the curator pastes.
 *
 * Development builds only: see index.js.
 */

import { cornerstone, isCornerstoneStarted } from "@/engine/cornerstoneLink";

const NEEDS_CORNERSTONE =
  "The readout reads Cornerstone's panes, and Cornerstone isn't loaded. Set Settings > Viewing > Viewer to Cornerstone, open the exam again, then copy it again.";
import { Enums } from "@/engine/enums";

import { nativePanes } from "@/engine/panes";

import { detectTextInWorker, stitchingFactsOf } from "./phiScanner";
import { getPhiSnapshot } from "./phiStore";
import {
  patchNumbers,
  strokePatchesIn,
  thinRaisedMask,
} from "./stitchedLettering";
import { readTextFacts } from "./textReading";
import { blobsOf, isRowOfDiscs } from "./viewHits";
import { LETTERING_LEVELS_HU } from "./volumeProjections";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { cache, getRenderingEngines, metaData } = cornerstone;

const READOUT_VERSION = 8;
const AIR_HU = -1000;
// A coarse walk finds where anything starts, then a fine one reads the surface.
const MATTER_HU = -820;
const BACK_UP_MM = 4;
const FINE_WINDOW_MM = 44;
const FINE_STEP_VOXELS = 0.4;
const MAX_GRID_SIDE = 640;
// The surface as the All-Layers presets draw it: nothing under SOFT_LOW_HU, solid
// from SOFT_HIGH_HU.
const SOFT_LOW_HU = -850;
const SOFT_HIGH_HU = -600;
const SURFACE_LEVELS_HU = [-900, -800, -700, -600, -450, -300, -150];
const BODY_MIN_HU = -150;
const BODY_THICK_MM = 8;
const SKIN_BLUR_MM = 1.5;
const DENSITY_DEPTH_MM = 2;
const RELIEF_WINDOW_MM = 12;
const RELIEF_CLIP_MM = 1.5;
const RAISED_MM = 0.3;
const MAX_HITS_DESCRIBED = 6;
const MAX_PATCHES_TOLD = 12;
const MAX_PATCHES_TOLD_A_LEVEL = 5;
const MIN_INK_TOLD_MM = 15;
const PERCENTILES = [1, 5, 25, 50, 75, 95, 99];

const round = (value, digits = 2) =>
  Number.isFinite(value) ? Number(value.toFixed(digits)) : null;

function percentilesOf(values, digits = 2) {
  const sorted = Float32Array.from(values).filter(Number.isFinite).sort();
  if (sorted.length === 0) return null;
  const at = (percent) =>
    sorted[
      Math.min(sorted.length - 1, Math.floor((percent / 100) * sorted.length))
    ];
  return Object.fromEntries(
    PERCENTILES.map((percent) => [`p${percent}`, round(at(percent), digits)]),
  );
}

function find3dPane() {
  for (const engine of getRenderingEngines() ?? []) {
    for (const viewport of engine.getViewports()) {
      const is3d = viewport.type === Enums.ViewportType.VOLUME_3D;
      if (is3d && viewport.canvas?.clientWidth > 2) return viewport;
    }
  }
  return null;
}

// Reads voxels straight from the slices' own pixels. A slice that isn't in the
// cache reads as air and is counted.
function voxelReader(imageIds, [columns, rows, slices]) {
  const pixelsOf = imageIds.map(
    (imageId) => cache.getImage(imageId)?.getPixelData?.() ?? null,
  );
  const nearest = (i, j, k) => {
    const x = Math.round(i);
    const y = Math.round(j);
    const z = Math.round(k);
    if (x < 0 || y < 0 || z < 0 || x >= columns || y >= rows || z >= slices) {
      return AIR_HU;
    }
    const pixels = pixelsOf[z];
    return pixels ? pixels[y * columns + x] : AIR_HU;
  };
  const blended = (i, j, k) => {
    const x = Math.floor(i);
    const y = Math.floor(j);
    const z = Math.floor(k);
    const toX = i - x;
    const toY = j - y;
    const toZ = k - z;
    let value = 0;
    for (let corner = 0; corner < 8; corner += 1) {
      const stepX = corner & 1;
      const stepY = (corner >> 1) & 1;
      const stepZ = corner >> 2;
      const weight =
        (stepX ? toX : 1 - toX) *
        (stepY ? toY : 1 - toY) *
        (stepZ ? toZ : 1 - toZ);
      if (weight > 0)
        value += weight * nearest(x + stepX, y + stepY, z + stepZ);
    }
    return value;
  };
  return {
    nearest,
    blended,
    missingSlices: pixelsOf.filter((pixels) => !pixels).length,
  };
}

const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const lengthOf = (v) => Math.hypot(v[0], v[1], v[2]);

// The pane as a grid of rays in voxel coordinates: where each starts, and the
// steps for a millimetre across, down and into the picture.
function paneGrid(viewport, imageData, minSpacing) {
  const { clientWidth, clientHeight } = viewport.canvas;
  const corner = viewport.canvasToWorld([0, 0]);
  const acrossWorld = minus(viewport.canvasToWorld([clientWidth, 0]), corner);
  const downWorld = minus(viewport.canvasToWorld([0, clientHeight]), corner);
  const widthMm = lengthOf(acrossWorld);
  const heightMm = lengthOf(downWorld);
  const pitchMm = Math.max(0.5 * minSpacing, widthMm / MAX_GRID_SIDE);
  const { viewPlaneNormal } = viewport.getCamera();
  const toIndex = (world) => imageData.worldToIndex(world, [0, 0, 0]);
  const origin = toIndex(corner);
  const perMm = (direction, length) =>
    minus(
      toIndex([0, 1, 2].map((axis) => corner[axis] + direction[axis] / length)),
      origin,
    );
  return {
    width: Math.max(8, Math.round(widthMm / pitchMm)),
    height: Math.max(8, Math.round(heightMm / pitchMm)),
    pitchMm,
    widthMm,
    heightMm,
    origin,
    across: perMm(acrossWorld, widthMm),
    down: perMm(downWorld, heightMm),
    into: perMm(
      viewPlaneNormal.map((part) => -part),
      1,
    ),
  };
}

// Where a ray is inside the volume, in millimetres along it, or null.
function spanInVolume(start, into, dimensions) {
  let from = -Infinity;
  let to = Infinity;
  for (let axis = 0; axis < 3; axis += 1) {
    const low = -0.5;
    const high = dimensions[axis] - 0.5;
    if (Math.abs(into[axis]) < 1e-9) {
      if (start[axis] < low || start[axis] > high) return null;
    } else {
      const a = (low - start[axis]) / into[axis];
      const b = (high - start[axis]) / into[axis];
      from = Math.max(from, Math.min(a, b));
      to = Math.min(to, Math.max(a, b));
    }
  }
  return to > from ? { from, to } : null;
}

// Where a value first reaches `level` along a profile, between two samples.
function firstCrossing(profile, count, level) {
  for (let n = 0; n < count; n += 1) {
    if (profile[n] < level) continue;
    if (n === 0) return 0;
    const before = profile[n - 1];
    return n - 1 + (level - before) / Math.max(profile[n] - before, 1e-6);
  }
  return NaN;
}

// The surface as a translucent rendering shows it: each sample hides what's
// behind it by its density, and the depth is where the eye stops on average.
function softSurface(profile, count, stepVoxels) {
  let seen = 1;
  let weightSum = 0;
  let depthSum = 0;
  for (let n = 0; n < count && seen > 0.05; n += 1) {
    const value = profile[n];
    if (value <= SOFT_LOW_HU) continue;
    const solid = Math.min(
      (value - SOFT_LOW_HU) / (SOFT_HIGH_HU - SOFT_LOW_HU),
      1,
    );
    const hidden = 1 - (1 - solid) ** stepVoxels;
    weightSum += seen * hidden;
    depthSum += seen * hidden * n;
    seen *= 1 - hidden;
  }
  return weightSum > 0.5 ? depthSum / weightSum : NaN;
}

// Where the body starts: the first run of tissue thick enough to be it.
function bodyStart(profile, count, thickSamples) {
  let run = 0;
  for (let n = 0; n < count; n += 1) {
    if (profile[n] > BODY_MIN_HU) {
      run += 1;
      if (run >= thickSamples) return n - run + 1;
    } else {
      run = 0;
    }
  }
  return -1;
}

function maxBetween(profile, from, to) {
  let most = -Infinity;
  for (let n = Math.max(from, 0); n < to; n += 1) {
    if (profile[n] > most) most = profile[n];
  }
  return most;
}

// One ray's facts, from the fine profile read just before and into the surface.
function surfaceFactsOfProfile(profile, count, stepMm, stepVoxels) {
  const samplesIn = (mm) => Math.max(1, Math.round(mm / stepMm));
  const body = bodyStart(profile, count, samplesIn(BODY_THICK_MM));
  const first = firstCrossing(profile, count, SOFT_LOW_HU);
  const firstSample = Number.isFinite(first) ? Math.ceil(first) : -1;
  return {
    soft: softSurface(profile, count, stepVoxels) * stepMm,
    levels: SURFACE_LEVELS_HU.map(
      (level) => firstCrossing(profile, count, level) * stepMm,
    ),
    bodyMm: body < 0 ? NaN : body * stepMm,
    before:
      body < 0 ? NaN : maxBetween(profile, 0, body - samplesIn(SKIN_BLUR_MM)),
    density:
      firstSample < 0
        ? NaN
        : maxBetween(
            profile,
            firstSample,
            Math.min(count, firstSample + samplesIn(DENSITY_DEPTH_MM)),
          ),
  };
}

// Walks every ray of the grid and keeps a map of each fact, one value a ray.
function readSurface(grid, reader, dimensions, minSpacing) {
  const { width, height, pitchMm, origin, across, down, into } = grid;
  const count = width * height;
  const maps = {
    soft: new Float32Array(count).fill(NaN),
    body: new Float32Array(count).fill(NaN),
    before: new Float32Array(count).fill(NaN),
    density: new Float32Array(count).fill(NaN),
    levels: SURFACE_LEVELS_HU.map(() => new Float32Array(count).fill(NaN)),
  };
  const stepMm = FINE_STEP_VOXELS * minSpacing;
  const profile = new Float32Array(Math.ceil(FINE_WINDOW_MM / stepMm) + 1);
  const air = { sum: 0, squares: 0, count: 0 };
  for (let v = 0; v < height; v += 1) {
    for (let u = 0; u < width; u += 1) {
      const start = [0, 1, 2].map(
        (axis) =>
          origin[axis] +
          (u + 0.5) * pitchMm * across[axis] +
          (v + 0.5) * pitchMm * down[axis],
      );
      const span = spanInVolume(start, into, dimensions);
      if (!span) continue;
      const at = (t, read) =>
        read(
          start[0] + t * into[0],
          start[1] + t * into[1],
          start[2] + t * into[2],
        );
      let matter = NaN;
      for (let t = span.from; t <= span.to; t += minSpacing) {
        const value = at(t, reader.nearest);
        if (value > MATTER_HU) {
          matter = t;
          break;
        }
        air.sum += value;
        air.squares += value * value;
        air.count += 1;
      }
      if (!Number.isFinite(matter)) continue;
      const from = Math.max(span.from, matter - BACK_UP_MM);
      let samples = 0;
      for (
        let t = from;
        t <= span.to && samples < profile.length;
        t += stepMm
      ) {
        profile[samples] = at(t, reader.blended);
        samples += 1;
      }
      const facts = surfaceFactsOfProfile(
        profile,
        samples,
        stepMm,
        FINE_STEP_VOXELS,
      );
      const index = v * width + u;
      maps.soft[index] = from + facts.soft;
      maps.body[index] = from + facts.bodyMm;
      maps.before[index] = facts.before;
      maps.density[index] = facts.density;
      facts.levels.forEach((depth, level) => {
        maps.levels[level][index] = from + depth;
      });
    }
  }
  const mean = air.count ? air.sum / air.count : NaN;
  const airNoise = air.count
    ? Math.sqrt(Math.max(air.squares / air.count - mean * mean, 0))
    : NaN;
  return { maps, airNoise };
}

// What stands proud of the surface round it, in millimetres: each depth against
// the mean depth of the window about it. Positive is towards the eye.
function reliefOf(depths, width, height, pitchMm) {
  const radius = Math.max(1, Math.round(RELIEF_WINDOW_MM / 2 / pitchMm));
  const stride = width + 1;
  const sums = new Float64Array(stride * (height + 1));
  const counts = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    let rowCount = 0;
    for (let x = 0; x < width; x += 1) {
      const depth = depths[y * width + x];
      if (Number.isFinite(depth)) {
        rowSum += depth;
        rowCount += 1;
      }
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + rowSum;
      counts[(y + 1) * stride + x + 1] = counts[y * stride + x + 1] + rowCount;
    }
  }
  const boxed = (table, x0, y0, x1, y1) =>
    table[y1 * stride + x1] -
    table[y0 * stride + x1] -
    table[y1 * stride + x0] +
    table[y0 * stride + x0];
  const relief = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(y - radius, 0);
    const y1 = Math.min(y + radius + 1, height);
    for (let x = 0; x < width; x += 1) {
      const depth = depths[y * width + x];
      if (!Number.isFinite(depth)) continue;
      const x0 = Math.max(x - radius, 0);
      const x1 = Math.min(x + radius + 1, width);
      const known = boxed(counts, x0, y0, x1, y1);
      if (known < 0.7 * (y1 - y0) * (x1 - x0)) continue;
      const proud = boxed(sums, x0, y0, x1, y1) / known - depth;
      relief[y * width + x] = Math.max(
        -RELIEF_CLIP_MM,
        Math.min(RELIEF_CLIP_MM, proud),
      );
    }
  }
  return relief;
}

// The surface lit from the upper left, as a rendering shades it.
function shadingOf(depths, width, height, pitchMm) {
  const shade = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const at = y * width + x;
      const slopeX = (depths[at + 1] - depths[at - 1]) / (2 * pitchMm);
      const slopeY = (depths[at + width] - depths[at - width]) / (2 * pitchMm);
      if (!Number.isFinite(slopeX) || !Number.isFinite(slopeY)) continue;
      shade[at] =
        (1 + 0.5 * slopeX + 0.5 * slopeY) /
        (Math.hypot(1, slopeX, slopeY) * Math.hypot(1, 0.5, 0.5));
    }
  }
  return shade;
}

function clipped(values, low, high) {
  return Float32Array.from(values, (value) =>
    Number.isFinite(value) ? Math.min(Math.max(value, low), high) : low,
  );
}

function quarterTurned({ pixels, width, height }) {
  const turned = new Float32Array(pixels.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      turned[x * height + (height - 1 - y)] = pixels[y * width + x];
    }
  }
  return { pixels: turned, width: height, height: width };
}

const detect = (picture, options) =>
  new Promise((resolve) => {
    detectTextInWorker(
      { ...picture, pixels: picture.pixels.slice(), ...options },
      {
        onBoxes: (boxes, weakerBoxes = []) => resolve({ boxes, weakerBoxes }),
        onFailed: () => resolve({ boxes: [], weakerBoxes: [], failed: true }),
      },
    );
  });

async function describeHit(picture, box, pitchMm) {
  const isOnePlane = !picture.samplesPerPixel || picture.samplesPerPixel === 1;
  return {
    score: round(box.score),
    characters: box.characters,
    lines: box.lines,
    runsDown: Boolean(box.isVertical),
    letterMm: round(box.characterHeight * pitchMm, 1),
    widthMm: round(box.width * pitchMm, 1),
    heightMm: round(box.height * pitchMm, 1),
    discs: isOnePlane ? isRowOfDiscs(picture, box) : null,
    reading: await readTextFacts(picture, box),
  };
}

// The lines the detector weighed and turned down, as the picture lies and
// turned a quarter: text on its side is weak one way and plain the other.
async function weakLineCounts(picture) {
  if (picture.samplesPerPixel > 1) return null;
  const level = await detect(picture, { withWeaker: true });
  const turned = await detect(quarterTurned(picture), { withWeaker: true });
  return { level: level.weakerBoxes.length, turned: turned.weakerBoxes.length };
}

// What stands proud on a relief picture, as patches: how many and how big.
function raisedPatches({ pixels, width, height }, pitchMm) {
  const mask = Uint8Array.from(pixels, (value) => (value > RAISED_MM ? 1 : 0));
  const blobs = blobsOf(mask, width, height);
  const sizeOf = (blob) =>
    Math.max(blob.x1 - blob.x0 + 1, blob.y1 - blob.y0 + 1) * pitchMm;
  const raised = mask.reduce((sum, on) => sum + on, 0);
  return {
    count: blobs.length,
    areaShare: round(raised / mask.length, 3),
    longestMm: percentilesOf(blobs.map(sizeOf), 1),
  };
}

async function describePicture(
  name,
  picture,
  pitchMm,
  { isRelief = false } = {},
) {
  const found = await detect(picture, {
    withSideways: true,
    isRendered: picture.samplesPerPixel === 4,
  });
  const best = [...found.boxes]
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_HITS_DESCRIBED);
  const hits = [];
  for (const box of best) hits.push(await describeHit(picture, box, pitchMm));
  return {
    name,
    values:
      picture.samplesPerPixel > 1 ? null : percentilesOf(picture.pixels, 2),
    hitCount: found.boxes.length,
    detectorFailed: Boolean(found.failed),
    weakLines: await weakLineCounts(picture),
    raised: isRelief ? raisedPatches(picture, pitchMm) : null,
    hits,
  };
}

function panePicture(viewport) {
  const { canvas } = viewport;
  const { data, width, height } = canvas
    .getContext("2d")
    .getImageData(0, 0, canvas.width, canvas.height);
  return { pixels: data, width, height, samplesPerPixel: 4 };
}

// How far each density level lies before the body, over the rays that have both.
function layersBeforeBody(maps) {
  return Object.fromEntries(
    SURFACE_LEVELS_HU.map((level, index) => {
      const gaps = [];
      for (let i = 0; i < maps.body.length; i += 1) {
        const gap = maps.body[i] - maps.levels[index][i];
        if (Number.isFinite(gap)) gaps.push(gap);
      }
      return [
        `${level}HU`,
        {
          raysShare: round(gaps.length / maps.body.length, 2),
          mmBeforeBody: percentilesOf(gaps, 1),
        },
      ];
    }),
  );
}

// Why a flattened view's hit was flagged, from the piece of the view it keeps:
// its size, whether it's discs, and how near the reader comes to a word.
async function hitFacts({ kind, crop }) {
  if (kind !== "projection-text" || !crop?.pixels) return null;
  const picture = {
    pixels: crop.pixels,
    width: crop.columns,
    height: crop.rows,
  };
  const box = { x: 0, y: 0, width: crop.columns, height: crop.rows };
  return {
    sizePx: [crop.columns, crop.rows],
    discs: isRowOfDiscs(picture, box),
    reading: await readTextFacts(picture, box),
  };
}

// The flags on the image and in the 3D view, without the header's, whose
// details hold values.
async function flagFacts() {
  const { findings = [], phase } = getPhiSnapshot();
  const onImage = findings.filter(
    ({ source }) => source === "image" || source === "view3d",
  );
  const flags = [];
  for (const finding of onImage) {
    flags.push({
      kind: finding.kind,
      id: finding.id,
      severity: finding.severity,
      score: round(finding.score),
      view: finding.view ?? null,
      decision: finding.decision ?? null,
      slices: finding.sliceIndices?.length ?? null,
      hit: await hitFacts(finding),
    });
  }
  return { phase, headerAndNameFlags: findings.length - onImage.length, flags };
}

function examFacts(viewport, volume, image) {
  const camera = viewport.getCamera();
  const preset = viewport.getProperties()?.preset;
  return {
    modality:
      volume.metadata?.Modality ??
      metaData.get("generalSeriesModule", volume.imageIds[0])?.modality ??
      null,
    dimensions: image.dimensions,
    spacingMm: image.spacing.map((value) => round(value, 3)),
    direction: Array.from(image.direction, (value) => round(value, 2)),
    preset: typeof preset === "string" ? preset : (preset?.name ?? null),
    viewNormal: camera.viewPlaneNormal.map((value) => round(value, 2)),
    viewUp: camera.viewUp.map((value) => round(value, 2)),
    paneCssPx: [viewport.canvas.clientWidth, viewport.canvas.clientHeight],
  };
}

function surfacePictures(maps, grid) {
  const { width, height, pitchMm } = grid;
  const relief = (depths) => ({
    pixels: reliefOf(depths, width, height, pitchMm),
    width,
    height,
  });
  const plain = (pixels) => ({ pixels, width, height });
  const levelMap = (level) => maps.levels[SURFACE_LEVELS_HU.indexOf(level)];
  return [
    ["relief, soft surface", relief(maps.soft), { isRelief: true }],
    ["relief at -800 HU", relief(levelMap(-800)), { isRelief: true }],
    ["relief at -600 HU", relief(levelMap(-600)), { isRelief: true }],
    ["relief at -300 HU", relief(levelMap(-300)), { isRelief: true }],
    [
      "shaded soft surface",
      plain(shadingOf(maps.soft, width, height, pitchMm)),
    ],
    ["density of the first 2 mm", plain(clipped(maps.density, -950, 100))],
    ["densest before the body", plain(clipped(maps.before, -700, 500))],
  ];
}

const farFromMiddle = ([x, y]) => Math.hypot(x - 0.5, y - 0.5);

// A map's values over the middle third of the pane each way, where a curator
// puts what the check missed.
function valuesInMiddle(values, { width, height }) {
  const picked = [];
  for (let y = Math.floor(height / 3); y < (2 * height) / 3; y += 1) {
    for (let x = Math.floor(width / 3); x < (2 * width) / 3; x += 1) {
      picked.push(values[y * width + x]);
    }
  }
  return picked;
}

const shareOf = (values, isCounted) =>
  round(values.filter(isCounted).length / Math.max(values.length, 1), 3);

// The surface in the middle of the pane: how dense it is, and how far the first
// level the stitched-lettering rule works at (the one for thread) lies before
// the body.
function surfaceInMiddle(maps, grid) {
  const threadLevel = SURFACE_LEVELS_HU.indexOf(LETTERING_LEVELS_HU[0]);
  const standOff = maps.body.map(
    (body, ray) => body - maps.levels[threadLevel][ray],
  );
  return {
    densityFirst2mmHu: percentilesOf(valuesInMiddle(maps.density, grid), 0),
    densestBeforeBodyHu: percentilesOf(valuesInMiddle(maps.before, grid), 0),
    threadLevelMmBeforeBody: percentilesOf(valuesInMiddle(standOff, grid), 1),
  };
}

// What the stitched-lettering rule makes of the pane's own view of the surface,
// taken where density first reaches each level in turn. The check runs the rule
// at one level, and this says whether a logo's stitches show better at another.
// The patches told are the ones nearest the middle of the pane.
function strokesAtEachLevel(maps, grid) {
  const { width, height, pitchMm } = grid;
  const densestAt = (x, y) => maps.before[y * width + x];
  return SURFACE_LEVELS_HU.map((levelHu, index) => {
    const pixels = reliefOf(maps.levels[index], width, height, pitchMm);
    const picture = { pixels, width, height };
    const patches = strokePatchesIn(picture, pitchMm, densestAt, levelHu);
    const lettering = patches.filter((patch) => patch.turnedDownBy === null);
    const known = valuesInMiddle(maps.levels[index], grid);
    const strokes = valuesInMiddle(thinRaisedMask(picture, pitchMm), grid);
    return {
      levelHu,
      // In the middle of the pane: how much of it has a surface at this level,
      // how far that stands proud, and how much of it is raised and thin.
      middle: {
        knownShare: shareOf(known, Number.isFinite),
        proudMm: percentilesOf(valuesInMiddle(pixels, grid)),
        strokeShare: shareOf(strokes, (on) => on === 1),
      },
      patchCount: patches.length,
      letteringCount: lettering.length,
      nearMiddle: patches
        .filter((patch) => patch.inkMm >= MIN_INK_TOLD_MM)
        .map((patch) => patchNumbers(patch, picture))
        .sort((a, b) => farFromMiddle(a.middle) - farFromMiddle(b.middle))
        .slice(0, MAX_PATCHES_TOLD_A_LEVEL),
    };
  });
}

// Where a place in the volume shows in the pane, as shares of its width and
// height, or null when it's out of sight.
function placeInPane(viewport, imageData, voxel) {
  const world = imageData.indexToWorld(voxel, [0, 0, 0]);
  const [x, y] = viewport.worldToCanvas(world);
  const { clientWidth, clientHeight } = viewport.canvas;
  const shares = [x / clientWidth, y / clientHeight];
  const isInSight = shares.every((share) => share >= 0 && share <= 1);
  return isInSight ? shares.map((share) => round(share, 2)) : null;
}

// The patches of strokes the stitched-lettering rule weighed on this exam, each
// with the rule that turned it down (null is lettering): the longest, and those
// the pane is showing, nearest its middle first. With the pane zoomed onto a
// logo, the second list is what the rule made of that logo.
function stitchingFacts(viewport, imageData) {
  const kept = stitchingFactsOf(getPhiSnapshot().examKey);
  if (!kept) return null;
  // Which exam it is isn't told either.
  const { patches, ...exam } = { ...kept, examKey: undefined };
  // Where a patch is in the volume isn't told: the text to paste drops it.
  const told = (patch) => ({ ...patch, voxelMiddle: undefined });
  const inPane = patches
    .map((patch) => ({
      ...told(patch),
      pane: placeInPane(viewport, imageData, patch.voxelMiddle),
    }))
    .filter((patch) => patch.pane)
    .sort((a, b) => farFromMiddle(a.pane) - farFromMiddle(b.pane));
  return {
    ...exam,
    longest: patches.slice(0, MAX_PATCHES_TOLD).map(told),
    inPaneCount: inPane.length,
    inPane: inPane.slice(0, MAX_PATCHES_TOLD),
  };
}

/**
 * The readout, as text to paste. See the top of this file.
 *
 * @returns {Promise<string>} JSON, or a line saying why there's nothing to read
 */
export async function readPhiNumbers() {
  // The readout takes its numbers from Cornerstone's panes and cache.
  if (!isCornerstoneStarted()) return NEEDS_CORNERSTONE;
  const viewport = find3dPane();
  const image = viewport?.getImageData();
  const volume = cache.getVolume(viewport?.getAllVolumeIds?.()[0]);
  if (!image?.imageData || !volume?.imageIds) {
    // The readout takes its numbers from Cornerstone's pane and volume.
    return nativePanes().length > 0
      ? "The readout reads Cornerstone's 3D pane. Set Settings > Viewing > Viewer to Cornerstone, open the exam again, then copy it again."
      : "No 3D pane with a loaded volume is on screen.";
  }
  const minSpacing = Math.min(...image.spacing);
  const reader = voxelReader(volume.imageIds, image.dimensions);
  const grid = paneGrid(viewport, image.imageData, minSpacing);
  const { maps, airNoise } = readSurface(
    grid,
    reader,
    image.dimensions,
    minSpacing,
  );
  const pictures = [];
  for (const [name, picture, options] of surfacePictures(maps, grid)) {
    pictures.push(await describePicture(name, picture, grid.pitchMm, options));
  }
  const pane = panePicture(viewport);
  const panePitchMm = grid.widthMm / pane.width;
  pictures.push(await describePicture("the pane as drawn", pane, panePitchMm));
  return JSON.stringify({
    readout: READOUT_VERSION,
    exam: examFacts(viewport, volume, image),
    view: {
      widthMm: round(grid.widthMm, 1),
      heightMm: round(grid.heightMm, 1),
      gridPitchMm: round(grid.pitchMm, 3),
      grid: [grid.width, grid.height],
      missingSlices: reader.missingSlices,
      airNoiseHu: round(airNoise, 1),
    },
    surface: {
      densityFirst2mmHu: percentilesOf(maps.density, 0),
      densestBeforeBodyHu: percentilesOf(maps.before, 0),
      layers: layersBeforeBody(maps),
      inMiddle: surfaceInMiddle(maps, grid),
    },
    pictures,
    stitching: stitchingFacts(viewport, image.imageData),
    strokesByLevel: strokesAtEachLevel(maps, grid),
    check: await flagFacts(),
  });
}

window.mirabellePhiNumbers = readPhiNumbers;

/**
 * Finds where a face could be in a volume, for "this scan could show a face".
 *
 * A 3D rendering of a head scan can reconstruct the patient's face, so it needs
 * a look even if every slice looks clean. There's no reading of the face here,
 * only geometry: going down from the top of the body, the first stretch whose
 * cross-section is the width and depth of a head. The front of that stretch,
 * below the forehead, is where a face would be.
 */

// A head's outline in millimetres, generously, children included.
const HEAD_WIDTH_MM = [90, 230];
const HEAD_DEPTH_MM = [100, 280];
// Shorter than this isn't enough head to show a face.
const MIN_RUN_MM = 60;
const MAX_RUN_MM = 280;
// Smaller than this is a hand or stray signal, not the top of a head.
const MIN_AREA_MM2 = 2000;
// A scan from the crown that stops short of this can't reach the eyes.
const MIN_REACH_BELOW_CROWN_MM = 90;
// How far below the crown a face starts and ends.
const FACE_TOP_BELOW_CROWN_MM = 60;
const FACE_BOTTOM_BELOW_CROWN_MM = 240;
// Sampled at about this many points across the volume's longest side.
const GRID_SIDE = 96;
const CT_AIR_CUTOFF = -300;

// DICOM body parts that can't include a face. Anything else, or nothing, stays
// open: this field is often wrong or empty.
const NOT_A_HEAD =
  /\b(knee|ankle|foot|hand|wrist|elbow|shoulder|hip|femur|tibia|leg|arm|breast|abdomen|pelvis|chest|lung|heart|lumbar|l-?spine|thoracic|t-?spine|liver|kidney|prostate)\b/i;
const IS_A_HEAD =
  /\b(head|brain|skull|face|facial|orbit|sinus|neck|hn|h&n|c-?spine|cervical|whole ?body|wb|vertex|temporal|mandible|maxilla|dental)\b/i;

function dominantAxis(direction, worldAxis) {
  let best = 0;
  let bestSize = -1;
  for (let axis = 0; axis < 3; axis += 1) {
    const size = Math.abs(direction[axis * 3 + worldAxis]);
    if (size > bestSize) {
      best = axis;
      bestSize = size;
    }
  }
  return { axis: best, sign: Math.sign(direction[best * 3 + worldAxis]) || 1 };
}

// Which voxel axis runs along each patient axis, and which way. Patient space is
// LPS: +x left, +y posterior, +z superior.
export function patientAxes(direction) {
  const superior = dominantAxis(direction, 2);
  const posterior = dominantAxis(direction, 1);
  const left = dominantAxis(direction, 0);
  const taken = new Set([superior.axis, posterior.axis, left.axis]);
  return taken.size === 3 ? { superior, posterior, left } : null;
}

function otsuThreshold(values) {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < values.length; i += 1) {
    if (values[i] < low) low = values[i];
    if (values[i] > high) high = values[i];
  }
  if (!(high > low)) return null;
  const bins = new Float64Array(256);
  const scale = 255 / (high - low);
  for (let i = 0; i < values.length; i += 1) {
    bins[Math.floor((values[i] - low) * scale)] += 1;
  }
  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * bins[i];
  let sumBelow = 0;
  let weightBelow = 0;
  let bestVariance = -1;
  let bestBin = 0;
  for (let i = 0; i < 256; i += 1) {
    weightBelow += bins[i];
    if (weightBelow === 0) continue;
    const weightAbove = values.length - weightBelow;
    if (weightAbove === 0) break;
    sumBelow += i * bins[i];
    const meanBelow = sumBelow / weightBelow;
    const meanAbove = (sum - sumBelow) / weightAbove;
    const variance = weightBelow * weightAbove * (meanBelow - meanAbove) ** 2;
    if (variance > bestVariance) {
      bestVariance = variance;
      bestBin = i;
    }
  }
  return low + bestBin / scale;
}

// Air is about -1000 on CT, so a fixed cutoff finds the skin. On anything else
// tissue has no fixed value, and Otsu's split is halved to take in dim tissue
// around bright organs (a brain on PET, say).
function bodyThreshold(values) {
  let lowest = Infinity;
  for (let i = 0; i < values.length; i += 1) {
    if (values[i] < lowest) lowest = values[i];
  }
  if (lowest < -500) return CT_AIR_CUTOFF;
  const split = otsuThreshold(values);
  return split === null ? null : lowest + (split - lowest) / 2;
}

// The biggest connected blob in one cross-section, as extents in grid cells.
function largestBlob(mask, width, height) {
  const seen = new Uint8Array(width * height);
  const stack = [];
  let best = null;
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue;
    const blob = {
      area: 0,
      x0: width,
      x1: 0,
      y0: height,
      y1: 0,
    };
    stack.push(start);
    seen[start] = 1;
    while (stack.length > 0) {
      const at = stack.pop();
      const x = at % width;
      const y = (at - x) / width;
      blob.area += 1;
      if (x < blob.x0) blob.x0 = x;
      if (x > blob.x1) blob.x1 = x;
      if (y < blob.y0) blob.y0 = y;
      if (y > blob.y1) blob.y1 = y;
      const neighbours = [
        x > 0 ? at - 1 : -1,
        x < width - 1 ? at + 1 : -1,
        y > 0 ? at - width : -1,
        y < height - 1 ? at + width : -1,
      ];
      for (const next of neighbours) {
        if (next >= 0 && mask[next] && !seen[next]) {
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    if (!best || blob.area > best.area) best = blob;
  }
  return best;
}

const inRange = (value, [low, high]) => value >= low && value <= high;

function strideFor(dimensions) {
  return Math.max(1, Math.round(Math.max(...dimensions) / GRID_SIDE));
}

/**
 * Samples a volume on a coarse grid into one flat array.
 *
 * @param {(i: number, j: number, k: number) => number} valueAt
 * @param {number[]} dimensions
 * @returns {{values: Float32Array, size: number[], stride: number}}
 */
export function sampleVolume(valueAt, dimensions) {
  const stride = strideFor(dimensions);
  const size = dimensions.map((length) => Math.ceil(length / stride));
  const values = new Float32Array(size[0] * size[1] * size[2]);
  let out = 0;
  for (let k = 0; k < size[2]; k += 1) {
    for (let j = 0; j < size[1]; j += 1) {
      for (let i = 0; i < size[0]; i += 1) {
        values[out] = valueAt(i * stride, j * stride, k * stride);
        out += 1;
      }
    }
  }
  return { values, size, stride };
}

// One cross-section's foreground, read across the left and posterior axes, as a
// mask `width` cells wide.
function crossSectionMask(grid, axes, level, threshold) {
  const { values, size } = grid;
  const { superior, posterior, left } = axes;
  const width = size[left.axis];
  const height = size[posterior.axis];
  const strides = [1, size[0], size[0] * size[1]];
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at =
        level * strides[superior.axis] +
        y * strides[posterior.axis] +
        x * strides[left.axis];
      if (values[at] > threshold) mask[y * width + x] = 1;
    }
  }
  return { mask, width, height };
}

function readLevel(grid, axes, level, threshold, spacing) {
  const { mask, width, height } = crossSectionMask(
    grid,
    axes,
    level,
    threshold,
  );
  const blob = largestBlob(mask, width, height);
  if (!blob) return null;
  const cellWidth = spacing[axes.left.axis] * grid.stride;
  const cellDepth = spacing[axes.posterior.axis] * grid.stride;
  return {
    ...blob,
    widthMm: (blob.x1 - blob.x0 + 1) * cellWidth,
    depthMm: (blob.y1 - blob.y0 + 1) * cellDepth,
    areaMm2: blob.area * cellWidth * cellDepth,
  };
}

const looksLikeHead = (reading) =>
  reading &&
  inRange(reading.widthMm, HEAD_WIDTH_MM) &&
  inRange(reading.depthMm, HEAD_DEPTH_MM);

const widerThanHead = (reading) =>
  reading.widthMm > HEAD_WIDTH_MM[1] || reading.depthMm > HEAD_DEPTH_MM[1];

// Levels from the top of the body downward. Near the crown the skull is still
// too narrow to pass for a head, so the run starts at the first level that does,
// and goes on as far as levels keep looking like one. A body wider than a head
// at the top is a chest or the like, not a head with a cut-off crown.
function findHeadRun(grid, axes, threshold, spacing) {
  const levelCount = grid.size[axes.superior.axis];
  const levelFromTop = (n) => (axes.superior.sign > 0 ? levelCount - 1 - n : n);
  const levelMm = spacing[axes.superior.axis] * grid.stride;

  let crownStep = null;
  const readings = [];
  for (let step = 0; step < levelCount; step += 1) {
    const reading = readLevel(
      grid,
      axes,
      levelFromTop(step),
      threshold,
      spacing,
    );
    const hasBody = reading && reading.areaMm2 >= MIN_AREA_MM2;
    if (!hasBody) {
      if (readings.length > 0) break;
      continue;
    }
    if (crownStep === null) crownStep = step;
    const belowCrownMm = (step - crownStep) * levelMm;
    if (belowCrownMm >= MAX_RUN_MM) break;
    if (!looksLikeHead(reading)) {
      if (readings.length > 0 || widerThanHead(reading)) break;
      continue;
    }
    readings.push({
      ...reading,
      level: levelFromTop(step),
      belowCrownMm,
    });
  }
  if (readings.length * levelMm < MIN_RUN_MM) return null;

  const crownInView = crownStep > 0;
  const reachMm = readings[readings.length - 1].belowCrownMm;
  if (crownInView && reachMm < MIN_REACH_BELOW_CROWN_MM) return null;
  return { readings, crownInView };
}

function runBounds(readings) {
  return readings.reduce(
    (bounds, r) => ({
      x0: Math.min(bounds.x0, r.x0),
      x1: Math.max(bounds.x1, r.x1),
      y0: Math.min(bounds.y0, r.y0),
      y1: Math.max(bounds.y1, r.y1),
    }),
    { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity },
  );
}

// The range along a voxel axis, from grid cells to voxels.
function toVoxelRange(a, b, stride, length) {
  const min = Math.min(a, b) * stride;
  const max = Math.min((Math.max(a, b) + 1) * stride - 1, length - 1);
  return { min, max };
}

// The front half of the head, below the forehead when the crown is in view (when
// it isn't, there's no telling how far down the scan starts, so all of it).
function faceBox(run, grid, axes, dimensions) {
  const { readings, crownInView } = run;
  const top = crownInView ? FACE_TOP_BELOW_CROWN_MM : 0;
  const inFace = readings.filter(
    ({ belowCrownMm }) =>
      belowCrownMm >= top && belowCrownMm <= FACE_BOTTOM_BELOW_CROWN_MM,
  );
  const face = inFace.length > 0 ? inFace : readings;
  const { x0, x1, y0, y1 } = runBounds(readings);
  // Posterior is +y here, so the front is the low half of the voxel's "y" when
  // the axis runs posterior, and the high half when it runs anterior.
  const middle = Math.floor((y0 + y1) / 2);
  const [frontStart, frontEnd] =
    axes.posterior.sign > 0 ? [y0, middle] : [middle, y1];

  const ranges = [null, null, null];
  ranges[axes.left.axis] = toVoxelRange(
    x0,
    x1,
    grid.stride,
    dimensions[axes.left.axis],
  );
  ranges[axes.posterior.axis] = toVoxelRange(
    frontStart,
    frontEnd,
    grid.stride,
    dimensions[axes.posterior.axis],
  );
  ranges[axes.superior.axis] = toVoxelRange(
    face[0].level,
    face[face.length - 1].level,
    grid.stride,
    dimensions[axes.superior.axis],
  );
  return { i: ranges[0], j: ranges[1], k: ranges[2] };
}

/**
 * Whether a body part named in a header rules a face in, out, or says nothing.
 *
 * @param {string} [bodyPart]
 * @returns {"head" | "other" | "unknown"}
 */
export function headFromBodyPart(bodyPart) {
  if (!bodyPart) return "unknown";
  if (IS_A_HEAD.test(bodyPart)) return "head";
  return NOT_A_HEAD.test(bodyPart) ? "other" : "unknown";
}

/**
 * Where a face could be in a volume.
 *
 * @param {object} volume
 * @param {{values: Float32Array, size: number[], stride: number}} volume.grid
 *   from sampleVolume
 * @param {number[]} volume.dimensions
 * @param {number[]} volume.spacing
 * @param {number[]} volume.direction nine numbers, rows are the voxel axes
 * @returns {{box: object, crownInView: boolean} | null} `box` is in voxels, as
 *   `{i, j, k}` each with `min` and `max`
 */
export function findFaceZone({ grid, dimensions, spacing, direction }) {
  const axes = patientAxes(direction);
  if (!axes) return null;
  const threshold = bodyThreshold(grid.values);
  if (threshold === null) return null;
  const run = findHeadRun(grid, axes, threshold, spacing);
  if (!run) return null;
  return {
    box: faceBox(run, grid, axes, dimensions),
    crownInView: run.crownInView,
  };
}

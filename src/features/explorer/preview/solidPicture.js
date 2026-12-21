/**
 * A preview copy (previewVolume.js) drawn in 3D as one still picture, with no
 * 3D pane: the 3D view of an exam's four-view picture (fourViewPicture.js).
 *
 * It is worked out here, a ray a pixel, rather than by the Native renderer
 * or Cornerstone: a picture is made for every exam listed, and a browser
 * allows only a handful of WebGL contexts, which the viewer's panes need.
 *
 * It starts as the Explorer's preview does (startingLook.js, previewScene's
 * START_VIEW and Natural colours): a lit surface where the values reach the
 * body's threshold, or the brightest value along each ray for the scans a
 * projection suits.
 */
import { cross, dot, normalize } from "@/engine/math/vec3";

import { PALETTES, START_VIEW } from "./previewScene";
import { filledSliceFor } from "./previewVolume";
import { lookFor, startingThreshold } from "./startingLook";

// The share of the picture's side the exam's outline takes.
const FILL = 0.94;
// A step along a ray, in the copy's finest voxels.
const STEP_VOXELS = 0.7;
// Halvings that place the surface between the two samples it lies between.
const REFINE_STEPS = 4;
// The surface's light, as the preview's surface look has it.
const AMBIENT = 0.22;
const DIFFUSE = 0.85;
const SPECULAR = 0.25;
const SPECULAR_POWER = 18;
// How much darker the far end of the exam is than the near end.
const DEPTH_SHADE = 0.3;
// The projection's window, as shares of the copy's range (the preview's
// projection at its starting brightness).
const PROJECTION_WINDOW = [0.04, 0.57];

const TINT = [1, 3, 5].map(
  (at) => parseInt(PALETTES.natural.tint.slice(at, at + 2), 16) / 255,
);

const clampTo = (value, low, high) =>
  value < low ? low : value > high ? high : value;
const smoothShare = (share) => share * share * (3 - 2 * share);

// ————— Reading the copy —————

/**
 * Reads the copy's values at a voxel position (whole numbers are voxel
 * centres): `nearest` the voxel it falls in, `smooth` blended from the
 * eight around it. A slice that hasn't arrived reads as the nearest that
 * has, as the flat views show it.
 */
function readerOf(copy) {
  const { values, filled } = copy;
  const [width, height, depth] = copy.size;
  const sliceLength = width * height;
  const sliceStart = new Int32Array(depth);
  for (let slice = 0; slice < depth; slice += 1) {
    sliceStart[slice] = filledSliceFor(filled, slice) * sliceLength;
  }
  const last = [width - 1, height - 1, depth - 1];

  const nearest = (x, y, z) =>
    values[
      clampTo(Math.round(x), 0, last[0]) +
        clampTo(Math.round(y), 0, last[1]) * width +
        sliceStart[clampTo(Math.round(z), 0, last[2])]
    ];

  const alongRow = (x0, x1, share, rowStart) =>
    values[rowStart + x0] * (1 - share) + values[rowStart + x1] * share;

  const smooth = (x, y, z) => {
    const cx = clampTo(x, 0, last[0]);
    const cy = clampTo(y, 0, last[1]);
    const cz = clampTo(z, 0, last[2]);
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const z0 = Math.floor(cz);
    const x1 = Math.min(x0 + 1, last[0]);
    const y1 = Math.min(y0 + 1, last[1]);
    const z1 = Math.min(z0 + 1, last[2]);
    const shareX = cx - x0;
    const shareY = cy - y0;
    const shareZ = cz - z0;
    const inSlice = (start) =>
      alongRow(x0, x1, shareX, start + y0 * width) * (1 - shareY) +
      alongRow(x0, x1, shareX, start + y1 * width) * shareY;
    return (
      inSlice(sliceStart[z0]) * (1 - shareZ) + inSlice(sliceStart[z1]) * shareZ
    );
  };

  return { nearest, smooth };
}

// ————— The camera —————

// The copy's eight corners in the patient, its first voxel's centre at the
// origin (as previewScene's geometryOf places it).
function cornersOf(copy) {
  const corners = [];
  for (let corner = 0; corner < 8; corner += 1) {
    const point = [0, 0, 0];
    copy.axes.forEach((axis, voxelAxis) => {
      const index =
        (corner >> voxelAxis) & 1 ? copy.size[voxelAxis] - 0.5 : -0.5;
      const along = index * copy.spacing[voxelAxis];
      for (let patientAxis = 0; patientAxis < 3; patientAxis += 1) {
        point[patientAxis] += along * axis[patientAxis];
      }
    });
    corners.push(point);
  }
  return corners;
}

// The lowest and highest of the corners along a direction, in millimetres.
function spanAlong(corners, direction) {
  const amounts = corners.map((corner) => dot(corner, direction));
  return [Math.min(...amounts), Math.max(...amounts)];
}

/**
 * The preview's starting view of the copy, fitted to a picture `side`
 * pixels square. Rays run straight (no perspective), from the copy's near
 * face to its far one. Positions are in voxels: `originInto` gives where a
 * pixel's ray starts, `step` what one step along it adds.
 */
function cameraOf(copy, side) {
  const towards = START_VIEW.viewPlaneNormal;
  const up = START_VIEW.viewUp;
  const right = normalize(cross(up, towards));
  const corners = cornersOf(copy);
  const [left, rightmost] = spanAlong(corners, right);
  const [bottom, top] = spanAlong(corners, up);
  const [far, near] = spanAlong(corners, towards);
  const mmPerPixel = Math.max(rightmost - left, top - bottom) / (side * FILL);
  const stepMm = Math.min(...copy.spacing) * STEP_VOXELS;

  // A millimetre along a patient direction, in voxels along each voxel axis.
  const inVoxels = (direction) =>
    copy.axes.map(
      (axis, voxelAxis) => dot(axis, direction) / copy.spacing[voxelAxis],
    );
  const perRight = inVoxels(right);
  const perUp = inVoxels(up);
  const perTowards = inVoxels(towards);

  return {
    towards,
    up,
    right,
    step: perTowards.map((amount) => -amount * stepMm),
    steps: Math.ceil((near - far) / stepMm),
    /** Writes where the ray of a pixel starts into `origin`. */
    originInto(origin, column, row) {
      const across =
        (left + rightmost) / 2 + (column + 0.5 - side / 2) * mmPerPixel;
      const upward = (bottom + top) / 2 - (row + 0.5 - side / 2) * mmPerPixel;
      for (let axis = 0; axis < 3; axis += 1) {
        origin[axis] =
          perRight[axis] * across +
          perUp[axis] * upward +
          perTowards[axis] * near;
      }
    },
  };
}

/**
 * The steps of a ray that lie inside the copy, written into `inside`: the
 * first and the last, and the voxel axis whose face it comes in through.
 * False when the ray misses the copy.
 */
function findStepsInside(inside, origin, step, size) {
  let first = 0;
  let last = Infinity;
  let entryAxis = -1;
  for (let axis = 0; axis < 3; axis += 1) {
    const low = -0.5;
    const high = size[axis] - 0.5;
    if (Math.abs(step[axis]) < 1e-9) {
      if (origin[axis] < low || origin[axis] > high) return false;
      continue;
    }
    const atLow = (low - origin[axis]) / step[axis];
    const atHigh = (high - origin[axis]) / step[axis];
    const enters = Math.min(atLow, atHigh);
    if (enters > first) {
      first = enters;
      entryAxis = axis;
    }
    last = Math.min(last, Math.max(atLow, atHigh));
  }
  // A ray with no end (a copy whose spacing is zero) is not walked.
  if (!Number.isFinite(last) || last < first) return false;
  inside.first = Math.ceil(first);
  inside.last = Math.floor(last);
  inside.entryAxis = entryAxis;
  return true;
}

// ————— The surface —————

// Which way the surface faces at a voxel position, in the patient: against
// the values' rise. Null where the values are level.
function facingAt(copy, reader, [x, y, z]) {
  const rise = [
    reader.smooth(x + 1, y, z) - reader.smooth(x - 1, y, z),
    reader.smooth(x, y + 1, z) - reader.smooth(x, y - 1, z),
    reader.smooth(x, y, z + 1) - reader.smooth(x, y, z - 1),
  ];
  const facing = [0, 0, 0];
  copy.axes.forEach((axis, voxelAxis) => {
    const perMm = rise[voxelAxis] / copy.spacing[voxelAxis];
    for (let patientAxis = 0; patientAxis < 3; patientAxis += 1) {
      facing[patientAxis] -= perMm * axis[patientAxis];
    }
  });
  const length = Math.hypot(...facing);
  return length > 0 ? facing.map((amount) => amount / length) : null;
}

// The face of the copy a ray comes in through, where the copy cuts the body
// off: it faces back along the ray.
function entryFacing(copy, step, entryAxis) {
  const way = step[entryAxis] > 0 ? -1 : 1;
  return copy.axes[entryAxis].map((amount) => amount * way);
}

/**
 * Where a ray first meets the surface, in steps along it: placed between the
 * two samples the threshold lies between. -1 if it never does.
 */
function surfaceStep(reader, origin, step, inside, cut) {
  const [startX, startY, startZ] = origin;
  const [stepX, stepY, stepZ] = step;
  for (let count = inside.first; count <= inside.last; count += 1) {
    const value = reader.nearest(
      startX + stepX * count,
      startY + stepY * count,
      startZ + stepZ * count,
    );
    if (value < cut) continue;
    // Already inside the body at the copy's face: the copy cuts it off there.
    if (count === inside.first) return count;
    let before = count - 1;
    let after = count;
    for (let halving = 0; halving < REFINE_STEPS; halving += 1) {
      const middle = (before + after) / 2;
      const between = reader.smooth(
        startX + stepX * middle,
        startY + stepY * middle,
        startZ + stepZ * middle,
      );
      if (between < cut) before = middle;
      else after = middle;
    }
    return after;
  }
  return -1;
}

// How bright the surface is where it faces `facing`, lit from the camera's
// upper left, and how much of the light's own white it throws back.
function lightOf(camera) {
  const light = normalize(
    [0, 1, 2].map(
      (axis) =>
        camera.towards[axis] +
        0.45 * camera.up[axis] -
        0.35 * camera.right[axis],
    ),
  );
  const halfway = normalize(
    light.map((amount, axis) => amount + camera.towards[axis]),
  );
  return (facing) => ({
    lit: AMBIENT + DIFFUSE * Math.max(0, dot(facing, light)),
    shine: SPECULAR * Math.max(0, dot(facing, halfway)) ** SPECULAR_POWER,
  });
}

/**
 * Writes a pixel's colour for the surface look into `colour`. False where
 * the ray meets no surface.
 */
function surfaceColourInto(colour, scene, origin, inside) {
  const { copy, reader, camera, cut, lightAt } = scene;
  const { step } = camera;
  const count = surfaceStep(reader, origin, step, inside, cut);
  if (count < 0) return false;
  const position = origin.map((start, axis) => start + step[axis] * count);
  const isCutOff = count === inside.first;
  const facing =
    (isCutOff ? null : facingAt(copy, reader, position)) ??
    (inside.entryAxis >= 0
      ? entryFacing(copy, step, inside.entryAxis)
      : camera.towards);
  const { lit, shine } = lightAt(facing);
  const depth = 1 - DEPTH_SHADE * (count / (camera.steps || 1));
  for (let channel = 0; channel < 3; channel += 1) {
    colour[channel] = (TINT[channel] * lit * depth + shine) * 255;
  }
  return true;
}

/**
 * Writes a pixel's colour for the projection into `colour`: the brightest
 * value on its ray, through the projection's window.
 */
function projectionColourInto(colour, scene, origin, inside) {
  const { reader, camera, window } = scene;
  const [startX, startY, startZ] = origin;
  const [stepX, stepY, stepZ] = camera.step;
  let brightest = -Infinity;
  for (let count = inside.first; count <= inside.last; count += 1) {
    const value = reader.nearest(
      startX + stepX * count,
      startY + stepY * count,
      startZ + stepZ * count,
    );
    if (value > brightest) brightest = value;
  }
  const share = clampTo(
    (brightest - window[0]) / (window[1] - window[0] || 1),
    0,
    1,
  );
  colour.fill(smoothShare(share) * 255);
  return true;
}

/**
 * The copy in 3D on black, `side` pixels square.
 *
 * @param {object} copy a preview copy with at least one slice in
 * @param {number} side
 * @returns {ImageData}
 */
export function solidPicture(copy, side) {
  const [low, high] = copy.range;
  const span = high - low || 1;
  const camera = cameraOf(copy, side);
  const scene = {
    copy,
    camera,
    reader: readerOf(copy),
    cut: low + startingThreshold(copy) * span,
    window: PROJECTION_WINDOW.map((share) => low + share * span),
    lightAt: lightOf(camera),
  };
  const colourInto =
    lookFor("auto", copy) === "mip" ? projectionColourInto : surfaceColourInto;

  const picture = new ImageData(side, side);
  // One of each, written afresh for every pixel: a picture is tens of
  // thousands of rays.
  const origin = [0, 0, 0];
  const inside = { first: 0, last: 0, entryAxis: -1 };
  const colour = [0, 0, 0];
  for (let row = 0; row < side; row += 1) {
    for (let column = 0; column < side; column += 1) {
      const at = (row * side + column) * 4;
      picture.data[at + 3] = 255;
      camera.originInto(origin, column, row);
      if (!findStepsInside(inside, origin, camera.step, copy.size)) continue;
      if (!colourInto(colour, scene, origin, inside)) continue;
      picture.data[at] = colour[0];
      picture.data[at + 1] = colour[1];
      picture.data[at + 2] = colour[2];
    }
  }
  return picture;
}

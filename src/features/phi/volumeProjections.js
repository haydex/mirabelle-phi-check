/**
 * Flattens a volume into pictures from the front, the side and the top, keeping
 * each ray's brightest voxel, to check what a 3D view can show.
 *
 * Slices alone can miss things. A radio-opaque label lying in a coronal plane is
 * only a thin dotted line on each axial slice, but it reads plainly from the
 * front. These pictures go through the same text detector as the slices, and each
 * ray's depth is kept, so a hit can be placed in the volume and marked there.
 *
 * On a CT, one more picture from the front keeps only what lies on the patient,
 * since bone outshines print on clothing or a badge in the brightest-voxel views.
 */

import { patientAxes } from "./headZone";

// Thick slices leave a picture with a row per slice (the front and side views of
// axial slices, the top view of coronal ones) squashed along the slices. Its rows
// are repeated to make the pixels about square, up to this many times. A picture
// with a column per slice stays squashed.
const MAX_ROW_STRETCH = 6;
// A pixel this bright within a hit counts as part of what was seen, for its depth.
const STROKE_SHARE = 0.6;
const DEPTH_PAD_VOXELS = 1;
// The detector doesn't take a shape taller than this share of the picture for a
// character (MAX_CHAR_HEIGHT_SHARE in textShapes.js), or than 24 pixels if that's
// more (MIN_MAX_CHAR_HEIGHT), which this leaves out.
const CHARACTER_HEIGHT_SHARE = 0.1;
// What the outer layer's picture shows of a CT, in HU: air up to well past tissue.
const OUTER_LOW_HU = -700;
const OUTER_HIGH_HU = 500;
// The body starts at the first run this dense and this thick. Print is far thinner.
const BODY_MIN_HU = -150;
const BODY_THICK_MM = 8;
// The voxels just before the body are only its skin's blur.
const SKIN_BLUR_VOXELS = 2;
// Print lying on the skin is part of that run: denser than tissue, at its start.
const SKIN_CONTACT_MM = 2;
const DENSER_THAN_TISSUE_HU = 120;
// Plastic and anything denser is an object when it's worn or lies on the patient.
// Skin, fat and cloth stay well under this.
export const OBJECT_MIN_HU = 150;
// Nothing of the body's own is this dense so near its surface: teeth lie deeper.
export const METAL_MIN_HU = 2000;
// The surface the relief picture is of: where a ray first meets something this
// dense. A shirt's single layer stays under it, so stitching, seams and whatever
// is sewn on stand proud of the skin behind the cloth. A lone voxel that dense
// in the air is noise, unless what follows it is denser than air too.
const SURFACE_MIN_HU = -600;
const SURFACE_FOLLOW_HU = -850;
// The surfaces lettering is looked for on (stitchedLettering.js): where a ray
// first meets something as dense as each of these, with nothing asked of what
// follows, since a stitch on a loose shirt is a thin thing with air behind it.
// A level shows lettering when it lies above the cloth and below what the
// lettering is made of, and that differs. Thread on a thin shirt (cloth from
// -950 to -670 HU, thread from -600 to -450) shows at the first and is gone by
// -450. Dense print (up to -40 HU, on thicker cloth) shows only at the second.
// At a level the cloth itself half reaches, the surface breaks into islands
// and buries the lettering, as it did at -700 on that shirt.
export const LETTERING_LEVELS_HU = [-600, -150];
// A slice that never came counts as air.
const AIR_HU = -1000;
// Each surface depth is set against the mean of this much surface about it, and
// what stands further proud or deep than RELIEF_CLIP_MM counts as that much.
const RELIEF_WINDOW_MM = 12;
const RELIEF_CLIP_MM = 1.5;
const MIN_KNOWN_SHARE_OF_WINDOW = 0.7;
// The relief picture is drawn at half the finer voxel pitch, since a letter a
// few voxels tall needs the room to be read. Voxels coarser than these can't
// hold lettering that small, so they get no relief picture.
const RELIEF_MAX_ACROSS_MM = 0.9;
const RELIEF_MAX_DOWN_MM = 1.3;
const RELIEF_PITCH_SHARE = 0.5;

const VOXEL_ORDER = {
  left: { axis: 0, sign: 1 },
  posterior: { axis: 1, sign: 1 },
  superior: { axis: 2, sign: 1 },
};

/**
 * Each picture as a camera on that side of the patient would see it, upright.
 * Patient space is LPS: +x left, +y posterior, +z superior.
 */
function viewLayouts(direction) {
  const { left, posterior, superior } = patientAxes(direction) ?? VOXEL_ORDER;
  return [
    {
      key: "front",
      depth: posterior,
      across: left,
      flipAcross: left.sign < 0,
      down: superior,
      flipDown: superior.sign > 0,
    },
    {
      key: "side",
      depth: left,
      across: posterior,
      flipAcross: posterior.sign < 0,
      down: superior,
      flipDown: superior.sign > 0,
    },
    {
      key: "top",
      depth: superior,
      across: left,
      flipAcross: left.sign > 0,
      down: posterior,
      flipDown: posterior.sign < 0,
    },
  ];
}

function createView(layout, dimensions) {
  const width = dimensions[layout.across.axis];
  const height = dimensions[layout.down.axis];
  const strides = [0, 0, 0];
  strides[layout.across.axis] = 1;
  strides[layout.down.axis] = width;
  return {
    ...layout,
    width,
    height,
    strides,
    values: new Float32Array(width * height).fill(-Infinity),
    depths: new Uint16Array(width * height),
  };
}

function addSliceToView(view, pixels, k, sliceWidth, sliceHeight) {
  const { values, depths, strides } = view;
  const depthAxis = view.depth.axis;
  const [stepI, stepJ, stepK] = strides;
  for (let j = 0; j < sliceHeight; j += 1) {
    const rowStart = j * sliceWidth;
    const rowOut = k * stepK + j * stepJ;
    for (let i = 0; i < sliceWidth; i += 1) {
      const value = pixels[rowStart + i];
      const at = rowOut + i * stepI;
      if (value > values[at]) {
        values[at] = value;
        depths[at] = depthAxis === 2 ? k : depthAxis === 1 ? j : i;
      }
    }
  }
}

// How far in the body starts on a ray, in voxels from the camera; -1 if it doesn't.
function bodyStartOnRay(pixels, first, step, count, thickVoxels) {
  let run = 0;
  for (let n = 0; n < count; n += 1) {
    if (pixels[first + n * step] > BODY_MIN_HU) {
      run += 1;
      if (run >= thickVoxels) return n - run + 1;
    } else {
      run = 0;
    }
  }
  return -1;
}

// The densest thing a ray meets before the body, and how thick it is: what's
// worn or lies on the patient is apart from the skin, if only by a layer of
// cloth. Metal counts right on the skin too.
function objectOnRay(pixels, first, step, bodyStart, contactVoxels, voxelMm) {
  let densest = -Infinity;
  let denseVoxels = 0;
  for (let n = 0; n < bodyStart; n += 1) {
    const here = pixels[first + n * step];
    if (here >= OBJECT_MIN_HU) denseVoxels += 1;
    if (here > densest) densest = here;
  }
  for (let n = bodyStart; n < bodyStart + contactVoxels; n += 1) {
    const here = pixels[first + n * step];
    if (here >= METAL_MIN_HU && here > densest) densest = here;
  }
  return { objectHu: densest, objectMm: denseVoxels * voxelMm };
}

// How far along a ray the surface is, in voxels from the camera, to a fraction
// of a voxel: where its density first reaches `minHu`, with the voxel behind it
// no thinner than `followHu`. The body is denser than either, so there's always
// such a place by where the body starts.
function surfaceOnRay(pixels, first, step, bodyStart, minHu, followHu) {
  for (let n = 0; n < bodyStart; n += 1) {
    const here = pixels[first + n * step];
    if (here < minHu) continue;
    if (pixels[first + (n + 1) * step] < followHu) continue;
    if (n === 0) return 0;
    const before = pixels[first + (n - 1) * step];
    return n - (here - minHu) / Math.max(here - before, 1);
  }
  if (bodyStart === 0) return 0;
  const here = pixels[first + bodyStart * step];
  const before = pixels[first + (bodyStart - 1) * step];
  return bodyStart - (here - minHu) / Math.max(here - before, 1);
}

// The brightest voxel lying on the patient along one ray, from the camera inward,
// the densest thing there, and where the surface is.
function outerLayerOfRay(pixels, first, step, count, voxelMm) {
  const thickVoxels = Math.max(2, Math.round(BODY_THICK_MM / voxelMm));
  const bodyStart = bodyStartOnRay(pixels, first, step, count, thickVoxels);
  if (bodyStart < 0) return null;
  let value = OUTER_LOW_HU;
  let voxel = bodyStart;
  for (let n = 0; n < bodyStart - SKIN_BLUR_VOXELS; n += 1) {
    const here = pixels[first + n * step];
    if (here > value) {
      value = here;
      voxel = n;
    }
  }
  const contactVoxels = Math.max(1, Math.round(SKIN_CONTACT_MM / voxelMm));
  for (let n = bodyStart; n < bodyStart + contactVoxels; n += 1) {
    const here = pixels[first + n * step];
    if (here > DENSER_THAN_TISSUE_HU && here > value) {
      value = here;
      voxel = n;
    }
  }
  return {
    value: Math.min(value, OUTER_HIGH_HU),
    voxel,
    surface: surfaceOnRay(
      pixels,
      first,
      step,
      bodyStart,
      SURFACE_MIN_HU,
      SURFACE_FOLLOW_HU,
    ),
    letteringSurfaces: LETTERING_LEVELS_HU.map((levelHu) =>
      surfaceOnRay(pixels, first, step, bodyStart, levelHu, -Infinity),
    ),
    ...objectOnRay(pixels, first, step, bodyStart, contactVoxels, voxelMm),
  };
}

// Rays across a slice, walked from the camera's side. Only for a depth that lies
// within the slices, as the front view's does on axial and sagittal stacks.
// Keeps what a ray found at its place in the outer layer's view. `count` is
// how many voxels the ray has.
function keepRay(view, at, found, count, isLowNearest) {
  view.values[at] = found.value;
  view.depths[at] = isLowNearest ? found.voxel : count - 1 - found.voxel;
  view.objectHu[at] = found.objectHu;
  view.objectMm[at] = found.objectMm;
  view.surfaceFromCamera[at] = found.surface;
  found.letteringSurfaces.forEach((depth, level) => {
    view.letteringSurfaces[level].fromCamera[at] = depth;
  });
}

function addSliceToOuterLayer(view, pixels, k, dimensions, spacing) {
  const { axis, sign } = view.depth;
  const [sliceWidth, sliceHeight] = dimensions;
  const walksRows = axis === 1;
  const rayCount = walksRows ? sliceWidth : sliceHeight;
  const count = walksRows ? sliceHeight : sliceWidth;
  const voxelStep = walksRows ? sliceWidth : 1;
  const acrossStep = walksRows ? view.strides[0] : view.strides[1];
  const isLowNearest = sign > 0;
  for (let ray = 0; ray < rayCount; ray += 1) {
    const rayStart = walksRows ? ray : ray * sliceWidth;
    const first = isLowNearest ? rayStart : rayStart + (count - 1) * voxelStep;
    const step = isLowNearest ? voxelStep : -voxelStep;
    const found = outerLayerOfRay(pixels, first, step, count, spacing[axis]);
    if (!found) continue;
    const at = k * view.strides[2] + ray * acrossStep;
    keepRay(view, at, found, count, isLowNearest);
  }
}

// The outer layer of a stack the front looks through slice by slice: each of
// its rays crosses every slice, so it's made once they're all in, a row of rays
// at a time from `fromRow` until `deadline` (a performance.now() time).
// `slices` are their pixels by slice number; one that's missing counts as air.
// Returns the row to go on from.
function fillOuterLayerAcrossSlices(view, slices, volume, fromRow, deadline) {
  const [sliceWidth, sliceHeight, sliceCount] = volume.dimensions;
  const isLowNearest = view.depth.sign > 0;
  const fromCamera = Array.from(
    { length: sliceCount },
    (_, n) => slices[isLowNearest ? n : sliceCount - 1 - n],
  );
  const ray = new Float32Array(sliceCount);
  let j = fromRow;
  for (; j < sliceHeight && performance.now() < deadline; j += 1) {
    for (let i = 0; i < sliceWidth; i += 1) {
      const inSlice = j * sliceWidth + i;
      for (let n = 0; n < sliceCount; n += 1) {
        ray[n] = fromCamera[n] ? fromCamera[n][inSlice] : AIR_HU;
      }
      const found = outerLayerOfRay(ray, 0, 1, sliceCount, volume.spacing[2]);
      if (!found) continue;
      const at = i * view.strides[0] + j * view.strides[1];
      keepRay(view, at, found, sliceCount, isLowNearest);
    }
  }
  return j;
}

// Besides its picture, the outer layer keeps each ray's densest thing before the
// body and that thing's thickness, for objectsInOuterLayer (viewHits.js), and how
// far in the surface is, for reliefPicture: once as print and seams show on it,
// and once at each level lettering is looked for at.
function createOuterLayerView(frontLayout, dimensions) {
  const view = createView(frontLayout, dimensions);
  const rayCount = view.values.length;
  view.values.fill(OUTER_LOW_HU);
  view.isOuterLayer = true;
  view.objectHu = new Float32Array(rayCount).fill(-Infinity);
  view.objectMm = new Float32Array(rayCount);
  view.surfaceFromCamera = new Float32Array(rayCount).fill(NaN);
  view.letteringSurfaces = LETTERING_LEVELS_HU.map((levelHu) => ({
    levelHu,
    fromCamera: new Float32Array(rayCount).fill(NaN),
  }));
  return view;
}

// Sums of a grid's known values and of how many are known, from its top left
// corner to each place, so any window's mean takes four look-ups.
function runningSums(values, width, height) {
  const stride = width + 1;
  const sums = new Float64Array(stride * (height + 1));
  const counts = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    let rowCount = 0;
    for (let x = 0; x < width; x += 1) {
      const value = values[y * width + x];
      if (Number.isFinite(value)) {
        rowSum += value;
        rowCount += 1;
      }
      const at = (y + 1) * stride + x + 1;
      sums[at] = sums[at - stride] + rowSum;
      counts[at] = counts[at - stride] + rowCount;
    }
  }
  const inWindow = (table, x0, y0, x1, y1) =>
    table[y1 * stride + x1] -
    table[y0 * stride + x1] -
    table[y1 * stride + x0] +
    table[y0 * stride + x0];
  return {
    sumIn: (x0, y0, x1, y1) => inWindow(sums, x0, y0, x1, y1),
    countIn: (x0, y0, x1, y1) => inWindow(counts, x0, y0, x1, y1),
  };
}

// How far each place on a surface of the outer layer stands proud of the surface
// round it, in millimetres, on the view's own grid. Towards the camera is up.
function reliefOnGrid(view, spacing, surfaceFromCamera) {
  const { width, height } = view;
  const depthMm = spacing[view.depth.axis];
  const reachX = Math.max(
    1,
    Math.round(RELIEF_WINDOW_MM / 2 / spacing[view.across.axis]),
  );
  const reachY = Math.max(
    1,
    Math.round(RELIEF_WINDOW_MM / 2 / spacing[view.down.axis]),
  );
  const { sumIn, countIn } = runningSums(surfaceFromCamera, width, height);
  const relief = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(y - reachY, 0);
    const y1 = Math.min(y + reachY + 1, height);
    for (let x = 0; x < width; x += 1) {
      const depth = surfaceFromCamera[y * width + x];
      if (!Number.isFinite(depth)) continue;
      const x0 = Math.max(x - reachX, 0);
      const x1 = Math.min(x + reachX + 1, width);
      const known = countIn(x0, y0, x1, y1);
      // By the body's edge the window is half empty and its mean says little.
      if (known < MIN_KNOWN_SHARE_OF_WINDOW * (y1 - y0) * (x1 - x0)) continue;
      const proud = (sumIn(x0, y0, x1, y1) / known - depth) * depthMm;
      relief[y * width + x] = Math.max(
        -RELIEF_CLIP_MM,
        Math.min(RELIEF_CLIP_MM, proud),
      );
    }
  }
  return relief;
}

// A grid's value between its places.
function valueBetween(values, width, height, x, y) {
  const fromX = Math.min(Math.max(x, 0), width - 1.0001);
  const fromY = Math.min(Math.max(y, 0), height - 1.0001);
  const column = Math.floor(fromX);
  const row = Math.floor(fromY);
  const toRight = fromX - column;
  const toBelow = fromY - row;
  const at = row * width + column;
  const upper = values[at] * (1 - toRight) + values[at + 1] * toRight;
  const lower =
    values[at + width] * (1 - toRight) + values[at + width + 1] * toRight;
  return upper * (1 - toBelow) + lower * toBelow;
}

/**
 * The outer layer's surface as a picture of what stands proud of it, upright
 * and enlarged: lettering that's stitched or embossed shows by its shape alone,
 * as it does to the eye in a 3D rendering, where its density shows nothing.
 *
 * @param {object} view the outer layer's view, from createProjections
 * @param {number[]} spacing the volume's voxel spacing
 * @param {Float32Array} [surfaceFromCamera] which of the view's surfaces: the
 *   one print and seams show on, unless given one of its `letteringSurfaces`
 * @returns {{pixels: Float32Array, width: number, height: number, widen: number,
 *   stretch: number, isRelief: true} | null} millimetres proud of the surface,
 *   with `widen` pixels to one of the view's columns and `stretch` to one of
 *   its rows; null for voxels too coarse to hold small lettering
 */
export function reliefPicture(
  view,
  spacing,
  surfaceFromCamera = view.surfaceFromCamera,
) {
  const acrossMm = spacing[view.across.axis];
  const downMm = spacing[view.down.axis];
  if (acrossMm > RELIEF_MAX_ACROSS_MM || downMm > RELIEF_MAX_DOWN_MM) {
    return null;
  }
  const relief = reliefOnGrid(view, spacing, surfaceFromCamera);
  const pitchMm = RELIEF_PITCH_SHARE * Math.min(acrossMm, downMm);
  const widen = acrossMm / pitchMm;
  const stretch = downMm / pitchMm;
  const width = Math.round(view.width * widen);
  const height = Math.round(view.height * stretch);
  const pixels = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const row = (y + 0.5) / stretch - 0.5;
    const fromRow = view.flipDown ? view.height - 1 - row : row;
    for (let x = 0; x < width; x += 1) {
      const column = (x + 0.5) / widen - 0.5;
      const fromColumn = view.flipAcross ? view.width - 1 - column : column;
      pixels[y * width + x] = valueBetween(
        relief,
        view.width,
        view.height,
        fromColumn,
        fromRow,
      );
    }
  }
  return {
    key: view.key,
    isRelief: true,
    pixels,
    width,
    height,
    widen,
    stretch,
  };
}

/**
 * A picture cut into overlapping tiles no larger than the detector takes at full
 * size: it shrinks anything larger, and small lettering with it.
 *
 * @param {{pixels: Float32Array, width: number, height: number}} picture
 * @param {number} maxSide the longest a tile's side may be
 * @param {number} overlap how far neighbouring tiles share, so that lettering
 *   on a seam is whole in one of them
 * @returns {{x: number, y: number, pixels: Float32Array, width: number,
 *   height: number}[]} each tile with its place in the picture
 */
export function pictureTiles(picture, maxSide, overlap) {
  const startsAlong = (length) => {
    if (length <= maxSide) return [0];
    const count = Math.ceil((length - overlap) / (maxSide - overlap));
    return Array.from({ length: count }, (_, index) =>
      Math.round((index * (length - maxSide)) / (count - 1)),
    );
  };
  const tiles = [];
  for (const y of startsAlong(picture.height)) {
    for (const x of startsAlong(picture.width)) {
      const width = Math.min(maxSide, picture.width);
      const height = Math.min(maxSide, picture.height);
      const pixels = new Float32Array(width * height);
      for (let row = 0; row < height; row += 1) {
        const from = (y + row) * picture.width + x;
        pixels.set(picture.pixels.subarray(from, from + width), row * width);
      }
      tiles.push({ x, y, pixels, width, height });
    }
  }
  return tiles;
}

/**
 * Collects a volume's slices, in any order.
 *
 * @param {object} volume
 * @param {number[]} volume.dimensions
 * @param {number[]} volume.direction nine numbers, rows are the voxel axes
 * @param {number[]} [volume.spacing] needed with `withOuterLayer`
 * @param {{withOuterLayer?: boolean}} [options] also collect the outer layer from
 *   the front, for a CT: `withOuterLayer` adds a view with `isOuterLayer` set
 * @returns {{addSlice: (k: number, pixels: ArrayLike<number>) => void,
 *   finish: (deadline?: number) => boolean, views: object[]}} `finish` is for
 *   once every slice is in. On a stack the front looks through slice by slice
 *   (a coronal one) the outer layer is only made then, and the slices' pixels
 *   are held until it is. It works until `deadline`, a performance.now() time,
 *   and says whether it's done: call it again if not
 */
export function createProjections(
  { dimensions, direction, spacing },
  { withOuterLayer = false } = {},
) {
  const layouts = viewLayouts(direction);
  const views = layouts.map((layout) => createView(layout, dimensions));
  const front = layouts.find((layout) => layout.key === "front");
  const outerLayer = withOuterLayer
    ? createOuterLayerView(front, dimensions)
    : null;
  // A ray of the outer layer lies within a slice, unless the front looks
  // through the slices: then the slices wait for `finish`.
  let slicesToCross = outerLayer && front.depth.axis === 2 ? [] : null;
  let nextRow = 0;
  return {
    views: outerLayer ? [...views, outerLayer] : views,
    addSlice(k, pixels) {
      for (const view of views) {
        addSliceToView(view, pixels, k, dimensions[0], dimensions[1]);
      }
      if (slicesToCross) slicesToCross[k] = pixels;
      else if (outerLayer) {
        addSliceToOuterLayer(outerLayer, pixels, k, dimensions, spacing);
      }
    },
    finish(deadline = Infinity) {
      if (!slicesToCross) return true;
      nextRow = fillOuterLayerAcrossSlices(
        outerLayer,
        slicesToCross,
        { dimensions, spacing },
        nextRow,
        deadline,
      );
      if (nextRow < dimensions[1]) return false;
      slicesToCross = null;
      return true;
    },
  };
}

function rowStretch(view, spacing) {
  const ratio = spacing[view.down.axis] / spacing[view.across.axis];
  return Math.min(Math.max(Math.round(ratio), 1), MAX_ROW_STRETCH);
}

function lowestValue(values) {
  let lowest = Infinity;
  for (let i = 0; i < values.length; i += 1) {
    if (values[i] < lowest) lowest = values[i];
  }
  return Number.isFinite(lowest) ? lowest : 0;
}

/**
 * A view as a picture for the detector: upright, with about square pixels.
 *
 * @param {object} view from createProjections
 * @param {number[]} spacing the volume's voxel spacing
 * @returns {{key: string, pixels: Float32Array, width: number, height: number,
 *   stretch: number}}
 */
export function viewPicture(view, spacing) {
  const { width, height, values, flipAcross, flipDown } = view;
  const stretch = rowStretch(view, spacing);
  const pixels = new Float32Array(width * height * stretch);
  const missing = lowestValue(values);
  for (let row = 0; row < height; row += 1) {
    const fromRow = flipDown ? height - 1 - row : row;
    for (let repeat = 0; repeat < stretch; repeat += 1) {
      const outRow = (row * stretch + repeat) * width;
      for (let x = 0; x < width; x += 1) {
        const fromX = flipAcross ? width - 1 - x : x;
        const value = values[fromRow * width + fromX];
        pixels[outRow + x] = Number.isFinite(value) ? value : missing;
      }
    }
  }
  return { key: view.key, pixels, width, height: height * stretch, stretch };
}

/**
 * A picture shorter than it's wide, padded below to square for a second look.
 * The front and side views of a short volume are short, so lettering of an
 * ordinary size can be too tall for the detector to take for characters there.
 * The padding is the picture again, mirrored, so there's no edge where it
 * starts.
 *
 * @param {{pixels: Float32Array, width: number, height: number}} picture from
 *   viewPicture
 * @returns {object|null} the padded copy, or null for a picture as tall as it's
 *   wide
 */
export function paddedPicture(picture) {
  const { pixels, width, height } = picture;
  if (height >= width) return null;
  const padded = new Float32Array(width * width);
  padded.set(pixels);
  for (let row = height; row < width; row += 1) {
    const cycle = row % (2 * height);
    const from = cycle < height ? cycle : 2 * height - 1 - cycle;
    padded.copyWithin(row * width, from * width, (from + 1) * width);
  }
  return { ...picture, pixels: padded, height: width };
}

// Lettering no taller than one of the volume's rows isn't lettering. Where thick
// slices have each row repeated 5 or 6 times (viewPicture), a speck in a single
// slice comes out a block at least as tall as the shortest character the detector
// takes (MIN_CHAR_HEIGHT, 5 pixels, in textShapes.js), and the specks along that
// row share one top and one bottom, as a line of text does.
function isOneRowTall(box, stretch) {
  return box.characterHeight <= stretch;
}

/**
 * What to report for a picture: its own boxes, and from its padded copy only
 * lettering taller than a tenth of the picture, cut to the picture, where none of
 * its own boxes overlaps it. Other boxes on the copy are left out: they're
 * the picture's own again, or false. On a picture under 240 rows, some of the
 * lettering kept could have been taken on the picture itself, and scored lower
 * there. Lettering no taller than one of the volume's rows is left out of both.
 *
 * @param {object[]} boxes found on the picture
 * @param {object[]} paddedBoxes found on its paddedPicture
 * @param {{height: number, stretch?: number}} picture from viewPicture
 * @returns {object[]}
 */
export function withTallLettering(boxes, paddedBoxes, { height, stretch = 1 }) {
  const overlaps = (a, b) =>
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height;
  const own = boxes.filter((box) => !isOneRowTall(box, stretch));
  const tall = paddedBoxes
    .filter(
      (box) =>
        box.y < height &&
        box.characterHeight > CHARACTER_HEIGHT_SHARE * height &&
        !isOneRowTall(box, stretch),
    )
    .map((box) => ({ ...box, height: Math.min(box.height, height - box.y) }))
    .filter((box) => !own.some((other) => overlaps(box, other)));
  return [...own, ...tall];
}

function strokeDepthRange(view, acrossRange, downRange) {
  const { width, values, depths } = view;
  let low = Infinity;
  let high = -Infinity;
  for (let down = downRange.min; down <= downRange.max; down += 1) {
    for (let across = acrossRange.min; across <= acrossRange.max; across += 1) {
      const value = values[down * width + across];
      if (value < low) low = value;
      if (value > high) high = value;
    }
  }
  const cutoff = low + STROKE_SHARE * (high - low);
  const found = [];
  for (let down = downRange.min; down <= downRange.max; down += 1) {
    for (let across = acrossRange.min; across <= acrossRange.max; across += 1) {
      const at = down * width + across;
      if (values[at] >= cutoff) found.push(depths[at]);
    }
  }
  found.sort((a, b) => a - b);
  // Past the outliers: a stray bright voxel behind the text shouldn't stretch
  // the mark through the whole volume.
  return {
    min: found[Math.floor(found.length * 0.1)],
    max: found[Math.floor((found.length - 1) * 0.9)],
  };
}

/**
 * Which of a view's rays a place on one of its pictures shows.
 *
 * @param {object} view from createProjections
 * @param {{stretch: number, widen?: number}} picture from viewPicture or
 *   reliefPicture
 * @param {number} x
 * @param {number} y
 * @returns {number} the ray's place in the view's own arrays
 */
export function viewRayAt(view, picture, x, y) {
  const column = Math.min(Math.floor(x / (picture.widen ?? 1)), view.width - 1);
  const row = Math.min(Math.floor(y / picture.stretch), view.height - 1);
  const across = view.flipAcross ? view.width - 1 - column : column;
  const down = view.flipDown ? view.height - 1 - row : row;
  return down * view.width + across;
}

/**
 * Where a hit on a picture is in the volume, in voxels.
 *
 * @param {object} view from createProjections
 * @param {{stretch: number, widen?: number}} picture from viewPicture or
 *   reliefPicture
 * @param {{x: number, y: number, width: number, height: number}} box in the
 *   picture
 * @param {number[]} dimensions
 * @returns {{i: object, j: object, k: object}} each with `min` and `max`
 */
export function pictureBoxToVoxels(view, picture, box, dimensions) {
  const { width, height, flipAcross, flipDown, across, down, depth } = view;
  const fromX = (x) => (flipAcross ? width - 1 - x : x);
  const fromRow = (row) => (flipDown ? height - 1 - row : row);
  const columnOf = (x) =>
    Math.min(Math.floor(x / (picture.widen ?? 1)), width - 1);
  const rowOf = (y) => Math.min(Math.floor(y / picture.stretch), height - 1);
  const corners = [
    fromX(columnOf(box.x)),
    fromX(columnOf(box.x + box.width - 1)),
  ];
  const rows = [fromRow(rowOf(box.y)), fromRow(rowOf(box.y + box.height - 1))];
  const acrossRange = { min: Math.min(...corners), max: Math.max(...corners) };
  const downRange = { min: Math.min(...rows), max: Math.max(...rows) };
  const seen = strokeDepthRange(view, acrossRange, downRange);
  const depthRange = {
    min: Math.max(seen.min - DEPTH_PAD_VOXELS, 0),
    max: Math.min(seen.max + DEPTH_PAD_VOXELS, dimensions[depth.axis] - 1),
  };
  const ranges = [];
  ranges[across.axis] = acrossRange;
  ranges[down.axis] = downRange;
  ranges[depth.axis] = depthRange;
  return { i: ranges[0], j: ranges[1], k: ranges[2] };
}

/**
 * A hit's pixels, for its card in the panel. A copy, so the pictures can go.
 *
 * @param {{pixels: Float32Array, width: number}} picture from viewPicture
 * @param {{x: number, y: number, width: number, height: number}} box
 * @returns {{pixels: Float32Array, columns: number, rows: number}}
 */
export function cropPicture(picture, box) {
  const pixels = new Float32Array(box.width * box.height);
  for (let row = 0; row < box.height; row += 1) {
    const start = (box.y + row) * picture.width + box.x;
    pixels.set(
      picture.pixels.subarray(start, start + box.width),
      row * box.width,
    );
  }
  return { pixels, columns: box.width, rows: box.height };
}

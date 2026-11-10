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

// The brightest voxel lying on the patient along one ray, from the camera inward,
// and the densest thing there.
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
    ...objectOnRay(pixels, first, step, bodyStart, contactVoxels, voxelMm),
  };
}

// Rays across a slice, walked from the camera's side. Only for a depth that lies
// within the slices, as the front view's does on axial and sagittal stacks.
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
    view.values[at] = found.value;
    view.depths[at] = isLowNearest ? found.voxel : count - 1 - found.voxel;
    view.objectHu[at] = found.objectHu;
    view.objectMm[at] = found.objectMm;
  }
}

// Besides its picture, the outer layer keeps each ray's densest thing before the
// body and that thing's thickness, for objectsInOuterLayer (viewHits.js).
function createOuterLayerView(frontLayout, dimensions) {
  const view = createView(frontLayout, dimensions);
  view.values.fill(OUTER_LOW_HU);
  view.isOuterLayer = true;
  view.objectHu = new Float32Array(view.values.length).fill(-Infinity);
  view.objectMm = new Float32Array(view.values.length);
  return view;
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
 * @returns {{addSlice: (k: number, pixels: ArrayLike<number>) => void, views: object[]}}
 */
export function createProjections(
  { dimensions, direction, spacing },
  { withOuterLayer = false } = {},
) {
  const layouts = viewLayouts(direction);
  const views = layouts.map((layout) => createView(layout, dimensions));
  const front = layouts.find((layout) => layout.key === "front");
  const outerLayer =
    withOuterLayer && front.depth.axis !== 2
      ? createOuterLayerView(front, dimensions)
      : null;
  return {
    views: outerLayer ? [...views, outerLayer] : views,
    addSlice(k, pixels) {
      for (const view of views) {
        addSliceToView(view, pixels, k, dimensions[0], dimensions[1]);
      }
      if (outerLayer) {
        addSliceToOuterLayer(outerLayer, pixels, k, dimensions, spacing);
      }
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
 * Where a hit on a picture is in the volume, in voxels.
 *
 * @param {object} view from createProjections
 * @param {{stretch: number}} picture from viewPicture
 * @param {{x: number, y: number, width: number, height: number}} box in the
 *   picture
 * @param {number[]} dimensions
 * @returns {{i: object, j: object, k: object}} each with `min` and `max`
 */
export function pictureBoxToVoxels(view, picture, box, dimensions) {
  const { width, height, flipAcross, flipDown, across, down, depth } = view;
  const fromX = (x) => (flipAcross ? width - 1 - x : x);
  const fromRow = (row) => (flipDown ? height - 1 - row : row);
  const rowOf = (y) => Math.floor(y / picture.stretch);
  const corners = [fromX(box.x), fromX(box.x + box.width - 1)];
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

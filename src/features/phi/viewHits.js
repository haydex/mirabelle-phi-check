/**
 * What the flattened views show besides anatomy: which of the detector's hits
 * there are writing, and which things are worn or lying on the patient.
 *
 * A row of shirt buttons scores as well as a line of letters, so a hit has to
 * pass more than its score here. And a CT's outer layer shows buttons, zips,
 * snaps and jewelry: none of them is PHI, but a name patch, a label or an
 * engraving is found on them by eye, so they get a flag of their own to look at.
 */

import { METAL_MIN_HU, OBJECT_MIN_HU } from "./volumeProjections";

// A hit on a brightest-voxel view scoring this much is kept without being read:
// labels seen this way are often too coarse to read. Under it, a hit has to be
// readable. Measured on public scans, the false hits scored 0.87 at most.
const SURE_VIEW_SCORE = 0.9;
const MAX_OUTER_LAYER_READS = 8;
// On a view the reader has to be sure of a word this long. Two characters are
// enough on a slice, where the series has its say too; here they were most of
// what it made of bone and seams.
export const MIN_SURE_VIEW_CHARACTERS = 3;

// A disc fills this much of the square round it (a whole one fills 0.79, less its
// holes and its blurred rim), and is about as wide as it's tall. A letter's
// strokes fill far less.
const MIN_DISC_FILL = 0.55;
const MAX_DISC_STRETCH = 1.4;
// Specks beside the discs don't make them lettering, and neither does a disc that
// runs into its neighbour or into the bone behind it.
const MIN_BLOB_SHARE_OF_LARGEST = 0.15;
const MIN_DISCS = 2;
const MIN_DISC_SHARE_OF_INK = 0.6;
// Ink is cut midway between a box's ground and its strokes. Discs fill most of
// their box, so its middle value is theirs and can't stand for the ground.
const GROUND_PERCENTILE = 0.1;
const STROKE_PERCENTILE = 0.97;

// On a noisy scan the skin's edge leaves specks this dense just outside the
// body: small, and a voxel thick. A button, a snap or a clasp is neither, and
// metal is told by its density alone. Longer than MAX_OBJECT_MM is a board, a
// cast or a part of the table.
const MIN_OBJECT_MM2 = 40;
const MIN_OBJECT_THICKNESS_MM = 1.5;
const MIN_METAL_MM2 = 8;
const MAX_OBJECT_MM = 250;

const NEIGHBOURS = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

// Each connected patch of a mask, with its bounds and how many pixels it holds.
function blobsOf(mask, width, height) {
  const seen = new Uint8Array(mask.length);
  const blobs = [];
  const stack = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue;
    const blob = { area: 0, x0: width, y0: height, x1: -1, y1: -1 };
    seen[start] = 1;
    stack.push(start);
    while (stack.length > 0) {
      const at = stack.pop();
      const x = at % width;
      const y = (at - x) / width;
      blob.area += 1;
      blob.x0 = Math.min(blob.x0, x);
      blob.x1 = Math.max(blob.x1, x);
      blob.y0 = Math.min(blob.y0, y);
      blob.y1 = Math.max(blob.y1, y);
      for (const [stepX, stepY] of NEIGHBOURS) {
        const toX = x + stepX;
        const toY = y + stepY;
        if (toX < 0 || toY < 0 || toX >= width || toY >= height) continue;
        const to = toY * width + toX;
        if (!mask[to] || seen[to]) continue;
        seen[to] = 1;
        stack.push(to);
      }
    }
    blobs.push(blob);
  }
  return blobs;
}

// The bright strokes within a box of a picture, as a mask of the box.
function inkOfBox({ pixels, width, height }, box) {
  const x0 = Math.max(Math.floor(box.x), 0);
  const y0 = Math.max(Math.floor(box.y), 0);
  const x1 = Math.min(Math.ceil(box.x + box.width), width);
  const y1 = Math.min(Math.ceil(box.y + box.height), height);
  const boxWidth = Math.max(x1 - x0, 0);
  const boxHeight = Math.max(y1 - y0, 0);
  const values = new Float32Array(boxWidth * boxHeight);
  for (let y = 0; y < boxHeight; y += 1) {
    const from = (y0 + y) * width + x0;
    values.set(pixels.subarray(from, from + boxWidth), y * boxWidth);
  }
  const sorted = Float32Array.from(values).sort();
  const at = (share) =>
    sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
  const cut = (at(GROUND_PERCENTILE) + at(STROKE_PERCENTILE)) / 2;
  const mask = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i += 1) mask[i] = values[i] > cut ? 1 : 0;
  return { mask, width: boxWidth, height: boxHeight };
}

const fillOf = ({ area, x0, y0, x1, y1 }) =>
  area / ((x1 - x0 + 1) * (y1 - y0 + 1));

function isDisc(blob) {
  const across = blob.x1 - blob.x0 + 1;
  const down = blob.y1 - blob.y0 + 1;
  const stretch = Math.max(across, down) / Math.min(across, down);
  return stretch <= MAX_DISC_STRETCH && fillOf(blob) >= MIN_DISC_FILL;
}

const areaOf = (blobs) => blobs.reduce((sum, blob) => sum + blob.area, 0);

// The patches of ink in a hit that are large enough to be one of its shapes.
function shapesOfHit(picture, box) {
  const { mask, width, height } = inkOfBox(picture, box);
  const blobs = blobsOf(mask, width, height);
  const largest = Math.max(0, ...blobs.map((blob) => blob.area));
  return blobs.filter(
    (blob) => blob.area >= MIN_BLOB_SHARE_OF_LARGEST * largest,
  );
}

/**
 * Whether what a hit is made of is mostly discs: buttons, snaps, rivets or
 * electrodes in a row, which the detector takes for letters.
 *
 * @param {{pixels: Float32Array, width: number, height: number}} picture a view
 * @param {{x: number, y: number, width: number, height: number}} box a hit on it
 * @returns {boolean}
 */
export function isRowOfDiscs(picture, box) {
  const shapes = shapesOfHit(picture, box);
  const discs = shapes.filter(isDisc);
  return (
    discs.length >= MIN_DISCS &&
    areaOf(discs) >= MIN_DISC_SHARE_OF_INK * areaOf(shapes)
  );
}

/**
 * The detector's hits on a view that are worth a text flag. On a brightest-voxel
 * view a high score is enough, and the rest has to be readable. On a CT's outer
 * layer, folds and seams score as well as letters, so it
 * takes a word the reader is sure of. Rows of discs are no text on either.
 *
 * @param {{isOuterLayer?: boolean}} view from createProjections
 * @param {{pixels: Float32Array, width: number, height: number}} picture the
 *   view as the detector had it
 * @param {object[]} boxes the detector's hits on it
 * @param {(picture: object, boxes: object[]) => Promise<(string | null)[]>}
 *   readKinds what the reader makes of each box, see readTextKind, asked for
 *   MIN_SURE_VIEW_CHARACTERS
 * @returns {Promise<object[]>}
 */
export async function hitsWorthFlagging(view, picture, boxes, readKinds) {
  const lettering = boxes.filter((box) => !isRowOfDiscs(picture, box));
  if (view.isOuterLayer) {
    const tried = lettering.slice(0, MAX_OUTER_LAYER_READS);
    const kinds = await readKinds(picture, tried);
    return tried.filter((_, index) => kinds[index] === "other");
  }
  const sure = lettering.filter((box) => box.score >= SURE_VIEW_SCORE);
  const unsure = lettering.filter((box) => box.score < SURE_VIEW_SCORE);
  const kinds = await readKinds(picture, unsure);
  return [
    ...sure,
    ...unsure.filter((_, index) => kinds[index] !== "unreadable"),
  ];
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// A blob's densest value and its typical thickness, from the rays through it.
function measuredObject(blob, view, mask) {
  const thicknesses = [];
  let densest = -Infinity;
  for (let y = blob.y0; y <= blob.y1; y += 1) {
    for (let x = blob.x0; x <= blob.x1; x += 1) {
      const at = y * view.width + x;
      if (!mask[at]) continue;
      thicknesses.push(view.objectMm[at]);
      densest = Math.max(densest, view.objectHu[at]);
    }
  }
  return { ...blob, densest, thicknessMm: median(thicknesses) };
}

/**
 * The dense things in a CT's outer layer that are worn or lie on the patient:
 * each one's place on the view's own grid, before viewPicture turns it upright.
 * The blobs' bounds can take in a neighbour's pixels, which only makes a
 * thickness a little off.
 *
 * @param {{objectHu: Float32Array, objectMm: Float32Array, width: number,
 *   height: number, across: object, down: object}} view the outer layer's view,
 *   from createProjections
 * @param {number[]} spacing the volume's voxel spacing
 * @returns {{x0: number, y0: number, x1: number, y1: number, area: number,
 *   densest: number, thicknessMm: number}[]}
 */
export function objectsInOuterLayer(view, spacing) {
  const { objectHu, width, height } = view;
  const acrossMm = spacing[view.across.axis];
  const downMm = spacing[view.down.axis];
  const mask = new Uint8Array(objectHu.length);
  for (let i = 0; i < objectHu.length; i += 1) {
    mask[i] = objectHu[i] >= OBJECT_MIN_HU ? 1 : 0;
  }
  const isObject = ({ area, densest, thicknessMm, x0, y0, x1, y1 }) => {
    const areaMm2 = area * acrossMm * downMm;
    const longest = Math.max((x1 - x0 + 1) * acrossMm, (y1 - y0 + 1) * downMm);
    if (longest > MAX_OBJECT_MM) return false;
    if (densest >= METAL_MIN_HU) return areaMm2 >= MIN_METAL_MM2;
    return areaMm2 >= MIN_OBJECT_MM2 && thicknessMm >= MIN_OBJECT_THICKNESS_MM;
  };
  return blobsOf(mask, width, height)
    .filter((blob) => blob.area * acrossMm * downMm >= MIN_METAL_MM2)
    .map((blob) => measuredObject(blob, view, mask))
    .filter(isObject);
}

/**
 * The box round all of a view's objects, on its picture.
 *
 * @param {{width: number, height: number, flipAcross: boolean,
 *   flipDown: boolean}} view
 * @param {{stretch: number}} picture from viewPicture
 * @param {object[]} objects from objectsInOuterLayer, at least one
 * @returns {{x: number, y: number, width: number, height: number}}
 */
export function boxAroundObjects(view, picture, objects) {
  const x0 = Math.min(...objects.map((blob) => blob.x0));
  const x1 = Math.max(...objects.map((blob) => blob.x1));
  const y0 = Math.min(...objects.map((blob) => blob.y0));
  const y1 = Math.max(...objects.map((blob) => blob.y1));
  const left = view.flipAcross ? view.width - 1 - x1 : x0;
  const top = view.flipDown ? view.height - 1 - y1 : y0;
  return {
    x: left,
    y: top * picture.stretch,
    width: x1 - x0 + 1,
    height: (y1 - y0 + 1) * picture.stretch,
  };
}

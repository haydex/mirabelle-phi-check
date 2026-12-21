/**
 * An exam's picture as the viewer shows a volume: its four viewports in one
 * square, in the viewer's own order (viewportPanes' GRID_ORDER): Axial and
 * 3D above, Coronal and Sagittal below. Each flat view is the cut through
 * the exam's middle.
 *
 * Drawn from a preview copy (previewVolume.js), with the Explorer preview's
 * flat views (planeGeometry.js) and a still 3D picture (solidPicture.js).
 */
import {
  MIDDLE,
  placeView,
  viewPicture,
  viewsOf,
  voxelAt,
} from "./planeGeometry";
import { solidPicture } from "./solidPicture";

// The whole picture's side, in pixels: sharp on the Navigation panel's large
// picture, and about 30 KB as a JPEG.
const PICTURE_SIDE = 384;
// The line between two views.
const GAP = 2;
const GAP_COLOUR = "#30343a";
const PANE_SIDE = (PICTURE_SIDE - GAP) / 2;
// The 3D view is worked out larger than it is shown, then shrunk, which
// smooths its outline.
const SOLID_SCALE = 1.5;
const JPEG_QUALITY = 0.85;
// Fewer slices than this make no side or front view worth showing.
const FEWEST_SLICES = 4;

// Where each view goes: [column, row].
const PLACES = Object.freeze({
  axial: [0, 0],
  solid: [1, 0],
  coronal: [0, 1],
  sagittal: [1, 1],
});

/**
 * Whether a copy has the four views to show: its slices stack into a solid
 * (previewVolume's `isSolid`) and there are enough of them.
 *
 * @param {object} copy a preview copy
 */
export function hasFourViews(copy) {
  return copy.isSolid && copy.arrived >= FEWEST_SLICES;
}

function canvasOf(picture) {
  const canvas = document.createElement("canvas");
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.getContext("2d").putImageData(picture, 0, 0);
  return canvas;
}

const cornerOf = ([column, row]) => [
  column * (PANE_SIDE + GAP),
  row * (PANE_SIDE + GAP),
];

function drawFlatView(context, copy, view) {
  const [left, top] = cornerOf(PLACES[view.name]);
  const cut = voxelAt(MIDDLE[view.across], copy.size[view.across]);
  const place = placeView(copy, view, PANE_SIDE, PANE_SIDE);
  context.drawImage(
    canvasOf(viewPicture(copy, view, cut)),
    left + place.left,
    top + place.top,
    place.width,
    place.height,
  );
}

function drawSolidView(context, copy) {
  const [left, top] = cornerOf(PLACES.solid);
  const picture = solidPicture(copy, Math.round(PANE_SIDE * SOLID_SCALE));
  context.drawImage(canvasOf(picture), left, top, PANE_SIDE, PANE_SIDE);
}

/**
 * @param {object} copy a preview copy that `hasFourViews`
 * @returns {string} the picture, as a JPEG data URL
 */
export function drawFourViews(copy) {
  const canvas = document.createElement("canvas");
  canvas.width = PICTURE_SIDE;
  canvas.height = PICTURE_SIDE;
  const context = canvas.getContext("2d");
  context.fillStyle = GAP_COLOUR;
  context.fillRect(0, 0, PICTURE_SIDE, PICTURE_SIDE);
  context.fillStyle = "#000";
  Object.values(PLACES).forEach((place) => {
    context.fillRect(...cornerOf(place), PANE_SIDE, PANE_SIDE);
  });
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  viewsOf(copy).forEach((view) => drawFlatView(context, copy, view));
  drawSolidView(context, copy);
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

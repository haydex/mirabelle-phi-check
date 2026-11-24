/**
 * The "Result preview" layer on a 2D pane: a picture of what Accept will do
 * to the image inside the selection, drawn under the green box.
 *
 *   - Blackout   → solid black.
 *   - Mask       → grey noise. Fill sets the grey (0 black … 10 white) and
 *                  Noise how strong the grain is. This is a best guess: the
 *                  masker's source (quasarj/masker) isn't available here, so
 *                  the look is approximate.
 *   - Cut slices → a hatch over every slice the box touches, across the whole
 *                  image, because the masker drops those slices outright.
 *   - Cylinder   → an ellipse in the slice plane. Posda gets the box as
 *                  extents along the volume's own axes (see masking.js
 *                  submitFinalCoords: width/height across a slice, depth
 *                  along the slices), so the cylinder runs along the slices.
 *                  A pane looking across the slices shows the chord its
 *                  plane cuts through that ellipse.
 *
 * The layer is click-through and sits just under the box, so the box's border
 * and handles work as before. Its CSS opacity is the Selection opacity slider:
 * 0 leaves the outline only, 1 the full result.
 */

// Posda's masking values (presentationSlice's FunctionOptions/FormOptions),
// spelled out so this module needn't import the Redux slice.
const MASK = "mask";
const SLICE_REMOVE = "slice_remove";
const CYLINDER = "cylinder";

const LAYER_CLASS = "viewport-mask-effect";

// Under the selection box (z-index 11) and its handles (12).
const LAYER_Z_INDEX = "10";

// How closely the view normal must follow one volume axis before the pane is
// treated as looking straight down it. Oblique panes keep the plain box.
const ALIGNED_COSINE = 0.98;

// The noise tile: TILE_PX grains a side, each drawn GRAIN_PX screen pixels
// wide, so the grain stays visible at any zoom.
const TILE_PX = 64;
const GRAIN_PX = 2;
const LEVELS = 10;

const CUT_SLICES_HATCH =
  "repeating-linear-gradient(-45deg, rgb(0, 0, 0) 0 7px, " +
  "rgba(255, 255, 255, 0.45) 7px 9px)";

const noiseTiles = new Map();

/** Create the (empty, hidden) preview layer inside a pane's element. */
export function createMaskEffectLayer(element) {
  const layer = document.createElement("div");
  layer.className = LAYER_CLASS;
  Object.assign(layer.style, {
    position: "absolute",
    boxSizing: "border-box",
    pointerEvents: "none",
    zIndex: LAYER_Z_INDEX,
    display: "none",
  });
  element.appendChild(layer);
  return layer;
}

/**
 * Paint the layer for `effect` ({ fn, form, noise, fill }) at `opacity`, or
 * hide it when the preview is off (`effect` null).
 */
export function styleMaskEffectLayer(layer, effect, opacity) {
  // The auto-mask boxes restyle on every rendered frame, so skip a repaint
  // that would change nothing.
  const look = effect
    ? `${effect.fn}:${effect.noise}:${effect.fill}:${opacity ?? 1}`
    : "";
  if (layer.dataset.look === look) return;
  layer.dataset.look = look;
  if (!effect) {
    layer.style.background = "";
    return;
  }
  layer.style.opacity = String(opacity ?? 1);
  layer.style.imageRendering = "";
  if (effect.fn === SLICE_REMOVE) {
    layer.style.background = CUT_SLICES_HATCH;
  } else if (effect.fn === MASK) {
    layer.style.background = `url(${noiseTile(effect.noise, effect.fill)})`;
    layer.style.backgroundSize = `${TILE_PX * GRAIN_PX}px`;
    layer.style.imageRendering = "pixelated";
  } else {
    layer.style.background = "rgb(0, 0, 0)";
  }
}

/**
 * The IJK bounds `effect` changes on this pane's current slice, given the
 * selection's bounds, and whether it reads as an ellipse here. Null when the
 * effect misses the current slice entirely.
 */
export function maskEffectRegion(viewport, coords, effect) {
  if (effect.fn === SLICE_REMOVE) {
    return { coords: wholeSlices(viewport, coords), ellipse: false };
  }
  if (effect.form !== CYLINDER) {
    return { coords, ellipse: false };
  }
  const view = paneSliceAxis(viewport);
  if (!view) return { coords, ellipse: false };
  if (view.axis === 2) return { coords, ellipse: true };
  return cylinderChord(coords, view);
}

// Every voxel across the slices the box touches.
function wholeSlices(viewport, coords) {
  const imageData = viewport.getImageData()?.imageData;
  const dims = imageData?.getDimensions?.();
  if (!dims) return coords;
  return {
    i: { min: 0, max: dims[0] - 1 },
    j: { min: 0, max: dims[1] - 1 },
    k: { ...coords.k },
  };
}

// The cylinder's footprint on a pane whose plane contains the slice axis: the
// chord its plane cuts through the ellipse across the slices, full depth.
function cylinderChord(coords, { axis, position }) {
  const [cutKey, otherKey] = axis === 0 ? ["i", "j"] : ["j", "i"];
  const cutCentre = (coords[cutKey].min + coords[cutKey].max) / 2;
  const cutRadius = (coords[cutKey].max - coords[cutKey].min + 1) / 2;
  const t = (position - cutCentre) / cutRadius;
  if (Math.abs(t) >= 1) return null;

  const otherCentre = (coords[otherKey].min + coords[otherKey].max) / 2;
  const otherRadius = (coords[otherKey].max - coords[otherKey].min + 1) / 2;
  // placeBoxFrame widens min/max by half a voxel each way, so take that off
  // here to land exactly on the chord.
  const halfWidth = Math.max(otherRadius * Math.sqrt(1 - t * t) - 0.5, 0);
  return {
    coords: {
      ...coords,
      [otherKey]: {
        min: otherCentre - halfWidth,
        max: otherCentre + halfWidth,
      },
    },
    ellipse: false,
  };
}

// Which volume axis (0 i, 1 j, 2 k) this pane looks along, and the current
// slice's fractional index on it. Null for an oblique pane, or one whose
// image data can't map world to index.
function paneSliceAxis(viewport) {
  const imageData = viewport.getImageData()?.imageData;
  if (typeof imageData?.worldToIndex !== "function") return null;
  const { viewPlaneNormal, focalPoint } = viewport.getCamera();
  const here = imageData.worldToIndex(focalPoint, [0, 0, 0]);
  const ahead = imageData.worldToIndex(
    focalPoint.map((value, axis) => value + viewPlaneNormal[axis]),
    [0, 0, 0],
  );
  const spacing = imageData.getSpacing();
  // One millimetre along the normal, in millimetres along each volume axis.
  const step = here.map((value, axis) => (ahead[axis] - value) * spacing[axis]);
  const length = Math.hypot(...step);
  if (!length) return null;
  let axis = 0;
  for (let next = 1; next < 3; next += 1) {
    if (Math.abs(step[next]) > Math.abs(step[axis])) axis = next;
  }
  if (Math.abs(step[axis]) / length < ALIGNED_COSINE) return null;
  return { axis, position: here[axis] };
}

// A grey noise tile as a data URL, cached per Noise/Fill pair. Fill 0–10 is
// the mean grey from black to white; Noise 0–10 is how far each grain may
// stray from it.
function noiseTile(noise, fill) {
  const key = `${noise}:${fill}`;
  const cached = noiseTiles.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = TILE_PX;
  canvas.height = TILE_PX;
  const context = canvas.getContext("2d");
  const pixels = context.createImageData(TILE_PX, TILE_PX);
  const mean = (fill / LEVELS) * 255;
  const spread = (noise / LEVELS) * 128;
  for (let index = 0; index < pixels.data.length; index += 4) {
    const grey = Math.min(
      Math.max(mean + (Math.random() * 2 - 1) * spread, 0),
      255,
    );
    pixels.data[index] = grey;
    pixels.data[index + 1] = grey;
    pixels.data[index + 2] = grey;
    pixels.data[index + 3] = 255;
  }
  context.putImageData(pixels, 0, 0);
  const url = canvas.toDataURL();
  noiseTiles.set(key, url);
  return url;
}

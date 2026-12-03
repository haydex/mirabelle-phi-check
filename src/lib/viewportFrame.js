/**
 * DOM overlays for the 2D viewports:
 *   - the data-boundary frame (the drawing limits),
 *   - the mask-selection box (the expanded region) in the slice plane, and
 *   - the previous mask's box, the geometry this exam was already masked with.
 *
 * Both are drawn as plain DOM borders rather than vtk actors so they can't be
 * clipped by the viewport's slab and are trivial to style. Cornerstone won't
 * draw the labelmap outline where the mask meets the image edge (there's no
 * "outside" voxel there), so for a full expand the mask has no visible outline
 * at all — these overlays make the box edges visible regardless.
 *
 * Positions are recomputed on every IMAGE_RENDERED via worldToCanvas, so the
 * overlays track zoom, pan, and slice scrolling. The mask box is also gated to
 * the slices the box actually covers, so it only appears where it applies.
 */

import { viewportOfElement } from "@/engine";
import { Enums } from "@/engine/enums";

import {
  createMaskEffectLayer,
  maskEffectRegion,
  styleMaskEffectLayer,
} from "@/lib/maskEffect2D";
import {
  submittedMaskLabel,
  subscribeSettings,
} from "@/features/settings/settingsStore";
import { messages } from "@/lib/messages";

// The height a box's label needs above it, in CSS px.
const LABEL_ROOM_PX = 22;

const DATA_FRAME_CLASS = "viewport-data-frame";
const MASK_BOX_CLASS = "viewport-mask-box";
const MASK_BOX_HANDLE_CLASS = "viewport-mask-box-handle";
const PREV_MASK_BOX_CLASS = "viewport-prev-mask-box";

// The curator can rename the previous mask in Settings, and the new name
// shows at once on every label on the page. The labels are looked up in the
// page each time, not kept by a listener each: a pane can close before the
// page takes its boxes off it (on Reload, Next or a change of Viewer the
// panes go first), and a label still listening then asked a pane that no
// longer exists where to stand. That failed, and stopped the settings change
// from reaching whatever listened after it.
function renamePreviousMaskLabels() {
  document
    .querySelectorAll(`.${PREV_MASK_BOX_CLASS}-label`)
    .forEach((label) => {
      label.textContent = submittedMaskLabel();
      // A 3D label stands by its own width, which has just changed.
      label.__placeAgain?.();
    });
}
subscribeSettings(renamePreviousMaskLabels);

// The room the selection's × needs past the box's top-right corner, in CSS px:
// above it, and to its right, where the slice bar also runs down the pane.
const REMOVE_ROOM_ABOVE_PX = 28;
const REMOVE_ROOM_BESIDE_PX = 44;

// The 8 corners of a box as (i, j, k) ∈ {0, 1}: 0 picks the low bound, 1 the
// high bound along that axis.
const CORNERS = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [1, 1, 1],
  [0, 1, 1],
];

// World positions of a box's 8 corners, given low/high index-space bounds.
// Returns null if the image data can't map indices to world (e.g. the CPU
// rendering fallback exposes no indexToWorld), so callers can skip gracefully.
function boxWorldCorners(imageData, lo, hi) {
  if (typeof imageData.indexToWorld !== "function") {
    return null;
  }
  return CORNERS.map(([ci, cj, ck]) =>
    imageData.indexToWorld(
      [ci ? hi[0] : lo[0], cj ? hi[1] : lo[1], ck ? hi[2] : lo[2]],
      [0, 0, 0],
    ),
  );
}

// Canvas-space bounding rect (CSS px, element-relative) of world corners.
function canvasRect(viewport, corners) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  corners.forEach((world) => {
    const [x, y] = viewport.worldToCanvas(world);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  });
  return { left: minX, top: minY, width: maxX - minX, height: maxY - minY };
}

// True if the current slice passes through the box. We compare the box's depth
// range along the view normal with the slice's depth (the focal point).
function sliceIntersectsCorners(viewport, corners, imageData) {
  const { viewPlaneNormal, focalPoint } = viewport.getCamera();
  const depth = (p) =>
    p[0] * viewPlaneNormal[0] +
    p[1] * viewPlaneNormal[1] +
    p[2] * viewPlaneNormal[2];

  let dMin = Infinity;
  let dMax = -Infinity;
  corners.forEach((c) => {
    const d = depth(c);
    if (d < dMin) dMin = d;
    if (d > dMax) dMax = d;
  });

  const sliceDepth = depth(focalPoint);
  const eps = 0.5 * Math.min(...imageData.getSpacing());
  return sliceDepth >= dMin - eps && sliceDepth <= dMax + eps;
}

function positionFrame(frame, rect) {
  frame.style.left = `${rect.left}px`;
  frame.style.top = `${rect.top}px`;
  frame.style.width = `${rect.width}px`;
  frame.style.height = `${rect.height}px`;
}

/**
 * Position a box overlay over `coords` (IJK min/max bounds) in this viewport,
 * hiding it where the box doesn't apply: no image data yet, no index→world
 * transform, or — unless gateBySlice is false — a slice the box doesn't cover.
 * Shared by the selection box and the previous mask's box, which differ only
 * in what they let you do with the div, not in where it goes.
 */
export function placeBoxFrame(viewport, frame, coords, gateBySlice) {
  const imageData = viewport.getImageData()?.imageData;
  if (!imageData) {
    frame.style.display = "none";
    return;
  }
  const lo = [coords.i.min - 0.5, coords.j.min - 0.5, coords.k.min - 0.5];
  const hi = [coords.i.max + 0.5, coords.j.max + 0.5, coords.k.max + 0.5];
  const corners = boxWorldCorners(imageData, lo, hi);
  const hidden =
    !corners ||
    (gateBySlice !== false &&
      !sliceIntersectsCorners(viewport, corners, imageData));
  if (hidden) {
    frame.style.display = "none";
    return;
  }
  frame.style.display = "block";
  positionFrame(frame, canvasRect(viewport, corners));
}

// The translucent middle at the current opacity, as a CSS colour — or null to
// leave the stylesheet's default background alone (callers that don't pass
// fill settings keep the old look).
function fillBackground({ fillColor, fillAlpha, opacity }) {
  if (!fillColor || fillAlpha === undefined) return null;
  const alpha = fillAlpha * (opacity === undefined ? 1 : opacity);
  const rgb = fillColor.map((channel) => Math.round(channel * 255)).join(", ");
  return `rgba(${rgb}, ${alpha})`;
}

/**
 * Position a Result preview layer over what a box's `effect` changes on this
 * slice (see lib/maskEffect2D), or hide it when the preview is off. Shared by
 * the selection box and the auto-mask mode's boxes.
 */
export function placeMaskEffectLayer(
  viewport,
  layer,
  coords,
  effect,
  gateBySlice,
) {
  const region = effect ? maskEffectRegion(viewport, coords, effect) : null;
  if (!region) {
    layer.style.display = "none";
    return;
  }
  placeBoxFrame(viewport, layer, region.coords, gateBySlice);
  layer.style.borderRadius = region.ellipse ? "50%" : "";
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

// The eight resize handles, given by which canvas side each one drives:
//   cx/cy are "min" (left/top), "max" (right/bottom), or null (that axis is
//   not driven — an edge handle). Positions are CSS percentages within the box.
const HANDLE_SPECS = [
  { cx: "min", cy: "min", left: "0%", top: "0%", cursor: "nwse-resize" },
  { cx: "max", cy: "min", left: "100%", top: "0%", cursor: "nesw-resize" },
  { cx: "min", cy: "max", left: "0%", top: "100%", cursor: "nesw-resize" },
  { cx: "max", cy: "max", left: "100%", top: "100%", cursor: "nwse-resize" },
  { cx: null, cy: "min", left: "50%", top: "0%", cursor: "ns-resize" },
  { cx: null, cy: "max", left: "50%", top: "100%", cursor: "ns-resize" },
  { cx: "min", cy: null, left: "0%", top: "50%", cursor: "ew-resize" },
  { cx: "max", cy: null, left: "100%", top: "50%", cursor: "ew-resize" },
];

const AXIS_KEYS = ["i", "j", "k"];

// Work out how in-plane cursor movement maps to IJK for this viewport. The IJK
// axis whose one-voxel step barely moves on screen is the slice/depth axis and
// stays fixed; the other two are in-plane. We also record which canvas axis
// (x/y) each in-plane IJK axis follows and in which direction, so a handle drag
// can set the right bound. Returns null if the mapping can't be derived.
function inPlaneAxisMapping(viewport, imageData, coords) {
  const center = [
    (coords.i.min + coords.i.max) / 2,
    (coords.j.min + coords.j.max) / 2,
    (coords.k.min + coords.k.max) / 2,
  ];
  const c0 = viewport.worldToCanvas(imageData.indexToWorld(center, [0, 0, 0]));
  const deltas = [0, 1, 2].map((axis) => {
    const stepped = [...center];
    stepped[axis] += 1;
    const c1 = viewport.worldToCanvas(
      imageData.indexToWorld(stepped, [0, 0, 0]),
    );
    return [c1[0] - c0[0], c1[1] - c0[1]];
  });
  const mag = deltas.map(([dx, dy]) => Math.hypot(dx, dy));

  let depthAxis = 0;
  for (let a = 1; a < 3; a += 1) {
    if (mag[a] < mag[depthAxis]) depthAxis = a;
  }
  const [a, b] = [0, 1, 2].filter((axis) => axis !== depthAxis);
  const [axisX, axisY] =
    Math.abs(deltas[a][0]) >= Math.abs(deltas[b][0]) ? [a, b] : [b, a];

  return {
    axisX,
    axisY,
    signX: Math.sign(deltas[axisX][0]) || 1,
    signY: Math.sign(deltas[axisY][1]) || 1,
  };
}

// Translate a canvas side ("min"/"max") into the IJK bound it controls, given
// the orientation sign for that axis. A right-edge handle ("max" in canvas)
// drives the IJK max only when the axis increases rightward (sign > 0).
function canvasSideToIjkSide(canvasSide, sign) {
  const highSide = canvasSide === "max";
  return highSide === sign > 0 ? "max" : "min";
}

// Move one IJK bound to the dragged value, rounded, clamped to the volume, and
// kept from crossing the opposite bound (so the box never inverts).
function setBound(coords, axisKey, ijkSide, value, dimSize) {
  const rounded = Math.round(value);
  const bound = coords[axisKey];
  if (ijkSide === "max") {
    bound.max = clamp(rounded, bound.min, dimSize - 1);
  } else {
    bound.min = clamp(rounded, 0, bound.max);
  }
}

// Shift one axis of the box by delta voxels, keeping its size and clamping the
// shift so the box stays fully inside the volume.
function translateBound(coords, axisKey, delta, dimSize) {
  const bound = coords[axisKey];
  const shift = clamp(delta, -bound.min, dimSize - 1 - bound.max);
  bound.min += shift;
  bound.max += shift;
}

export function cloneCoords(coords) {
  return {
    i: { ...coords.i },
    j: { ...coords.j },
    k: { ...coords.k },
  };
}

// Fractional IJK position of a mouse event in the given viewport. `rect` is
// the viewport element's bounding rect, captured once at drag start — reading
// it per mousemove forces a reflow after every frame-position style write.
function cursorIjk(viewport, imageData, event, rect) {
  const world = viewport.canvasToWorld([
    event.clientX - rect.left,
    event.clientY - rect.top,
  ]);
  return imageData.worldToIndex(world, [0, 0, 0]);
}

/**
 * Attach the data-boundary frame to a viewport's element. Spans the whole
 * volume, so it's shown on every slice. Returns a detach function.
 */
export function attachDataFrame(viewport, element) {
  const frame = document.createElement("div");
  frame.className = DATA_FRAME_CLASS;
  element.appendChild(frame);

  const update = () => {
    const imageData = viewport.getImageData()?.imageData;
    if (!imageData) {
      return;
    }
    const [iSize, jSize, kSize] = imageData.getDimensions();
    const corners = boxWorldCorners(
      imageData,
      [-0.5, -0.5, -0.5],
      [iSize - 0.5, jSize - 0.5, kSize - 0.5],
    );
    if (corners) {
      positionFrame(frame, canvasRect(viewport, corners));
    }
  };

  element.addEventListener(Enums.Events.IMAGE_RENDERED, update);
  update();

  return () => {
    element.removeEventListener(Enums.Events.IMAGE_RENDERED, update);
    frame.remove();
  };
}

// The × on the selection box's top-right corner. It carries the shortcut's id,
// so its tooltip shows the keys that do the same.
function createRemoveButton(onRemove) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `${MASK_BOX_CLASS}-remove`;
  button.textContent = "×";
  button.setAttribute("aria-label", messages.viewport.removeSelection);
  button.dataset.tip = messages.viewport.removeSelection;
  button.dataset.shortcut = "mask.removeSelection";
  // Not a drag of the box underneath, and not a stroke on the image.
  button.addEventListener("pointerdown", (event) => event.stopPropagation());
  button.addEventListener("mousedown", (event) => event.stopPropagation());
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    onRemove();
  });
  return button;
}

// The pane's width in CSS px, from the canvas's own size: reading the layout
// here would force one on every step of a drag.
function paneWidth(viewport) {
  const { canvas } = viewport;
  return canvas ? canvas.width / (window.devicePixelRatio || 1) : Infinity;
}

// Whether the × has room outside the box's top-right corner. Against the
// pane's top or right edge it would be cut off, so it comes inside the box.
function removeButtonFitsOutside(viewport, frame) {
  const top = parseFloat(frame.style.top) || 0;
  const left = parseFloat(frame.style.left) || 0;
  const width = parseFloat(frame.style.width) || 0;
  const roomBeside = paneWidth(viewport) - (left + width);
  return top >= REMOVE_ROOM_ABOVE_PX && roomBeside >= REMOVE_ROOM_BESIDE_PX;
}

/**
 * Draw (or replace) the mask-selection box on a 2D viewport. `coords` are the
 * IJK min/max bounds (from getLabelmapBounds). The overlay is hidden on slices the
 * box doesn't cover. Cleanup is stored on the element; removeMaskBox2D clears
 * it. With `options.onRemove` the box carries an × that calls it.
 */
export function addMaskBox2D(viewport, coords, options = {}) {
  const element = viewport.element;

  // Re-point the overlay that's already up rather than rebuilding it. A
  // rebuild drops the very div a drag may be holding — and because the drag's
  // pointer listeners live on `window` (see beginDrag), it would keep running
  // against the detached node and commit bounds the on-screen box never
  // showed, while a freshly built box sat at the pre-drag position. It also
  // churned 9 divs and 10 listeners per pane on every refresh.
  if (element.__maskBox2dApply) {
    element.__maskBox2dApply(coords, options);
    return;
  }

  // The Result preview sits under the box, so it goes in first.
  const effectLayer = createMaskEffectLayer(element);
  const frame = document.createElement("div");
  frame.className = MASK_BOX_CLASS;
  // Names the box on the image, as the submitted mask's box is named. A
  // child, so it follows the box and hides with it off-slice.
  const label = document.createElement("span");
  label.className = `${MASK_BOX_CLASS}-label`;
  label.textContent = messages.viewport.selectionLabel;
  frame.appendChild(label);
  element.appendChild(frame);

  // Current draw options. Replaced wholesale by __maskBox2dApply, so the
  // handlers below must read through `settings` rather than capturing
  // `options` — otherwise a refresh would leave the box committing through
  // the callbacks of a previous render.
  let settings = options;

  // The box the handles are dragging. Starts at the committed bounds and is
  // mutated live during a drag; on release the final value is handed back to
  // the caller via onResize.
  let liveCoords = cloneCoords(coords);

  // True between mousedown and mouseup on this pane's box. While it's set, an
  // external refresh restyles the box but must not move it: the in-flight drag
  // owns the bounds until it commits.
  let dragging = false;
  let dragStartCoords;

  // Hide the box on slices it doesn't cover (volume). For a single-image
  // stack the box always applies, so callers pass gateBySlice: false.
  const update = () => {
    placeBoxFrame(viewport, frame, liveCoords, settings.gateBySlice);
    // The label sits above the box, and inside it where the pane's top edge
    // leaves no room above.
    const top = parseFloat(frame.style.top) || 0;
    frame.classList.toggle("label-inside", top < LABEL_ROOM_PX);
    frame.classList.toggle(
      "remove-inside",
      !removeButtonFitsOutside(viewport, frame),
    );
    placeMaskEffectLayer(
      viewport,
      effectLayer,
      liveCoords,
      settings.effect,
      settings.gateBySlice,
    );
  };

  const hooks = {
    getCoords: () => liveCoords,
    setCoords: (next) => {
      liveCoords = next;
      update();
      // Fires on every drag step (not just on release) so callers can mirror
      // the in-progress box elsewhere — e.g. the 3D pane. onResize still
      // commits the final bounds on mouse-up.
      settings.onLiveResize?.(liveCoords);
    },
    // Move/resize is live only while the caller supplies onResize — under
    // window level / crosshairs the box is frozen and click-through so those
    // tools get the clicks. Read per event, not captured, so a tool change
    // takes effect without rebuilding the overlay.
    isInteractive: () => Boolean(settings.onResize),
    begin: () => {
      dragStartCoords = cloneCoords(liveCoords);
      dragging = true;
    },
    commit: () => {
      dragging = false;
      settings.onResize?.(liveCoords);
    },
    cancel: () => {
      dragging = false;
      liveCoords = dragStartCoords;
      update();
      // Restore authoritative overlays, including full-quality 3D rendering.
      if (settings.onCancelResize) settings.onCancelResize();
      else settings.onLiveResize?.(liveCoords);
    },
  };

  const { handles, cancelDrag } = attachBoxInteractions(viewport, frame, hooks);

  // Read through `settings`, like the hooks above, so a refresh can't leave
  // the × calling a previous render's callback.
  const removeButton = createRemoveButton(() => settings.onRemove?.());
  frame.appendChild(removeButton);

  const applyStyle = () => {
    frame.style.borderColor = settings.borderColor || "";
    // The opacity slider drives the SURFACE only: the translucent middle
    // fades while the border and the resize handles keep full strength, so
    // turning the glass down never makes the selection outline harder to find
    // or grab. (Removing the box entirely is the eye toggle's job.) Element
    // opacity is deliberately not used — it scales border, fill and handles
    // as one, and an element at opacity 0 still takes pointer events, which
    // once left invisible-but-working drag handles on screen.
    // With the Result preview on, the preview is the fill: green glass over
    // it would tint the black or grey the curator is checking.
    const background = settings.effect ? "none" : fillBackground(settings);
    frame.style.background = background === null ? "" : background;
    styleMaskEffectLayer(effectLayer, settings.effect, settings.opacity);
    const interactive = hooks.isInteractive();
    frame.style.pointerEvents = interactive ? "auto" : "none";
    frame.style.cursor = interactive ? "move" : "";
    handles.forEach((handle) => {
      handle.style.display = interactive ? "block" : "none";
    });
    // The × moves out past the corner handle while the handles show.
    frame.classList.toggle("has-handles", interactive);
    removeButton.style.display = settings.onRemove ? "" : "none";
  };

  element.addEventListener(Enums.Events.IMAGE_RENDERED, update);

  // Re-point and restyle this overlay in place (the addMaskBox2D re-entry
  // above). Style always lands; the bounds are left alone mid-drag.
  element.__maskBox2dApply = (nextCoords, nextOptions) => {
    settings = nextOptions;
    applyStyle();
    if (!dragging) {
      liveCoords = cloneCoords(nextCoords);
    }
    update();
  };

  // Let external code drive this box's position — used to mirror a drag
  // happening in another pane onto this one. Reassigns the live bounds and
  // repositions immediately; update() still gates the box to the slices it
  // covers, so it shows only where it applies. Ignored on the pane that owns
  // the drag, which is already showing exactly these bounds.
  element.__maskBox2dSetLive = (next) => {
    if (dragging) return;
    liveCoords = cloneCoords(next);
    update();
  };

  // Let external code restyle this box's opacity in place (the mask opacity
  // slider) without rebuilding the overlay. Only the fill background moves —
  // applyStyle keeps border and handles at full strength.
  element.__maskBox2dSetOpacity = (next) => {
    settings = { ...settings, opacity: next };
    applyStyle();
  };

  // Turn the Result preview on or off, or show a new Function, Shape, Noise
  // or Fill, in place. `effect` is { fn, form, noise, fill }, or null for off.
  element.__maskBox2dSetEffect = (effect) => {
    settings = { ...settings, effect };
    applyStyle();
    update();
  };

  element.__maskBox2dCleanup = () => {
    cancelDrag();
    element.removeEventListener(Enums.Events.IMAGE_RENDERED, update);
    frame.remove();
    effectLayer.remove();
    delete element.__maskBox2dCleanup;
    delete element.__maskBox2dApply;
    delete element.__maskBox2dSetLive;
    delete element.__maskBox2dSetOpacity;
    delete element.__maskBox2dSetEffect;
  };

  applyStyle();
  update();
}

/**
 * Draw (or replace) the PREVIOUS mask's box on a 2D viewport — the geometry
 * this exam was already masked with, in its own colour.
 *
 * Deliberately far simpler than addMaskBox2D: this box is a read-only
 * reference, so it has no handles, takes no pointer events, and never has to
 * survive a drag. It only has to track zoom/pan/slice, which it does off the
 * same IMAGE_RENDERED it shares with the selection box.
 *
 * @param {object} viewport A cornerstone 2D viewport.
 * @param {{i,j,k}} coords IJK min/max bounds of the previous mask.
 * @param {{borderColor?: string, fillColor?: number[], fillAlpha?: number,
 *   opacity?: number, gateBySlice?: boolean}} [options] `opacity` scales the
 *   translucent middle only, exactly as it does for the selection box.
 */
export function addPreviousMaskBox2D(viewport, coords, options = {}) {
  const element = viewport.element;

  // Re-point the overlay that's already up rather than rebuilding it (same
  // reasoning as addMaskBox2D: fewer nodes, no listener churn per refresh).
  if (element.__prevMaskBox2dApply) {
    element.__prevMaskBox2dApply(coords, options);
    return;
  }

  const frame = document.createElement("div");
  frame.className = PREV_MASK_BOX_CLASS;
  // Names the box on the image, so the amber outline isn't taken for a
  // selection; a child, so it follows the box and hides with it off-slice.
  const label = document.createElement("span");
  label.className = `${PREV_MASK_BOX_CLASS}-label`;
  // The curator can rename it in Settings (renamePreviousMaskLabels).
  label.textContent = submittedMaskLabel();
  frame.appendChild(label);
  element.appendChild(frame);

  let settings = options;
  let boxCoords = coords;

  const update = () =>
    placeBoxFrame(viewport, frame, boxCoords, settings.gateBySlice);

  const applyStyle = () => {
    frame.style.borderColor = settings.borderColor || "";
    // Surfaces only, like the selection box: the outline stays full strength
    // at every slider position so the previous mask's extent is still
    // readable when its glass is turned all the way down.
    const background = fillBackground(settings);
    frame.style.background = background === null ? "" : background;
  };

  element.addEventListener(Enums.Events.IMAGE_RENDERED, update);

  element.__prevMaskBox2dApply = (nextCoords, nextOptions) => {
    settings = nextOptions;
    boxCoords = nextCoords;
    applyStyle();
    update();
  };

  // Restyle in place for the opacity slider, without rebuilding the overlay.
  element.__prevMaskBox2dSetOpacity = (next) => {
    settings = { ...settings, opacity: next };
    applyStyle();
  };

  element.__prevMaskBox2dCleanup = () => {
    element.removeEventListener(Enums.Events.IMAGE_RENDERED, update);
    frame.remove();
    delete element.__prevMaskBox2dCleanup;
    delete element.__prevMaskBox2dApply;
    delete element.__prevMaskBox2dSetOpacity;
  };

  applyStyle();
  update();
}

/** Remove the previous mask's box overlay from a 2D viewport, if present. */
export function removePreviousMaskBox2D(viewport) {
  viewport?.element?.__prevMaskBox2dCleanup?.();
}

// Room kept between the 3D label and the pane's edges, in CSS px.
const LABEL_EDGE_PX = 2;

// Put a 3D label at a wanted spot, but kept inside the pane. A pane too small
// to hold it (an off pane is 1 px) shows none.
function placeLabelAt(label, element, wantedLeft, wantedTop) {
  const maxLeft = element.clientWidth - label.offsetWidth - LABEL_EDGE_PX;
  const maxTop = element.clientHeight - label.offsetHeight - LABEL_EDGE_PX;
  // visibility, not display, so the label keeps the size measured above.
  label.style.visibility =
    maxLeft < LABEL_EDGE_PX || maxTop < LABEL_EDGE_PX ? "hidden" : "";
  label.style.left = `${clamp(wantedLeft, LABEL_EDGE_PX, maxLeft)}px`;
  label.style.top = `${clamp(wantedTop, LABEL_EDGE_PX, maxTop)}px`;
}

// How far a 3D label starts in from the box's left end, and how far it stands
// off the box's outline, in CSS px: the 2D labels' numbers.
const LABEL_INSET_PX = 10;
const LABEL_GAP_PX = 4;

// Canvas positions (CSS px, element-relative) of world corners.
function canvasPoints(viewport, corners) {
  return corners.map((world) => viewport.worldToCanvas(world));
}

// The height at which the line from a to b crosses the column x, or null if it
// does not. An upright line gives none: its ends are counted as corners.
function heightOnLine([ax, ay], [bx, by], x) {
  if (ax === bx || x < Math.min(ax, bx) || x > Math.max(ax, bx)) return null;
  return ay + ((x - ax) / (bx - ax)) * (by - ay);
}

// The heights a box's on-screen outline reaches between the columns `left` and
// `right`. A turned box is a tilted shape, so its bounding rectangle's corner
// can be far from it; the shape is convex, though, so its top and bottom over
// the span are the extremes of the corners inside the span and of every
// corner-to-corner line where it crosses the span's two ends. A box that misses
// the span gives all its corners.
function outlineHeights(points, left, right) {
  const heights = points
    .filter(([x]) => x >= left && x <= right)
    .map(([, y]) => y);
  points.forEach((from, index) => {
    points.slice(index + 1).forEach((to) => {
      [left, right].forEach((x) => {
        const height = heightOnLine(from, to, x);
        if (height !== null) heights.push(height);
      });
    });
  });
  return heights.length > 0 ? heights : points.map(([, y]) => y);
}

// Where a 3D label starts, and the outline heights across its width.
function labelSpan(label, points) {
  const left = Math.min(...points.map(([x]) => x)) + LABEL_INSET_PX;
  const heights = outlineHeights(points, left, left + label.offsetWidth);
  return { left, heights };
}

// Hang the 3D label below the box's outline, as in 2D: a box reaching the
// bottom puts it just above that edge.
function placeLabelBelow(label, element, points) {
  const { left, heights } = labelSpan(label, points);
  placeLabelAt(label, element, left, Math.max(...heights) + LABEL_GAP_PX);
}

// The selection's name goes above its box, so a selection drawn over the
// submitted mask leaves both names readable.
function placeLabelAbove(label, element, points) {
  const { left, heights } = labelSpan(label, points);
  const top = Math.min(...heights) - label.offsetHeight - LABEL_GAP_PX;
  placeLabelAt(label, element, left, top);
}

// Name a box on a 3D viewport. The box itself is vtk geometry inside the
// render, so the label is an HTML tag over the pane, re-placed by the box's
// projected corners after every render (the view turns). `imageData` is the
// volume's, for index → world. `slot` is where the element keeps the label's
// cleanup, one per kind of box.
function showBoxLabel3D(viewport, imageData, coords, kind) {
  const element = viewport.element;
  element[kind.slot]?.();
  const lo = [coords.i.min - 0.5, coords.j.min - 0.5, coords.k.min - 0.5];
  const hi = [coords.i.max + 0.5, coords.j.max + 0.5, coords.k.max + 0.5];
  const corners = imageData ? boxWorldCorners(imageData, lo, hi) : null;
  if (!corners) return;

  const label = document.createElement("span");
  label.className = `${kind.className} is-3d`;
  element.appendChild(label);

  const update = () =>
    kind.place(label, element, canvasPoints(viewport, corners));
  label.textContent = kind.text();
  // For a new name from Settings (renamePreviousMaskLabels). Only while this
  // pane is still the one on its element: a pane that has closed can't say
  // where the box is, and asking it fails.
  label.__placeAgain = () => {
    if (viewportOfElement(element) === viewport) update();
  };

  element.addEventListener(Enums.Events.IMAGE_RENDERED, update);
  element[kind.slot] = () => {
    element.removeEventListener(Enums.Events.IMAGE_RENDERED, update);
    label.remove();
    delete element[kind.slot];
  };
  update();
}

const PREVIOUS_MASK_LABEL_3D = {
  slot: "__prevMaskLabel3dCleanup",
  className: `${PREV_MASK_BOX_CLASS}-label`,
  text: submittedMaskLabel,
  place: placeLabelBelow,
};

const SELECTION_LABEL_3D = {
  slot: "__maskLabel3dCleanup",
  className: `${MASK_BOX_CLASS}-label`,
  text: () => messages.viewport.selectionLabel,
  place: placeLabelAbove,
};

/** Name the previous mask's box on a 3D viewport, below it. */
export function addPreviousMaskLabel3D(viewport, imageData, coords) {
  showBoxLabel3D(viewport, imageData, coords, PREVIOUS_MASK_LABEL_3D);
}

/** Remove the previous mask's 3D label, if present. */
export function removePreviousMaskLabel3D(viewport) {
  viewport?.element?.[PREVIOUS_MASK_LABEL_3D.slot]?.();
}

/** Name the selection's box on a 3D viewport, above it. */
export function addMaskLabel3D(viewport, imageData, coords) {
  showBoxLabel3D(viewport, imageData, coords, SELECTION_LABEL_3D);
}

/** Remove the selection's 3D label, if present. */
export function removeMaskLabel3D(viewport) {
  viewport?.element?.[SELECTION_LABEL_3D.slot]?.();
}

// Run a drag: forward each move to onMove, and on release commit the result.
// The box is dragged live via hooks.setCoords inside onMove.
function beginDrag(hooks, downEvent, onMove) {
  hooks.begin();
  let finished = false;
  const cleanup = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("pointerdown", secondPointer, true);
    window.removeEventListener("blur", cancel);
  };
  const cancel = () => {
    if (finished) return;
    finished = true;
    cleanup();
    hooks.cancel();
  };
  const move = (event) => {
    if (event.pointerId !== downEvent.pointerId) return;
    event.preventDefault();
    onMove(event);
  };
  const up = (event) => {
    if (event.pointerId !== downEvent.pointerId) return;
    finished = true;
    cleanup();
    hooks.commit();
  };
  const secondPointer = (event) => {
    if (event.pointerId !== downEvent.pointerId) cancel();
  };
  window.addEventListener("pointermove", move, { passive: false });
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("pointerdown", secondPointer, true);
  window.addEventListener("blur", cancel);
  return cancel;
}

/**
 * Make a 2D mask box editable in the slice plane: drag the body to move it,
 * drag a handle to resize it. Each pane edits the two in-plane IJK axes; the
 * slice (depth) axis is left to the other panes. `hooks` reads/writes the live
 * box and commits the final bounds on mouse-up.
 *
 * Attached once, for the life of the overlay; `hooks.isInteractive()` decides
 * per event whether a drag may start, so switching left-click tools freezes
 * the box without tearing the overlay down. Returns the handle elements so
 * the caller can show/hide them with that same state, and `startMove`, which
 * starts a move from a pointerdown the caller received.
 */
export function attachBoxInteractions(viewport, frame, hooks) {
  let cancelDrag = () => {};
  let suppressTouch = false;
  let disposed = false;
  const dragHooks = {
    ...hooks,
    cancel: () => {
      // A second pointer hands the gesture to Cornerstone's pinch/pan tools.
      suppressTouch = false;
      if (!disposed) hooks.cancel();
    },
  };
  // Cornerstone listens for native touch events on the viewport. A touch on
  // the editable overlay belongs to this drag, just like its mouse events.
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
    frame.addEventListener(type, (event) => {
      if (suppressTouch) event.stopPropagation();
      if (type === "touchend" && event.touches.length === 0)
        suppressTouch = false;
    });
  }
  // Move: drag the box body. Returned too, so a caller can start the same move
  // from a press somewhere else (a Multi box's name label).
  const startMove = (downEvent) => {
    // Left button only; let right/middle (pan/zoom) fall through to the tools.
    if (
      downEvent.button !== 0 ||
      downEvent.isPrimary === false ||
      !hooks.isInteractive()
    )
      return;
    downEvent.preventDefault();
    downEvent.stopPropagation();

    const imageData = viewport.getImageData()?.imageData;
    if (!imageData) return;
    const mapping = inPlaneAxisMapping(viewport, imageData, hooks.getCoords());
    if (!mapping) return;
    const dims = imageData.getDimensions();
    const rect = viewport.element.getBoundingClientRect();
    const startCoords = cloneCoords(hooks.getCoords());
    const startIjk = cursorIjk(viewport, imageData, downEvent, rect);

    suppressTouch = downEvent.pointerType === "touch";
    cancelDrag = beginDrag(dragHooks, downEvent, (moveEvent) => {
      const ijk = cursorIjk(viewport, imageData, moveEvent, rect);
      const next = cloneCoords(startCoords);
      [mapping.axisX, mapping.axisY].forEach((axis) => {
        const delta = Math.round(ijk[axis] - startIjk[axis]);
        translateBound(next, AXIS_KEYS[axis], delta, dims[axis]);
      });
      hooks.setCoords(next);
    });
  };
  frame.addEventListener("pointerdown", startMove);

  // Resize: the eight handles. Each stops propagation so grabbing a handle
  // resizes rather than triggering the body's move.
  const handles = HANDLE_SPECS.map((spec) => {
    const handle = document.createElement("div");
    handle.className = MASK_BOX_HANDLE_CLASS;
    handle.style.left = spec.left;
    handle.style.top = spec.top;
    handle.style.cursor = spec.cursor;
    // Which side of the box it's on, for the stylesheet: on a thin box the
    // handles move out past the edges so they don't cover one another.
    handle.dataset.x = spec.cx ?? "mid";
    handle.dataset.y = spec.cy ?? "mid";

    handle.addEventListener("pointerdown", (downEvent) => {
      if (
        downEvent.button !== 0 ||
        downEvent.isPrimary === false ||
        !hooks.isInteractive()
      )
        return;
      // Keep the drag off the viewport's tools (scissors / pan) and the move.
      downEvent.preventDefault();
      downEvent.stopPropagation();

      const imageData = viewport.getImageData()?.imageData;
      if (!imageData) return;
      const mapping = inPlaneAxisMapping(
        viewport,
        imageData,
        hooks.getCoords(),
      );
      if (!mapping) return;
      const dims = imageData.getDimensions();
      const rect = viewport.element.getBoundingClientRect();

      suppressTouch = downEvent.pointerType === "touch";
      cancelDrag = beginDrag(dragHooks, downEvent, (moveEvent) => {
        const ijk = cursorIjk(viewport, imageData, moveEvent, rect);
        const next = cloneCoords(hooks.getCoords());
        if (spec.cx) {
          setBound(
            next,
            AXIS_KEYS[mapping.axisX],
            canvasSideToIjkSide(spec.cx, mapping.signX),
            ijk[mapping.axisX],
            dims[mapping.axisX],
          );
        }
        if (spec.cy) {
          setBound(
            next,
            AXIS_KEYS[mapping.axisY],
            canvasSideToIjkSide(spec.cy, mapping.signY),
            ijk[mapping.axisY],
            dims[mapping.axisY],
          );
        }
        hooks.setCoords(next);
      });
    });

    frame.appendChild(handle);
    return handle;
  });
  return {
    handles,
    startMove,
    cancelDrag: () => {
      disposed = true;
      suppressTouch = false;
      cancelDrag();
    },
  };
}

/** Remove the mask-selection box overlay from a 2D viewport, if present. */
export function removeMaskBox2D(viewport) {
  viewport?.element?.__maskBox2dCleanup?.();
}

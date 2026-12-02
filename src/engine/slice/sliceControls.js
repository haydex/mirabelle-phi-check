/**
 * Turns pointer movements on a native 2D pane (a volume's plane, or a
 * stack) into what Cornerstone's tools did there: a left drag changes the window, moves the crosshairs or draws a
 * mask rectangle (the Tools panel's choice), a right drag pans or zooms, and
 * the wheel goes through the slices. On a touch screen one finger does the
 * left drag, and two pan and pinch.
 */
import { cache } from "..";
import {
  MOUSE_BUTTONS,
  attachDragControls,
  pan,
  secondaryDrag,
} from "../controls/dragControls";
import { NO_CURSOR, toolCursor } from "../controls/toolCursors";
import { rangeAsWindow, windowAsRange } from "../window";
import { createSelectionDrag } from "./selectionDrag";

export const PRIMARY_DRAGS = Object.freeze({
  window: "window",
  crosshairs: "crosshairs",
  selection: "selection",
});

// Cornerstone's window tool: a pixel of drag changes the window by the
// volume's spread of values over this, or by the stand-in if that is unknown.
const VALUES_PER_STEP = 1024;
const STAND_IN_STEP = 4;
const NARROWEST_WINDOW = 1;

// Each volume's step, worked out once its middle slice is here.
const windowSteps = new Map();

// How much a pixel of drag changes the window: the middle slice's spread of
// values, held to what the scan's bits can hold (burned-in marks often go
// beyond), over VALUES_PER_STEP.
function windowStepOf(pane) {
  const volumeId = pane.getVolumeId();
  if (windowSteps.has(volumeId)) return windowSteps.get(volumeId);
  const volume = cache.getVolume(volumeId);
  const middleId = volume?.imageIds[Math.floor(volume.dimensions[2] / 2)];
  const image = cache.getImage(middleId);
  if (!image) return STAND_IN_STEP;
  const spread = image.maxPixelValue - image.minPixelValue;
  const bitsStored = volume.metadata?.BitsStored;
  const held = Math.min(spread, bitsStored ? 2 ** bitsStored : Infinity);
  const ratio = held / VALUES_PER_STEP;
  const step = (ratio > 1 ? Math.round(ratio) : ratio) || STAND_IN_STEP;
  windowSteps.set(volumeId, step);
  return step;
}

// Sideways widens or narrows the window. Up and down moves its centre.
function changeWindow(pane, from, to) {
  // A stack pane works its step out from the image on screen.
  const step = pane.windowStep?.() ?? windowStepOf(pane);
  const { lower, upper } = pane.getProperties().voiRange;
  const { windowWidth, windowCenter } = rangeAsWindow(lower, upper);
  const range = windowAsRange(
    Math.max(windowWidth + (to[0] - from[0]) * step, NARROWEST_WINDOW),
    windowCenter + (to[1] - from[1]) * step,
  );
  if (range.lower >= range.upper) return;
  pane.setProperties({ voiRange: range });
}

/**
 * @param {object} pane A native 2D pane (slicePane.js).
 * @param {object} options
 * @param {() => string} options.getPrimaryDrag What a left drag does now:
 *   one of PRIMARY_DRAGS, or anything else for nothing.
 * @param {() => string} options.getSecondaryDrag What a right drag does now:
 *   one of dragControls' SECONDARY_DRAGS.
 * @param {(pane: object, world: number[]) => void} options.onCrosshair
 *   Called with the patient position the crosshairs are put on.
 * @param {() => string | undefined} [options.getSelectionId] The mask
 *   selection a drawn rectangle joins (selection/selectionStore). Without
 *   one, the selection drag draws nothing.
 * @param {string} [options.selectionColour] The CSS colour a rectangle is
 *   outlined in while it is drawn.
 * @returns {() => void} Stops listening.
 */
export function attachSliceControls(
  pane,
  {
    getPrimaryDrag,
    getSecondaryDrag,
    onCrosshair,
    getSelectionId = () => undefined,
    selectionColour = "currentColor",
  },
) {
  const moveCrosshairs = (dragged, from, to) =>
    onCrosshair(dragged, dragged.canvasToWorld(to));

  const selection = createSelectionDrag(pane, {
    getSelectionId,
    colour: selectionColour,
  });
  const drawSelection = (dragged, from, to) => selection.move(to);

  function primaryDrag() {
    const choice = getPrimaryDrag();
    if (choice === PRIMARY_DRAGS.window) return changeWindow;
    if (choice === PRIMARY_DRAGS.crosshairs) return moveCrosshairs;
    if (choice === PRIMARY_DRAGS.selection) return drawSelection;
    return null;
  }

  function dragFor(event) {
    if (event.pointerType === "touch") return primaryDrag();
    if (event.button === MOUSE_BUTTONS.primary) return primaryDrag();
    if (event.button === MOUSE_BUTTONS.middle) return pan;
    if (event.button !== MOUSE_BUTTONS.secondary) return null;
    return secondaryDrag(getSecondaryDrag());
  }

  // The cursor says which tool a left drag uses, as Cornerstone's panes do
  // (controls/toolCursors). Nothing announces a change of that choice, so it
  // is read as the pointer comes onto the pane or moves over it.
  let cursorShownFor = null;
  let isCursorHidden = false;
  function showToolCursor() {
    if (isCursorHidden) return;
    const choice = getPrimaryDrag();
    if (choice === cursorShownFor) return;
    cursorShownFor = choice;
    pane.element.style.cursor = toolCursor(choice);
  }

  // As Cornerstone does, no pointer while a rectangle is drawn or the
  // crosshairs are dragged: what is being moved shows where it is.
  function hideCursor() {
    isCursorHidden = true;
    pane.element.style.cursor = NO_CURSOR;
  }
  function showCursorAgain() {
    if (!isCursorHidden) return;
    isCursorHidden = false;
    cursorShownFor = null;
    showToolCursor();
  }

  // A second finger down turns a touch into a pan and pinch: the rectangle
  // the first one was drawing is given up.
  function pressForSelection(place) {
    if (selection.isDrawing()) selection.cancel();
    else selection.begin(place);
  }

  // A click alone puts the crosshairs there, before any drag.
  function onPress(event, place) {
    const drag = dragFor(event);
    if (drag === moveCrosshairs || drag === drawSelection) hideCursor();
    if (drag === moveCrosshairs) moveCrosshairs(pane, place, place);
    if (drag === drawSelection) pressForSelection(place);
  }

  function onDragEnd(drag, wasCancelled) {
    showCursorAgain();
    if (drag !== drawSelection) return;
    if (wasCancelled) selection.cancel();
    else selection.finish();
  }

  // One slice a turn of the wheel, as Cornerstone's scroll tool: down goes
  // towards the viewer.
  function onWheel(event) {
    if (event.deltaY !== 0) pane.scroll(event.deltaY < 0 ? -1 : 1);
  }

  const detach = attachDragControls(pane, {
    dragFor,
    onPress,
    onDragEnd,
    onWheel,
  });
  pane.element.addEventListener("pointerenter", showToolCursor);
  pane.element.addEventListener("pointermove", showToolCursor);
  return () => {
    selection.cancel();
    detach();
    pane.element.removeEventListener("pointerenter", showToolCursor);
    pane.element.removeEventListener("pointermove", showToolCursor);
    pane.element.style.cursor = "";
  };
}

/**
 * Pointer handling shared by Mirabelle's own panes: which drag a press
 * starts, two fingers panning and pinching, and the wheel. Each kind of pane
 * says what its own drags do (volume3d/paneControls, slice/sliceControls).
 * Pan and zoom are here, with the feel of Cornerstone's tools for them.
 */
import { shiftedCamera, zoomedCamera } from "../camera/orthoCamera";
import { scale, subtract } from "../math/vec3";

// Cornerstone's zoom tool: a drag of one pane height zooms by this much.
const ZOOM_GAIN = 5;
const WHEEL_CLICK = 100;
const WHEEL_LINE_AS_PIXELS = 33;
const WHEEL_LINES = 1;
const MOST_ZOOMED_IN = 50;
const MOST_ZOOMED_OUT = 0.05;

export const MOUSE_BUTTONS = Object.freeze({
  primary: 0,
  middle: 1,
  secondary: 2,
});
export const SECONDARY_DRAGS = Object.freeze({ pan: "pan", zoom: "zoom" });

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Moves the picture with the pointer. */
export function pan(pane, from, to) {
  const moved = subtract(pane.canvasToWorld(to), pane.canvasToWorld(from));
  pane.setCamera(shiftedCamera(pane.getCamera(), scale(moved, -1)));
}

/** `factor` below 1 comes closer. `anchor` stays where it is on screen. */
export function zoom(pane, factor, anchor) {
  const zoomed = pane.getZoom() / factor;
  if (zoomed > MOST_ZOOMED_IN || zoomed < MOST_ZOOMED_OUT) return;
  pane.setCamera(zoomedCamera(pane.getCamera(), factor, anchor));
}

/** Zooms as the pointer goes up or down, about where the drag began. */
export function dragZoom(pane, from, to, anchor) {
  const dragged = to[1] - from[1];
  const factor = 1 - (dragged * ZOOM_GAIN) / pane.canvas.clientHeight;
  zoom(pane, clamp(factor, 0.2, 5), anchor);
}

/** The Tools panel's choice for the right button, as a drag. */
export const secondaryDrag = (choice) =>
  choice === SECONDARY_DRAGS.zoom ? dragZoom : pan;

/** How far the wheel turned: at most one click an event, either way. */
export function wheelClicks(event) {
  const pixels =
    event.deltaMode === WHEEL_LINES
      ? event.deltaY * WHEEL_LINE_AS_PIXELS
      : event.deltaY;
  return clamp(pixels / WHEEL_CLICK, -1, 1);
}

const middleOf = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * @param {object} pane One of Mirabelle's own panes.
 * @param {object} options
 * @param {(event: PointerEvent) => Function | null} options.dragFor The drag
 *   a press starts: called as (pane, from, to, anchor) at each move, with
 *   places in the pane and the patient position the drag began on. Null for
 *   a press that starts nothing.
 * @param {(event: PointerEvent, place: number[]) => void} [options.onPress]
 *   Called once as a drag starts.
 * @param {(drag: Function, wasCancelled: boolean) => void} [options.onDragEnd]
 *   Called as a pointer lets go of its drag, or the browser takes it away.
 * @param {(event: WheelEvent, place: number[]) => void} options.onWheel
 * @returns {() => void} Stops listening.
 */
export function attachDragControls(
  pane,
  { dragFor, onPress, onDragEnd, onWheel },
) {
  const { canvas } = pane;
  // pointerId → where it is, and what its drag does.
  const pointers = new Map();

  const placeOf = (event) => {
    const bounds = canvas.getBoundingClientRect();
    return [event.clientX - bounds.left, event.clientY - bounds.top];
  };

  function onPointerDown(event) {
    const drag = dragFor(event);
    if (!drag || !pane.hasVolume()) return;
    // Keeps a mouse drag from selecting the page's text.
    if (event.pointerType !== "touch") event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    const place = placeOf(event);
    pointers.set(event.pointerId, {
      place,
      drag,
      anchor: pane.canvasToWorld(place),
    });
    onPress?.(event, place);
  }

  // Two fingers move and pinch the picture, whatever one finger does.
  function pinch(moved, place) {
    const other = [...pointers.values()].find((pointer) => pointer !== moved);
    const before = middleOf(moved.place, other.place);
    const after = middleOf(place, other.place);
    pan(pane, before, after);
    const spread = apart(place, other.place);
    if (spread > 0) {
      const factor = apart(moved.place, other.place) / spread;
      zoom(pane, clamp(factor, 0.2, 5), pane.canvasToWorld(after));
    }
  }

  function onPointerMove(event) {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    const place = placeOf(event);
    if (pointers.size === 2) pinch(pointer, place);
    else if (pointers.size === 1) {
      pointer.drag(pane, pointer.place, place, pointer.anchor);
    }
    pointer.place = place;
  }

  function endDrag(event, wasCancelled) {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    pointers.delete(event.pointerId);
    onDragEnd?.(pointer.drag, wasCancelled);
  }

  // The end of a drag is listened for on the window, not the canvas. Chrome
  // lets go of a captured pointer at a move with no button held, and on macOS
  // it reads the buttons as they are when it handles a move, not as they were
  // when the move was made: the last moves of a drag can say none is held,
  // before the release itself arrives. The release then goes to whatever is
  // under the pointer. Over the mask box, which follows a rectangle as it is
  // drawn, the canvas never heard it, and the rectangle went on following the
  // pointer with no button held.
  function onPointerEnd(event) {
    endDrag(event, event.type === "pointercancel");
  }

  // No button held means the button is up, whether or not the release has
  // been heard yet: the drag ends as it was at the move before.
  function onMoveAnywhere(event) {
    if (event.buttons === 0) endDrag(event, false);
  }

  function onWheelTurned(event) {
    if (!pane.hasVolume()) return;
    // The page behind must not scroll, or zoom on a pinch of the trackpad.
    event.preventDefault();
    onWheel(event, placeOf(event));
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("wheel", onWheelTurned, { passive: false });
  // On the way down to their target, so these come before the canvas's own
  // move, and nothing under the pointer can keep them from being heard.
  window.addEventListener("pointermove", onMoveAnywhere, true);
  window.addEventListener("pointerup", onPointerEnd, true);
  window.addEventListener("pointercancel", onPointerEnd, true);

  return () => {
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("wheel", onWheelTurned);
    window.removeEventListener("pointermove", onMoveAnywhere, true);
    window.removeEventListener("pointerup", onPointerEnd, true);
    window.removeEventListener("pointercancel", onPointerEnd, true);
  };
}

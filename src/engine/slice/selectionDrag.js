/**
 * Drawing a mask rectangle on a native 2D pane: press, drag, let go. What
 * Cornerstone's rectangle scissors did on its own panes.
 *
 * While it is drawn the rectangle shows as an outline and is announced at
 * every step, so the other panes can follow it. When the drag ends, the
 * voxels it takes in (selection/rectangleStroke.js) are added to the
 * selection, which announces the change itself.
 */
import { announce } from "../events";
import {
  heldToVolume,
  liveBounds,
  paintedBounds,
  rectangleCorners,
} from "../selection/rectangleStroke";
import {
  MASK_DRAW_CANCEL_EVENT,
  MASK_DRAW_START_EVENT,
  MASK_LIVE_DRAW_EVENT,
} from "../selection/selectionEvents";
import { addToSelection, hasSelection } from "../selection/selectionStore";

// Cornerstone's name for a pane that shows a stack, one image at a time.
const STACK_PANE = "stack";

const OUTLINE_STYLE =
  "position:absolute;box-sizing:border-box;pointer-events:none;z-index:2;" +
  "border:1px solid";

function addOutline(element, colour) {
  const outline = document.createElement("div");
  outline.className = "native-selection-stroke";
  outline.style.cssText = `${OUTLINE_STYLE} ${colour}`;
  element.append(outline);
  return outline;
}

// Lays the outline over the rectangle, as it shows in the pane.
function placeOutline(outline, pane, corners) {
  const [fromX, fromY] = pane.worldToCanvas(corners[0]);
  const [toX, toY] = pane.worldToCanvas(corners[3]);
  outline.style.left = `${Math.min(fromX, toX)}px`;
  outline.style.top = `${Math.min(fromY, toY)}px`;
  outline.style.width = `${Math.abs(toX - fromX)}px`;
  outline.style.height = `${Math.abs(toY - fromY)}px`;
}

/**
 * @param {object} pane A native 2D pane (slicePane.js).
 * @param {object} options
 * @param {() => string | undefined} options.getSelectionId The selection a
 *   rectangle drawn now is added to. While there is none, nothing is drawn.
 * @param {string} options.colour The outline's CSS colour.
 * @returns {{ begin: Function, move: Function, finish: Function,
 *   cancel: Function, isDrawing: () => boolean }}
 */
export function createSelectionDrag(pane, { getSelectionId, colour }) {
  // The rectangle being drawn: its selection, where it began (in the pane
  // and in the patient), its corners and outline, and whether the pointer is
  // somewhere other than where it went down.
  let stroke = null;

  const imageDataOf = () => pane.getImageData()?.imageData;
  const heldPlace = (place) =>
    heldToVolume(imageDataOf(), pane.canvasToWorld(place));

  // A stack pane's image is one slice deep, and the selection runs through
  // the whole stack: a box drawn on it is on one image of the stack, which
  // the pane names (stackPane.getSelectionImageIndex).
  function inSelection(bounds) {
    if (pane.type !== STACK_PANE) return bounds;
    const image = pane.getSelectionImageIndex();
    return { ...bounds, k: { min: image, max: image } };
  }

  function end() {
    stroke.outline.remove();
    const { segmentationId } = stroke;
    stroke = null;
    return segmentationId;
  }

  /** Give the rectangle up, leaving the selection as it was. */
  function cancel() {
    if (!stroke) return;
    announce(MASK_DRAW_CANCEL_EVENT, { segmentationId: end() });
  }

  /**
   * Start a rectangle where the pointer went down.
   * @param {number[]} place [x, y] in the pane.
   * @returns {boolean} Whether one was started.
   */
  function begin(place) {
    const segmentationId = getSelectionId();
    if (stroke || !imageDataOf() || !hasSelection(segmentationId)) return false;
    const from = heldPlace(place);
    stroke = {
      segmentationId,
      pressedAt: place,
      from,
      corners: rectangleCorners(pane, from, from),
      outline: addOutline(pane.element, colour),
      moved: false,
    };
    placeOutline(stroke.outline, pane, stroke.corners);
    announce(MASK_DRAW_START_EVENT, { segmentationId });
    return true;
  }

  /** Stretch the rectangle to where the pointer is now. */
  function move(place) {
    if (!stroke) return;
    stroke.corners = rectangleCorners(pane, stroke.from, heldPlace(place));
    stroke.moved =
      place[0] !== stroke.pressedAt[0] || place[1] !== stroke.pressedAt[1];
    placeOutline(stroke.outline, pane, stroke.corners);
    announce(MASK_LIVE_DRAW_EVENT, {
      segmentationId: stroke.segmentationId,
      bounds: inSelection(liveBounds(imageDataOf(), stroke.corners)),
    });
  }

  /** The pointer was let go: the rectangle joins the selection. */
  function finish() {
    if (!stroke) return;
    // A press with no drag, or one that ends where it began, selects nothing.
    const drawn = stroke.moved
      ? paintedBounds(
          imageDataOf(),
          stroke.corners,
          pane.getCamera().viewPlaneNormal,
        )
      : null;
    if (drawn) addToSelection(end(), inSelection(drawn));
    else cancel();
  }

  return { begin, move, finish, cancel, isDrawing: () => Boolean(stroke) };
}

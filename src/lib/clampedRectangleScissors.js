/**
 * RectangleScissorsTool that can't draw outside the image.
 *
 * The stock tool follows the mouse anywhere on the canvas, so a drag past the
 * image lets the selection extend beyond the data — its edges then sit outside
 * the viewport and can't be seen. We clamp the drawn corners to the volume's
 * voxel range so the rectangle always stays inside the drawing limits.
 *
 * The clamp is applied by mutating the event's world point before the stock
 * mouse-down / drag callbacks consume it; those callbacks derive the rectangle
 * from that point, so clamping it constrains the whole rectangle.
 */

import { cornerstoneTools, cornerstone } from "@/engine/cornerstoneLink";
import {
  MASK_DRAW_CANCEL_EVENT,
  MASK_DRAW_START_EVENT,
  MASK_LIVE_DRAW_EVENT,
} from "@/engine/selection/selectionEvents";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { eventTarget, getEnabledElement } = cornerstone;

// What the tool announces while a rectangle is drawn. The names are kept
// with the engine (engine/selection/selectionEvents.js), which announces the
// same things from Mirabelle's own panes, and handed on from here for the
// code that has always taken them from this file.
export {
  MASK_LIVE_DRAW_EVENT,
  MASK_DRAW_START_EVENT,
  MASK_DRAW_CANCEL_EVENT,
} from "@/engine/selection/selectionEvents";

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

// Clamp the event's world point into the volume's voxel-center range. We clamp
// in index space so it works for oriented volumes, then map back to world.
function clampWorldPointToVolume(evt) {
  const detail = evt?.detail;
  const element = detail?.element;
  const world = detail?.currentPoints?.world;
  if (!element || !world) {
    return;
  }

  const imageData =
    getEnabledElement(element)?.viewport?.getImageData()?.imageData;
  if (!imageData) {
    return;
  }

  const [iSize, jSize, kSize] = imageData.getDimensions();
  const ijk = imageData.worldToIndex(world, [0, 0, 0]);
  ijk[0] = clamp(ijk[0], 0, iSize - 1);
  ijk[1] = clamp(ijk[1], 0, jSize - 1);
  ijk[2] = clamp(ijk[2], 0, kSize - 1);

  const clamped = imageData.indexToWorld(ijk, [0, 0, 0]);
  world[0] = clamped[0];
  world[1] = clamped[1];
  world[2] = clamped[2];
}

// Derive the IJK bounding box of the rectangle currently being dragged from
// its four world-space corner points and broadcast it. The two in-plane
// corners disagree on the two in-plane axes and agree (same slice) on the
// third, so a plain per-axis min/max needs no knowledge of which axes those
// are.
function broadcastLiveBounds(evt, editData) {
  const element = evt?.detail?.element;
  const points = editData?.annotation?.data?.handles?.points;
  const segmentationId = editData?.segmentationId;
  if (!element || !points || !segmentationId) {
    return;
  }

  const imageData =
    getEnabledElement(element)?.viewport?.getImageData()?.imageData;
  if (!imageData) {
    return;
  }

  const ijkPoints = points.map((world) =>
    imageData.worldToIndex(world, [0, 0, 0]).map(Math.round),
  );
  const bounds = ["i", "j", "k"].reduce((acc, key, axis) => {
    const values = ijkPoints.map((p) => p[axis]);
    acc[key] = { min: Math.min(...values), max: Math.max(...values) };
    return acc;
  }, {});

  eventTarget.dispatchEvent(
    new CustomEvent(MASK_LIVE_DRAW_EVENT, {
      detail: { segmentationId, bounds },
    }),
  );
}

function hasActiveSegmentation(evt) {
  const viewport = getEnabledElement(evt.detail.element)?.viewport;
  if (!viewport) return false;
  const { activeSegmentation } = cornerstoneTools.segmentation;
  return Boolean(activeSegmentation.getActiveSegmentation(viewport.id));
}

// The class extends one of Cornerstone's, which isn't there until Cornerstone
// is loaded, so it is made the first time it is asked for.
function defineClampedRectangleScissorsTool() {
  const { RectangleScissorsTool } = cornerstoneTools;

  class ClampedRectangleScissorsTool extends RectangleScissorsTool {
    constructor(toolProps, defaultToolProps) {
      super(toolProps, defaultToolProps);

      let touchDrawing = false;
      // Give the rectangle up, leaving the selection as it was.
      const cancelDraw = (element) => {
        if (!this.editData) return;
        const { segmentationId, viewportIdsToRender } = this.editData;
        this._deactivateDraw(element);
        this.editData = null;
        this.isDrawing = false;
        touchDrawing = false;
        cornerstoneTools.cursors.elementCursor.resetElementCursor(element);
        cornerstoneTools.utilities.triggerAnnotationRenderForViewportIds(
          viewportIdsToRender,
        );
        eventTarget.dispatchEvent(
          new CustomEvent(MASK_DRAW_CANCEL_EVENT, {
            detail: { segmentationId },
          }),
        );
      };
      const cancelTouchDraw = () => {
        if (touchDrawing) cancelDraw(touchElement);
      };
      const onAdditionalTouch = (event) => {
        if (event.touches.length > 1) cancelTouchDraw();
      };
      let touchElement = null;
      const originalActivate = this._activateDraw;
      this._activateDraw = (element) => {
        originalActivate(element);
        if (!touchDrawing) return;
        touchElement = element;
        element.addEventListener("touchstart", onAdditionalTouch);
        element.addEventListener("touchcancel", cancelTouchDraw);
      };
      const originalDeactivate = this._deactivateDraw;
      this._deactivateDraw = (element) => {
        originalDeactivate(element);
        element.removeEventListener("touchstart", onAdditionalTouch);
        element.removeEventListener("touchcancel", cancelTouchDraw);
        touchElement = null;
      };

      // These are instance-property callbacks set by the base constructor, so we
      // wrap them here (after super) to clamp the world point first.
      const originalPreMouseDown = this.preMouseDownCallback;
      this.preMouseDownCallback = (evt) => {
        // The stock callback marks itself as drawing, then throws if there's no active
        // segmentation, which leaves the tool dead for good. There's nothing to draw
        // on yet: a stack's segmentation can arrive after its first frames.
        if (!hasActiveSegmentation(evt)) return false;
        clampWorldPointToVolume(evt);
        const result = originalPreMouseDown(evt);
        // After the stock callback: that is what builds editData, and the
        // announcement is useless without its segmentationId.
        const segmentationId = this.editData?.segmentationId;
        if (segmentationId) {
          eventTarget.dispatchEvent(
            new CustomEvent(MASK_DRAW_START_EVENT, {
              detail: { segmentationId },
            }),
          );
        }
        return result;
      };

      // Cornerstone v3's scissors already listens for TOUCH_DRAG / TOUCH_END,
      // but only starts a rectangle through preMouseDownCallback.
      this.preTouchStartCallback = (evt) => {
        if (evt.detail.event.touches.length !== 1) return false;
        touchDrawing = true;
        const result = this.preMouseDownCallback(evt);
        if (!this.editData) touchDrawing = false;
        return result;
      };

      const originalDrag = this._dragCallback;
      this._dragCallback = (evt) => {
        if (!this.editData) return;
        if (touchDrawing && evt.detail.currentPointsList?.length > 1) {
          cancelTouchDraw();
          return;
        }
        // A mouse move with no button held: the release was missed (it went
        // to a menu or another window). The rectangle ends as it was at the
        // move before, as in Mirabelle's own panes (engine/controls/
        // dragControls), instead of following the pointer to the next click.
        // A touch has no `buttons`, and is left alone.
        if (evt.detail.event?.buttons === 0) {
          this._endCallback(evt);
          return;
        }
        clampWorldPointToVolume(evt);
        const result = originalDrag(evt);
        broadcastLiveBounds(evt, this.editData);
        return result;
      };

      const originalEnd = this._endCallback;
      this._endCallback = (evt) => {
        if (!this.editData) return;
        // The patched Cornerstone touch listener also sends a cancelled end when
        // the native event did not reach this element (for example after detach).
        if (evt.detail.cancelled) {
          cancelTouchDraw();
          return;
        }
        // The stock callback leaves a press with no drag armed: the rectangle
        // then follows the pointer with no button held, and the next release
        // paints it. End the stroke without changing the labelmap instead, as
        // Mirabelle's own panes do (engine/slice/selectionDrag).
        if (!this.editData.hasMoved) {
          cancelDraw(evt.detail.element);
          return;
        }
        originalEnd(evt);
        if (!this.editData) touchDrawing = false;
      };
    }
  }

  // Register under the stock name so existing tool-group references keep
  // working.
  ClampedRectangleScissorsTool.toolName = RectangleScissorsTool.toolName;
  return ClampedRectangleScissorsTool;
}

let clampedTool = null;

/**
 * The tool's class. Call it once Cornerstone is loaded
 * (engine/cornerstoneLink).
 */
export function clampedRectangleScissorsTool() {
  clampedTool ??= defineClampedRectangleScissorsTool();
  return clampedTool;
}

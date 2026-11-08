import { afterEach, expect, it, vi } from "vitest";
import {
  ClampedRectangleScissorsTool,
  MASK_DRAW_CANCEL_EVENT,
  MASK_LIVE_DRAW_EVENT,
} from "./clampedRectangleScissors";

const mocks = vi.hoisted(() => ({
  active: true,
  commit: vi.fn(),
  resetCursor: vi.fn(),
  render: vi.fn(),
}));
vi.mock("@cornerstonejs/core", () => ({
  eventTarget: new EventTarget(),
  getEnabledElement: () => ({
    viewport: {
      id: "axial2d",
      getImageData: () => ({
        imageData: {
          getDimensions: () => [10, 10, 10],
          worldToIndex: (point) => [...point],
          indexToWorld: (point) => [...point],
        },
      }),
    },
  }),
}));
vi.mock("@cornerstonejs/tools", () => {
  class RectangleScissorsTool {
    constructor() {
      this._activateDraw = () => {};
      this._deactivateDraw = () => {};
      this.preMouseDownCallback = (evt) => {
        this.isDrawing = true;
        this.editData = {
          segmentationId: "selection",
          viewportIdsToRender: ["axial2d"],
          hasMoved: false,
          annotation: {
            data: {
              handles: {
                points: Array.from({ length: 4 }, () => [
                  ...evt.detail.currentPoints.world,
                ]),
              },
            },
          },
        };
        this._activateDraw(evt.detail.element);
        return true;
      };
      this._dragCallback = (evt) => {
        this.editData.hasMoved = true;
        this.editData.annotation.data.handles.points[3] = [
          ...evt.detail.currentPoints.world,
        ];
      };
      this._endCallback = (evt) => {
        mocks.commit();
        this._deactivateDraw(evt.detail.element);
        this.editData = null;
        this.isDrawing = false;
      };
    }
  }
  RectangleScissorsTool.toolName = "RectangleScissors";
  return {
    RectangleScissorsTool,
    segmentation: {
      activeSegmentation: {
        getActiveSegmentation: () => (mocks.active ? {} : null),
      },
    },
    cursors: { elementCursor: { resetElementCursor: mocks.resetCursor } },
    utilities: { triggerAnnotationRenderForViewportIds: mocks.render },
  };
});

afterEach(() => {
  mocks.active = true;
  vi.clearAllMocks();
});

function gesture() {
  const element = document.createElement("div");
  const tool = new ClampedRectangleScissorsTool();
  const event = (point = [1, 2, 3], fingers = 1) => ({
    detail: {
      element,
      event: { touches: Array(fingers).fill({}) },
      currentPoints: { world: point },
      currentPointsList: Array(fingers).fill({}),
    },
  });
  return { tool, element, event };
}

it("starts, clamps, previews and commits a one-finger selection", async () => {
  const { eventTarget } = await import("@cornerstonejs/core");
  const { tool, event } = gesture();
  const preview = vi.fn();
  eventTarget.addEventListener(MASK_LIVE_DRAW_EVENT, preview, { once: true });
  expect(tool.preTouchStartCallback(event())).toBe(true);
  const drag = event([20, -2, 3]);
  tool._dragCallback(drag);
  expect(drag.detail.currentPoints.world).toEqual([9, 0, 3]);
  expect(preview).toHaveBeenCalledOnce();
  tool._endCallback(event());
  expect(mocks.commit).toHaveBeenCalledOnce();
  expect(tool.isDrawing).toBe(false);
});

it("discards a tap so the next touch can start a fresh rectangle", () => {
  const { tool, event } = gesture();
  tool.preTouchStartCallback(event());
  tool._endCallback(event());
  expect(mocks.commit).not.toHaveBeenCalled();
  expect(tool.editData).toBeNull();
  expect(tool.preTouchStartCallback(event())).toBe(true);
});

it("cancels a pending selection when a second finger arrives or touch is interrupted", async () => {
  const { eventTarget } = await import("@cornerstonejs/core");
  const { tool, element, event } = gesture();
  const cancelled = vi.fn();
  eventTarget.addEventListener(MASK_DRAW_CANCEL_EVENT, cancelled);
  tool.preTouchStartCallback(event());
  tool._dragCallback(event([5, 6, 3]));
  const secondFinger = new Event("touchstart");
  Object.defineProperty(secondFinger, "touches", { value: [{}, {}] });
  element.dispatchEvent(secondFinger);
  expect(tool.editData).toBeNull();
  tool._endCallback(event());
  expect(mocks.commit).not.toHaveBeenCalled();
  expect(cancelled).toHaveBeenCalledOnce();
  tool.preTouchStartCallback(event());
  element.dispatchEvent(new Event("touchcancel"));
  expect(tool.editData).toBeNull();
  expect(cancelled).toHaveBeenCalledTimes(2);
  eventTarget.removeEventListener(MASK_DRAW_CANCEL_EVENT, cancelled);
});

it("does not begin a selection without segmentation or with multiple fingers", () => {
  const { tool, event } = gesture();
  mocks.active = false;
  expect(tool.preTouchStartCallback(event())).toBe(false);
  mocks.active = true;
  expect(tool.preTouchStartCallback(event([1, 2, 3], 2))).toBe(false);
  expect(tool.editData).toBeUndefined();
});

it("discards a cancelled Cornerstone end before the base scissors can paint", () => {
  const { tool, event } = gesture();
  tool.preTouchStartCallback(event());
  tool._dragCallback(event([5, 6, 3]));
  const interrupted = event();
  interrupted.detail.cancelled = true;
  tool._endCallback(interrupted);
  expect(mocks.commit).not.toHaveBeenCalled();
  expect(tool.editData).toBeNull();
  expect(tool.isDrawing).toBe(false);
});

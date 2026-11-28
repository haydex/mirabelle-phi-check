import { afterEach, expect, it, vi } from "vitest";
import { addMaskBox2D, removeMaskBox2D } from "./viewportFrame";

vi.mock("@cornerstonejs/core", () => ({
  Enums: { Events: { IMAGE_RENDERED: "rendered" } },
}));
// The previous mask's label is named in Settings. The real store loads the
// whole settings catalog, and with it the volume presets and the viewer.
vi.mock("@/features/settings/settingsStore", () => ({
  submittedMaskLabel: () => "Previous mask",
  subscribeSettings: () => () => {},
}));

let viewport;
afterEach(() => {
  removeMaskBox2D(viewport);
  document.body.replaceChildren();
});

const original = {
  i: { min: 10, max: 20 },
  j: { min: 10, max: 20 },
  k: { min: 2, max: 5 },
};

function setup(options = {}) {
  const element = document.createElement("div");
  document.body.appendChild(element);
  viewport = {
    element,
    getImageData: () => ({
      imageData: {
        indexToWorld: (point) => [...point],
        worldToIndex: (point) => [...point],
        getDimensions: () => [100, 100, 10],
      },
    }),
    worldToCanvas: ([x, y]) => [x, y],
    canvasToWorld: ([x, y]) => [x, y, 3],
  };
  const commit = vi.fn();
  const preview = vi.fn();
  addMaskBox2D(viewport, original, {
    gateBySlice: false,
    onResize: commit,
    onLiveResize: preview,
    ...options,
  });
  return {
    box: element.querySelector(".viewport-mask-box"),
    commit,
    preview,
  };
}

function pointer(target, type, { id = 1, x = 15, y = 15, ...rest } = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, {
    pointerId: id,
    pointerType: "touch",
    button: 0,
    isPrimary: id === 1,
    clientX: x,
    clientY: y,
    ...rest,
  });
  target.dispatchEvent(event);
}

it("moves a box with a touch pointer and commits only its owning pointer", () => {
  const { box, commit, preview } = setup();
  pointer(box, "pointerdown");
  pointer(window, "pointermove", { id: 9, x: 80, y: 80 });
  expect(preview).not.toHaveBeenCalled();
  pointer(window, "pointermove", { x: 20, y: 25 });
  pointer(window, "pointerup", { id: 9 });
  expect(commit).not.toHaveBeenCalled();
  pointer(window, "pointerup");
  expect(commit).toHaveBeenCalledWith({
    i: { min: 15, max: 25 },
    j: { min: 20, max: 30 },
    k: original.k,
  });
});

it.each(["pointercancel", "second finger", "blur"])(
  "restores the previous box without committing on %s",
  (reason) => {
    const { box, commit, preview } = setup();
    pointer(box, "pointerdown");
    pointer(window, "pointermove", { x: 25, y: 25 });
    if (reason === "second finger") pointer(window, "pointerdown", { id: 2 });
    else window.dispatchEvent(new Event(reason));
    pointer(window, "pointerup");
    expect(commit).not.toHaveBeenCalled();
    expect(preview).toHaveBeenLastCalledWith(original);
  },
);

it("removes a live drag when its exam unmounts", () => {
  const { box, commit, preview } = setup();
  pointer(box, "pointerdown");
  removeMaskBox2D(viewport);
  preview.mockClear();
  pointer(window, "pointermove", { x: 90, y: 90 });
  pointer(window, "pointerup");
  expect(commit).not.toHaveBeenCalled();
  expect(preview).not.toHaveBeenCalled();
});

it("restores authoritative overlays after cancellation instead of queuing a preview", () => {
  const restore = vi.fn();
  const { box, preview } = setup({ onCancelResize: restore });
  pointer(box, "pointerdown");
  pointer(window, "pointermove", { x: 25, y: 25 });
  preview.mockClear();
  pointer(window, "pointercancel");
  expect(restore).toHaveBeenCalledOnce();
  expect(preview).not.toHaveBeenCalled();
});

it("hands a second finger to the imaging gesture handlers after cancelling the box drag", () => {
  const { box, commit } = setup();
  const nativeTouch = (count) => {
    const event = new Event("touchstart", { bubbles: true });
    Object.defineProperty(event, "touches", { value: Array(count).fill({}) });
    box.dispatchEvent(event);
  };
  const imageGesture = vi.fn();
  viewport.element.addEventListener("touchstart", imageGesture);
  pointer(box, "pointerdown");
  nativeTouch(1);
  expect(imageGesture).not.toHaveBeenCalled();
  pointer(box, "pointerdown", { id: 2 });
  nativeTouch(2);
  expect(imageGesture).toHaveBeenCalledOnce();
  pointer(window, "pointerup");
  expect(commit).not.toHaveBeenCalled();
});

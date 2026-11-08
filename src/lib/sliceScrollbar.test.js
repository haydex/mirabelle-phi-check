import { afterEach, expect, it, vi } from "vitest";
import { attachSliceScrollbar } from "./sliceScrollbar";

vi.mock("@cornerstonejs/core", () => ({
  Enums: { Events: { IMAGE_RENDERED: "image-rendered" } },
}));

const detachFunctions = [];

afterEach(() => {
  detachFunctions.splice(0).forEach((detach) => detach());
  document.body.innerHTML = "";
});

function setup() {
  const element = document.createElement("div");
  document.body.appendChild(element);
  let index = 0;
  const viewport = {
    getNumberOfSlices: () => 101,
    getSliceIndex: () => index,
    getTargetImageIdIndex: () => index,
    scroll: vi.fn((delta) => {
      index += delta;
      element.dispatchEvent(new Event("image-rendered"));
    }),
  };
  const detach = attachSliceScrollbar(viewport, element);
  detachFunctions.push(detach);
  const track = element.querySelector(".viewport-slice-scrollbar");
  const thumb = track.firstElementChild;
  track.getBoundingClientRect = () => ({ top: 0, height: 100 });
  thumb.getBoundingClientRect = () => ({ top: 0, bottom: 24, height: 24 });
  Object.defineProperty(track, "clientHeight", { value: 100 });
  return { element, track, viewport, detach };
}

function pointer(
  target,
  type,
  { pointerId = 1, clientY = 50, button = 0 } = {},
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientY,
    button,
  });
  Object.defineProperty(event, "pointerId", { value: pointerId });
  target.dispatchEvent(event);
}

it("scrubs with one captured pointer and stops when that pointer is cancelled", () => {
  const { track, viewport } = setup();
  pointer(track, "pointerdown");
  expect(viewport.scroll).toHaveBeenLastCalledWith(50);
  expect(track.getAttribute("aria-valuenow")).toBe("51");
  expect(track.classList.contains("dragging")).toBe(true);

  pointer(window, "pointermove", { pointerId: 2, clientY: 88 });
  expect(viewport.scroll).toHaveBeenCalledTimes(1);
  pointer(window, "pointercancel", { pointerId: 2 });
  expect(track.classList.contains("dragging")).toBe(true);
  pointer(window, "pointermove", { clientY: 88 });
  expect(viewport.scroll).toHaveBeenLastCalledWith(50);
  expect(track.getAttribute("aria-valuenow")).toBe("101");

  pointer(window, "pointercancel");
  expect(track.classList.contains("dragging")).toBe(false);
  pointer(window, "pointermove", { clientY: 0 });
  expect(viewport.scroll).toHaveBeenCalledTimes(2);
});

it("does not start a viewport gesture and removes an active drag on detach", () => {
  const { element, track, viewport, detach } = setup();
  const onViewportStart = vi.fn();
  element.addEventListener("mousedown", onViewportStart);
  element.addEventListener("touchstart", onViewportStart);
  track.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  track.dispatchEvent(new Event("touchstart", { bubbles: true }));
  expect(onViewportStart).not.toHaveBeenCalled();

  pointer(track, "pointerdown", { button: 2 });
  expect(viewport.scroll).not.toHaveBeenCalled();
  pointer(track, "pointerdown");
  detach();
  pointer(window, "pointermove", { clientY: 88 });
  expect(viewport.scroll).toHaveBeenCalledTimes(1);
  expect(track.isConnected).toBe(false);
});

it("supports bounded keyboard slice selection and reports the current slice", () => {
  const { track, viewport } = setup();
  expect(track.dataset.curatorTarget).toBe("slices");
  const press = (key) =>
    track.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  press("End");
  expect(viewport.scroll).toHaveBeenLastCalledWith(100);
  press("ArrowDown");
  expect(viewport.scroll).toHaveBeenLastCalledWith(0);
  press("PageUp");
  expect(viewport.scroll).toHaveBeenLastCalledWith(-10);
  expect(track.getAttribute("aria-valuenow")).toBe("91");
  press("Home");
  expect(viewport.scroll).toHaveBeenLastCalledWith(-90);
  expect(track.getAttribute("aria-valuenow")).toBe("1");
});

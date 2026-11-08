import { afterEach, beforeEach, expect, it, vi } from "vitest";
// Exercise the patched installed listener, including its real touch math and
// document-listener lifecycle, rather than duplicating the patch in app code.
import touchStartListener from "../../node_modules/@cornerstonejs/tools/dist/esm/eventListeners/touch/touchStartListener.js";
import Events from "../../node_modules/@cornerstonejs/tools/dist/esm/enums/Events.js";

const mocks = vi.hoisted(() => ({
  enabled: vi.fn(),
  trigger: vi.fn(),
}));
vi.mock("@cornerstonejs/core", () => ({
  getEnabledElement: mocks.enabled,
  triggerEvent: mocks.trigger,
  Settings: { getRuntimeSettings: () => ({}) },
}));

beforeEach(() => {
  vi.useFakeTimers();
  mocks.enabled.mockImplementation(() => ({
    renderingEngineId: "renderer",
    viewportId: "axial2d",
    viewport: { canvasToWorld: ([x, y]) => [x, y, 0] },
  }));
  mocks.trigger.mockImplementation(() => true);
});

afterEach(() => {
  document.dispatchEvent(new Event("touchcancel"));
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const finger = {
  clientX: 10,
  clientY: 20,
  pageX: 10,
  pageY: 20,
  radiusX: 1,
  radiusY: 1,
  force: 1,
  rotationAngle: 0,
};
function touch(target, type) {
  const event = new Event(type, { bubbles: true });
  Object.defineProperties(event, {
    touches: { value: type === "touchend" ? [] : [finger] },
    changedTouches: { value: [finger] },
  });
  target.dispatchEvent(event);
}
function setup() {
  const element = document.createElement("div");
  document.body.appendChild(element);
  element.addEventListener("touchstart", touchStartListener);
  return element;
}

it("ends cancellation with cached points, removes handlers, and accepts the next gesture", () => {
  const element = setup();
  touch(element, "touchstart");
  // Cancellation must not query an already-disabled rendering element.
  mocks.enabled.mockImplementationOnce(() => {
    throw new Error("viewport disabled");
  });
  document.dispatchEvent(new Event("touchcancel"));
  const cancelled = mocks.trigger.mock.calls.find(
    ([, type]) => type === Events.TOUCH_END,
  );
  expect(cancelled[2]).toMatchObject({
    cancelled: true,
    viewportId: "axial2d",
    currentPoints: { world: [10, 20, 0] },
  });
  expect(mocks.enabled).toHaveBeenCalledTimes(2); // start + initial points
  mocks.enabled.mockReset();
  mocks.enabled.mockImplementation(() => ({
    renderingEngineId: "renderer",
    viewportId: "axial2d",
    viewport: { canvasToWorld: ([x, y]) => [x, y, 0] },
  }));
  mocks.trigger.mockClear();
  touch(document, "touchmove");
  vi.advanceTimersByTime(1000);
  expect(mocks.trigger).not.toHaveBeenCalled();
  touch(element, "touchstart");
  expect(mocks.trigger).toHaveBeenCalledWith(
    element,
    Events.TOUCH_START,
    expect.any(Object),
  );
});

it("drops pending tap and press timers when a new gesture is cancelled", () => {
  const element = setup();
  touch(element, "touchstart");
  touch(document, "touchend");
  touch(element, "touchstart");
  document.dispatchEvent(new Event("touchcancel"));
  vi.advanceTimersByTime(2000);
  const types = mocks.trigger.mock.calls.map(([, type]) => type);
  expect(types).not.toContain(Events.TOUCH_TAP);
  expect(types).not.toContain(Events.TOUCH_PRESS);
});

it("resets singleton state even if an end callback throws", () => {
  const element = setup();
  const addListener = vi.spyOn(document, "addEventListener");
  touch(element, "touchstart");
  const cancel = addListener.mock.calls.find(
    ([type]) => type === "touchcancel",
  )[1];
  mocks.trigger.mockImplementation((_, type) => {
    if (type === Events.TOUCH_END) throw new Error("tool was disposed");
    return true;
  });
  expect(() => cancel(new Event("touchcancel"))).toThrow("tool was disposed");
  mocks.trigger.mockImplementation(() => true);
  mocks.trigger.mockClear();
  touch(element, "touchstart");
  expect(mocks.trigger).toHaveBeenCalledWith(
    element,
    Events.TOUCH_START,
    expect.any(Object),
  );
});

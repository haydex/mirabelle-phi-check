import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import useRendererResize from "./useRendererResize";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("redraws when layout changes, preserves stack zoom and disconnects on unmount", () => {
  vi.useFakeTimers();
  document.body.innerHTML =
    '<div id="stack-view"><div class="viewport"></div></div>';
  let callback;
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(fn) {
        callback = fn;
      }
      observe = observe;
      disconnect = disconnect;
    },
  );
  // A canvas whose pixels no longer match the room it has on the page.
  const canvas = {
    width: 100,
    height: 100,
    clientWidth: 200,
    clientHeight: 200,
  };
  const viewport = {
    canvas,
    getCornerstoneImage: () => ({}),
    getZoom: () => 1.75,
    setZoom: vi.fn(),
    render: vi.fn(),
  };
  const engine = {
    getViewports: () => [viewport],
    getStackViewports: () => [viewport],
    resize: vi.fn(),
  };
  const { unmount } = renderHook(() => useRendererResize(engine));
  expect(observe).toHaveBeenCalledTimes(2);
  // The observer hands off to a task: a resize started inside its callback
  // would be painted blank for a frame.
  callback();
  expect(engine.resize).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(engine.resize).toHaveBeenCalledWith(true, true);
  expect(viewport.setZoom).toHaveBeenCalledWith(1.75);
  expect(viewport.render).toHaveBeenCalledOnce();
  // A size that is already applied is left alone.
  canvas.width = 200;
  canvas.height = 200;
  callback();
  vi.runAllTimers();
  expect(engine.resize).toHaveBeenCalledOnce();
  canvas.width = 100;
  engine.hasBeenDestroyed = true;
  callback();
  vi.runAllTimers();
  expect(engine.resize).toHaveBeenCalledOnce();
  unmount();
  expect(disconnect).toHaveBeenCalledOnce();
});

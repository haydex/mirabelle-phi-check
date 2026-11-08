import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import useRendererResize from "./useRendererResize";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

it("redraws when layout changes, preserves stack zoom and disconnects on unmount", () => {
  document.body.innerHTML =
    '<div id="stack-view"><div class="viewport"></div></div>';
  let callback;
  let frame;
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
  vi.stubGlobal("requestAnimationFrame", (fn) => {
    frame = fn;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const viewport = {
    getCornerstoneImage: () => ({}),
    getZoom: () => 1.75,
    setZoom: vi.fn(),
    render: vi.fn(),
  };
  const engine = { getStackViewports: () => [viewport], resize: vi.fn() };
  const { unmount } = renderHook(() => useRendererResize(engine));
  expect(observe).toHaveBeenCalledTimes(2);
  callback();
  frame();
  expect(engine.resize).toHaveBeenCalledWith(true, true);
  expect(viewport.setZoom).toHaveBeenCalledWith(1.75);
  expect(viewport.render).toHaveBeenCalledOnce();
  engine.hasBeenDestroyed = true;
  callback();
  frame();
  expect(engine.resize).toHaveBeenCalledOnce();
  unmount();
  expect(disconnect).toHaveBeenCalledOnce();
});

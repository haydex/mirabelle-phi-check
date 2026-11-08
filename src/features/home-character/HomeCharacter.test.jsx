import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import HomeCharacter from "./HomeCharacter";
import { DEFAULT_CHARACTER_VIEW } from "./characterInteraction";
import { setAppearance } from "@/lib/appearance";

const { createCharacterScene, scene } = vi.hoisted(() => {
  const scene = {
    setView: vi.fn(),
    setColors: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
    setMaskVisible: vi.fn(),
  };
  return { scene, createCharacterScene: vi.fn(() => scene) };
});
vi.mock("./characterScene", () => ({ createCharacterScene }));

let frames;
let nextFrame;

beforeEach(() => {
  vi.clearAllMocks();
  createCharacterScene.mockImplementation(() => scene);
  setAppearance({ motion: "full" });
  frames = new Map();
  nextFrame = 0;
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    }),
  );
  vi.stubGlobal(
    "cancelAnimationFrame",
    vi.fn((id) => frames.delete(id)),
  );
  vi.stubGlobal(
    "PointerEvent",
    class extends MouseEvent {
      constructor(type, options) {
        super(type, options);
        this.pointerId = options.pointerId;
        this.pointerType = options.pointerType ?? "touch";
      }
    },
  );
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: false,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function renderReady() {
  const result = render(<HomeCharacter />);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Zoom in character" }).disabled,
    ).toBe(false),
  );
  return result;
}

it("loads the scene lazily and exposes working zoom, reset, mask and keyboard controls", async () => {
  const { unmount } = await renderReady();
  expect(createCharacterScene).toHaveBeenCalledTimes(1);
  expect(scene.setView).toHaveBeenCalledWith(DEFAULT_CHARACTER_VIEW);
  const stage = screen.getByRole("group", {
    name: "Interactive 3D privacy character",
  });
  fireEvent.keyDown(stage, { key: "ArrowRight" });
  expect(scene.setView.mock.lastCall[0].yaw).toBeCloseTo(
    DEFAULT_CHARACTER_VIEW.yaw + 0.15,
  );
  fireEvent.click(screen.getByRole("button", { name: "Zoom in character" }));
  expect(scene.setView.mock.lastCall[0].zoom).toBeCloseTo(1.1);
  fireEvent.click(screen.getByRole("button", { name: "Mask" }));
  expect(scene.setMaskVisible).toHaveBeenLastCalledWith(false);
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));
  expect(scene.setView).toHaveBeenLastCalledWith(DEFAULT_CHARACTER_VIEW);
  fireEvent.keyDown(stage, { key: "-" });
  expect(scene.setView.mock.lastCall[0].zoom).toBeLessThan(1);
  fireEvent.keyDown(stage, { key: "Home" });
  expect(scene.setView).toHaveBeenLastCalledWith(DEFAULT_CHARACTER_VIEW);
  const viewChanges = scene.setView.mock.calls.length;
  fireEvent.keyDown(stage, { key: "r", metaKey: true });
  expect(scene.setView).toHaveBeenCalledTimes(viewChanges);
  unmount();
  expect(scene.dispose).toHaveBeenCalledTimes(1);
});

it("rotates with a drag, pinches to zoom, and clears cancelled gestures", async () => {
  await renderReady();
  const stage = screen.getByRole("group", {
    name: "Interactive 3D privacy character",
  });
  fireEvent.pointerDown(stage, { pointerId: 1, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(stage, { pointerId: 1, clientX: 20, clientY: 10 });
  expect(scene.setView.mock.lastCall[0].yaw).toBeCloseTo(
    DEFAULT_CHARACTER_VIEW.yaw + 0.18,
  );
  fireEvent.pointerDown(stage, { pointerId: 2, clientX: 120, clientY: 10 });
  fireEvent.pointerMove(stage, { pointerId: 2, clientX: 140, clientY: 10 });
  expect(scene.setView.mock.lastCall[0].zoom).toBeCloseTo(1.2);
  fireEvent.pointerCancel(stage, { pointerId: 1 });
  fireEvent.pointerUp(stage, { pointerId: 2 });
  const calls = scene.setView.mock.calls.length;
  fireEvent.pointerMove(stage, { pointerId: 1, clientX: 100, clientY: 100 });
  expect(scene.setView).toHaveBeenCalledTimes(calls);
});

it("starts rotating, provides pause, and honors reduced motion", async () => {
  await renderReady();
  expect(frames.size).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  expect(frames.size).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Rotate" }));
  expect(frames.size).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "Zoom in character" }));
  expect(frames.size).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Rotate" }));
  act(() => setAppearance({ motion: "reduced" }));
  expect(screen.getByRole("button", { name: "Rotate" }).disabled).toBe(true);
  expect(frames.size).toBe(0);
  expect(
    screen.getByRole("button", { name: "Rotate" }).getAttribute("aria-pressed"),
  ).toBe("false");
  expect(
    screen.getByRole("button", { name: "Zoom in character" }).disabled,
  ).toBe(false);
});

it("suspends rotation while the page is hidden and resumes without a jump", async () => {
  await renderReady();
  expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: true,
  });
  fireEvent(document, new Event("visibilitychange"));
  expect(frames.size).toBe(0);
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: false,
  });
  fireEvent(document, new Event("visibilitychange"));
  expect(frames.size).toBe(1);
});

it("shows the original illustration and disables controls when WebGL fails", async () => {
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  createCharacterScene.mockImplementation(() => {
    throw new Error("No WebGL");
  });
  render(<HomeCharacter />);
  await screen.findByText(/3D preview unavailable on this device/);
  expect(screen.getByRole("img").getAttribute("src")).toContain(
    "home-skeleton-poster.png",
  );
  expect(
    screen.getByRole("button", { name: "Zoom in character" }).disabled,
  ).toBe(true);
  expect(warning).toHaveBeenCalledWith(
    "3D character preview unavailable:",
    expect.any(String),
  );
  expect(warning.mock.calls[0][1]).not.toContain("No WebGL");
});

it("waits until the character enters the viewport to initialize 3D", async () => {
  let onIntersection;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback) {
        onIntersection = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  render(<HomeCharacter />);
  await act(async () => {});
  expect(createCharacterScene).not.toHaveBeenCalled();
  act(() => onIntersection([{ isIntersecting: true }]));
  await waitFor(() => expect(createCharacterScene).toHaveBeenCalledTimes(1));
});

it("follows operating-system reduced motion when motion uses the system setting", async () => {
  let onMediaChange;
  const media = {
    matches: true,
    addEventListener: vi.fn((_, listener) => {
      onMediaChange = listener;
    }),
    removeEventListener: vi.fn(),
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => media),
  );
  setAppearance({ motion: "system" });
  const { unmount } = await renderReady();
  expect(screen.getByRole("button", { name: "Rotate" }).disabled).toBe(true);
  act(() => {
    media.matches = false;
    onMediaChange();
  });
  expect(screen.getByRole("button", { name: "Pause" }).disabled).toBe(false);
  unmount();
  expect(media.removeEventListener).toHaveBeenCalledWith(
    "change",
    onMediaChange,
  );
});

it("aborts loading on unmount and disposes a scene that resolves late", async () => {
  let resolveScene;
  createCharacterScene.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveScene = resolve;
      }),
  );
  const { unmount } = render(<HomeCharacter />);
  await waitFor(() => expect(createCharacterScene).toHaveBeenCalledTimes(1));
  const signal = createCharacterScene.mock.calls[0][1].signal;
  expect(signal.aborted).toBe(false);
  unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => resolveScene(scene));
  expect(scene.dispose).toHaveBeenCalledTimes(1);
});

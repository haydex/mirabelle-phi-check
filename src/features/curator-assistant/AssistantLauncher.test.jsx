import React, { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AssistantLauncher from "./AssistantLauncher";

beforeEach(() => {
  vi.stubGlobal("innerWidth", 800);
  vi.stubGlobal("innerHeight", 600);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    left: 720,
    top: 192,
    right: 784,
    bottom: 256,
    width: 64,
    height: 64,
  });
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const onOpen = vi.fn();
  const launcherRef = createRef();
  const view = render(
    <AssistantLauncher onOpen={onOpen} launcherRef={launcherRef} />,
  );
  const button = screen.getByRole("button", { name: "Open curator assistant" });
  const handle = screen.getByRole("slider", { name: "Assistant size" });
  const anchor = button.closest(".curator-launcher-anchor");
  for (const node of [button, handle]) {
    const captured = new Set();
    node.setPointerCapture = vi.fn((id) => captured.add(id));
    node.hasPointerCapture = vi.fn((id) => captured.has(id));
    node.releasePointerCapture = vi.fn((id) => captured.delete(id));
  }
  return { ...view, button, handle, anchor, onOpen, launcherRef };
}

// jsdom's MouseEvent does not supply PointerEvent identity fields. Preserve
// them explicitly so the tests exercise pointer ownership, including touch.
function pointer(
  node,
  type,
  {
    pointerId = 1,
    clientX = 740,
    clientY = 224,
    button = 0,
    isPrimary = true,
    pointerType = "mouse",
  } = {},
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button,
  });
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    isPrimary: { value: isPrimary },
    pointerType: { value: pointerType },
  });
  fireEvent(node, event);
}

function dragTo(button, clientX, clientY) {
  pointer(button, "pointerdown");
  pointer(button, "pointermove", { clientX, clientY });
  pointer(button, "pointerup", { clientX, clientY });
}

function resizeBy(handle, delta) {
  pointer(handle, "pointerdown", { clientX: 780, clientY: 252 });
  pointer(handle, "pointermove", {
    clientX: 780 + delta,
    clientY: 252 + delta,
  });
  pointer(handle, "pointerup", {
    clientX: 780 + delta,
    clientY: 252 + delta,
  });
}

describe("movable fruit assistant launcher", () => {
  it("starts as one floating help button with a decorative mark and accessible resize handle", () => {
    const { anchor, button, handle, launcherRef } = setup();
    expect(anchor.dataset.floating).toBe("true");
    expect(anchor.style.left).toBe("696px");
    expect(anchor.style.top).toBe("488px");
    expect(anchor.style.bottom).toBe("");
    expect(launcherRef.current).toBe(button);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(anchor.querySelector(".curator-launcher-hint")).toBeNull();
    expect(button.querySelector(".curator-launcher-question")).toBeNull();
    const mark = button.querySelector(".mirabelle-character");
    expect(mark.getAttribute("aria-hidden")).toBe("true");
    expect(handle.closest("button")).toBeNull();
    expect(handle.tabIndex).toBe(0);
    expect(handle.getAttribute("aria-valuenow")).toBe("64");
    expect(handle.getAttribute("aria-valuemin")).toBe("48");
    expect(handle.getAttribute("aria-valuemax")).toBe("96");
  });

  it("opens once for a click or a below-threshold pointer gesture", () => {
    const { button, anchor, onOpen } = setup();
    pointer(button, "pointerdown");
    pointer(button, "pointermove", { clientX: 743, clientY: 226 });
    pointer(button, "pointerup", { clientX: 743, clientY: 226 });
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(anchor.style.left).toBe("696px");
    expect(anchor.style.top).toBe("488px");
  });

  it("keeps the same captured button while dragging and suppresses the release click", () => {
    const { button, anchor, onOpen, launcherRef } = setup();
    dragTo(button, 440, 124);
    expect(launcherRef.current).toBe(button);
    expect(button.isConnected).toBe(true);
    expect(button.setPointerCapture).toHaveBeenCalledWith(1);
    expect(button.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(anchor.dataset.floating).toBe("true");
    expect(anchor.style.left).toBe("396px");
    expect(anchor.style.top).toBe("388px");
    fireEvent.click(button);
    expect(onOpen).not.toHaveBeenCalled();

    pointer(button, "pointerdown");
    pointer(button, "pointerup");
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("keeps the character within the viewport, including after resize", () => {
    const { button, anchor, onOpen } = setup();
    dragTo(button, 5000, 5000);
    expect(anchor.style.left).toBe("728px");
    expect(anchor.style.top).toBe("528px");

    vi.stubGlobal("innerWidth", 320);
    vi.stubGlobal("innerHeight", 240);
    fireEvent(window, new Event("resize"));
    expect(anchor.style.left).toBe("248px");
    expect(anchor.style.top).toBe("168px");
    dragTo(button, -5000, -5000);
    expect(anchor.style.left).toBe("8px");
    expect(anchor.style.top).toBe("8px");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("ignores secondary gestures and other pointers during an active touch drag", () => {
    const { button, anchor } = setup();
    pointer(button, "pointerdown", { button: 2 });
    pointer(button, "pointermove", { clientX: 100, clientY: 200 });
    expect(anchor.style.left).toBe("696px");
    pointer(button, "pointerdown", { pointerId: 2, isPrimary: false });
    pointer(button, "pointermove", {
      pointerId: 2,
      clientX: 100,
      clientY: 200,
    });
    expect(anchor.style.left).toBe("696px");

    pointer(button, "pointerdown", { pointerId: 3, pointerType: "touch" });
    pointer(button, "pointermove", {
      pointerId: 4,
      clientX: 100,
      clientY: 200,
    });
    pointer(button, "pointerup", { pointerId: 4 });
    expect(anchor.style.left).toBe("696px");
    pointer(button, "pointermove", {
      pointerId: 3,
      clientX: 440,
      clientY: 424,
      pointerType: "touch",
    });
    expect(anchor.style.left).toBe("396px");
  });

  it("ends a cancelled gesture without opening help or moving on later pointer events", () => {
    const { button, anchor, onOpen } = setup();
    pointer(button, "pointerdown");
    pointer(button, "pointermove", { clientX: 440, clientY: 424 });
    pointer(button, "pointercancel");
    const stoppedPosition = anchor.style.cssText;
    pointer(button, "pointermove", { clientX: 100, clientY: 100 });
    pointer(button, "pointerup");
    fireEvent.click(button);
    expect(anchor.style.cssText).toBe(stoppedPosition);
    expect(anchor.classList.contains("is-dragging")).toBe(false);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("supports keyboard movement and resetting its floating position without viewer shortcuts", () => {
    const { button, anchor, onOpen } = setup();
    const keydown = vi.fn();
    const keyup = vi.fn();
    document.addEventListener("keydown", keydown);
    document.addEventListener("keyup", keyup);
    try {
      fireEvent.keyDown(button, { key: "ArrowLeft", altKey: true });
      fireEvent.keyUp(button, { key: "ArrowLeft", altKey: true });
      expect(anchor.style.left).toBe("676px");
      expect(anchor.dataset.floating).toBe("true");
      fireEvent.keyDown(button, { key: "Home" });
      expect(anchor.dataset.floating).toBe("true");
      expect(anchor.style.left).toBe("696px");
      expect(anchor.style.top).toBe("488px");
      fireEvent.keyDown(button, { key: "ArrowDown", altKey: true });
      expect(anchor.style.top).toBe("508px");
      fireEvent.keyDown(button, { key: "Tab" });
      fireEvent.keyUp(button, { key: "g" });
      fireEvent.keyDown(button, { key: "Escape" });
      expect(anchor.style.left).toBe("696px");
      expect(anchor.style.top).toBe("488px");
      expect(screen.getAllByRole("button")).toHaveLength(1);
      expect(onOpen).not.toHaveBeenCalled();
      expect(keydown).not.toHaveBeenCalled();
      expect(keyup).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", keydown);
      document.removeEventListener("keyup", keyup);
    }
  });

  it("opens once with each native Enter and Space activation after a drag", async () => {
    const { button, onOpen } = setup();
    dragTo(button, 440, 424);
    button.focus();
    const user = userEvent.setup();
    await user.keyboard("[Enter]");
    expect(onOpen).toHaveBeenCalledTimes(1);
    await user.keyboard(" ");
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("resizes from a captured corner gesture, stays bounded, and does not open help", () => {
    const { button, handle, anchor, onOpen } = setup();
    resizeBy(handle, 16);
    expect(handle.getAttribute("aria-valuenow")).toBe("80");
    expect(handle.getAttribute("aria-valuetext")).toBe("80 pixels");
    expect(handle.setPointerCapture).toHaveBeenCalledWith(1);
    expect(handle.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(handle.isConnected).toBe(true);
    expect(anchor.style.left).toBe("696px");
    expect(anchor.style.top).toBe("488px");
    fireEvent.click(handle);
    expect(onOpen).not.toHaveBeenCalled();
    resizeBy(handle, 500);
    expect(handle.getAttribute("aria-valuenow")).toBe("96");
    expect(anchor.style.left).toBe("696px");
    resizeBy(handle, -500);
    expect(handle.getAttribute("aria-valuenow")).toBe("48");
    fireEvent.click(handle);
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("provides bounded keyboard resizing without invoking help or viewer shortcuts", () => {
    const { handle, onOpen } = setup();
    const keydown = vi.fn();
    const keyup = vi.fn();
    document.addEventListener("keydown", keydown);
    document.addEventListener("keyup", keyup);
    try {
      handle.focus();
      fireEvent.keyDown(handle, { key: "ArrowRight" });
      expect(handle.getAttribute("aria-valuenow")).toBe("68");
      fireEvent.keyDown(handle, { key: "ArrowDown" });
      expect(handle.getAttribute("aria-valuenow")).toBe("64");
      fireEvent.keyDown(handle, { key: "Home" });
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
      expect(handle.getAttribute("aria-valuenow")).toBe("48");
      fireEvent.keyDown(handle, { key: "End" });
      fireEvent.keyDown(handle, { key: "ArrowUp" });
      expect(handle.getAttribute("aria-valuenow")).toBe("96");
      for (const key of ["Enter", " ", "Tab", "g"]) {
        fireEvent.keyDown(handle, { key });
        fireEvent.keyUp(handle, { key });
      }
      expect(onOpen).not.toHaveBeenCalled();
      expect(keydown).not.toHaveBeenCalled();
      expect(keyup).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", keydown);
      document.removeEventListener("keyup", keyup);
    }
  });

  it.each(["pointercancel", "lostpointercapture"])(
    "stops a resize on %s and ignores other pointer identities",
    (endEvent) => {
      const { button, handle, anchor, onOpen } = setup();
      pointer(handle, "pointerdown", { pointerId: 3, pointerType: "touch" });
      pointer(handle, "pointermove", {
        pointerId: 4,
        clientX: 756,
        clientY: 240,
      });
      pointer(handle, "pointerup", { pointerId: 4 });
      expect(handle.getAttribute("aria-valuenow")).toBe("64");
      // The active resize also prevents the logo starting a separate drag.
      pointer(button, "pointerdown", { pointerId: 4 });
      pointer(button, "pointermove", {
        pointerId: 4,
        clientX: 100,
        clientY: 100,
      });
      expect(anchor.style.left).toBe("696px");
      pointer(handle, "pointermove", {
        pointerId: 3,
        clientX: 756,
        clientY: 240,
      });
      expect(handle.getAttribute("aria-valuenow")).toBe("80");
      pointer(handle, endEvent, { pointerId: 3 });
      pointer(handle, "pointermove", {
        pointerId: 3,
        clientX: 900,
        clientY: 500,
      });
      fireEvent.click(handle);
      expect(handle.getAttribute("aria-valuenow")).toBe("80");
      expect(anchor.classList.contains("is-resizing")).toBe(false);
      expect(onOpen).not.toHaveBeenCalled();
    },
  );

  it("uses the resized footprint when moving and when the viewport shrinks", () => {
    const { button, handle, anchor, onOpen } = setup();
    fireEvent.keyDown(handle, { key: "End" });
    dragTo(button, 5000, 5000);
    expect(anchor.style.left).toBe("696px");
    expect(anchor.style.top).toBe("496px");
    vi.stubGlobal("innerWidth", 320);
    vi.stubGlobal("innerHeight", 240);
    fireEvent(window, new Event("resize"));
    expect(anchor.style.left).toBe("216px");
    expect(anchor.style.top).toBe("136px");
    expect(handle.getAttribute("aria-valuenow")).toBe("96");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("retains session position and size while hidden and uses no storage or network", () => {
    const { button, handle, anchor, launcherRef, onOpen, rerender } = setup();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const readStorage = vi.spyOn(Storage.prototype, "getItem");
    const writeStorage = vi.spyOn(Storage.prototype, "setItem");
    resizeBy(handle, 16);
    dragTo(button, 440, 424);
    const savedPosition = anchor.style.cssText;
    rerender(
      <AssistantLauncher onOpen={onOpen} launcherRef={launcherRef} hidden />,
    );
    expect(anchor.hidden).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Open curator assistant" }),
    ).toBeNull();
    rerender(<AssistantLauncher onOpen={onOpen} launcherRef={launcherRef} />);
    expect(anchor.hidden).toBe(false);
    expect(anchor.style.cssText).toBe(savedPosition);
    expect(anchor.dataset.floating).toBe("true");
    expect(handle.getAttribute("aria-valuenow")).toBe("80");
    expect(fetch).not.toHaveBeenCalled();
    expect(readStorage).not.toHaveBeenCalled();
    expect(writeStorage).not.toHaveBeenCalled();
  });
});

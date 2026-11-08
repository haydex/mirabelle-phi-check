import { describe, expect, it } from "vitest";
import {
  DEFAULT_WINDOW_SIZE,
  getAssistantWindowRect,
  resizeAssistantWindow,
} from "./assistantWindow";

describe("local assistant window geometry", () => {
  it("preserves the title-drag attachment while following the logo and resizing", () => {
    const attachment = {
      x: -452,
      y: -328,
      width: 440,
      height: 620,
      placement: "left",
    };
    const box = getAssistantWindowRect(
      { x: 900, y: 550, size: 64 },
      { width: 480, height: 600 },
      { width: 1280, height: 900 },
      attachment,
    );
    expect(box).toMatchObject({
      left: 408,
      top: 222,
      width: 480,
      height: 600,
      placement: "left",
    });
  });

  it("returns to a fitting layout when an old attachment no longer fits", () => {
    const box = getAssistantWindowRect(
      { x: 240, y: 300, size: 64 },
      DEFAULT_WINDOW_SIZE,
      { width: 320, height: 480 },
      { x: -452, y: -328, width: 440, height: 620, placement: "left" },
    );
    expect(box.left).toBeGreaterThanOrEqual(8);
    expect(box.top).toBeGreaterThanOrEqual(8);
    expect(box.left + box.width).toBeLessThanOrEqual(312);
    expect(box.top + box.height).toBeLessThanOrEqual(472);
  });
  it.each([
    { x: 16, y: 16, size: 64 },
    { x: 1200, y: 16, size: 64 },
    { x: 16, y: 800, size: 64 },
    { x: 1200, y: 800, size: 64 },
  ])(
    "keeps the message box on screen without covering a corner logo: %o",
    (logo) => {
      const box = getAssistantWindowRect(logo, DEFAULT_WINDOW_SIZE, {
        width: 1280,
        height: 900,
      });
      expect(box.left).toBeGreaterThanOrEqual(8);
      expect(box.top).toBeGreaterThanOrEqual(8);
      expect(box.left + box.width).toBeLessThanOrEqual(1272);
      expect(box.top + box.height).toBeLessThanOrEqual(892);
      expect(
        box.left + box.width < logo.x || box.left > logo.x + logo.size,
      ).toBe(true);
    },
  );

  it.each([20, 270, 760])(
    "places the box above or below a phone logo at y=%s",
    (y) => {
      const logo = { x: 310, y, size: 64 };
      const box = getAssistantWindowRect(logo, DEFAULT_WINDOW_SIZE, {
        width: 390,
        height: 844,
      });
      expect(box.width).toBe(374);
      expect(box.left).toBe(8);
      expect(box.top).toBeGreaterThanOrEqual(8);
      expect(box.top + box.height).toBeLessThanOrEqual(836);
      expect(box.top + box.height < y || box.top > y + 64).toBe(true);
    },
  );

  it("limits resizing to useful dimensions and available viewport space", () => {
    const rect = getAssistantWindowRect(
      { x: 1000, y: 100, size: 64 },
      DEFAULT_WINDOW_SIZE,
      { width: 1280, height: 900 },
    );
    expect(resizeAssistantWindow(rect, 1, 1)).toEqual({
      width: 300,
      height: 260,
    });
    expect(resizeAssistantWindow(rect, 10000, 10000)).toEqual({
      width: rect.maxWidth,
      height: rect.maxHeight,
    });
  });
});

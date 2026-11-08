import { expect, it } from "vitest";
import {
  characterKeyAction,
  constrainCharacterView,
  DEFAULT_CHARACTER_VIEW,
  moveCharacterView,
} from "./characterInteraction";

it("keeps pinch and keyboard zoom and tilt within usable limits", () => {
  expect(
    moveCharacterView(DEFAULT_CHARACTER_VIEW, { zoom: 100, pitch: 8 }),
  ).toMatchObject({ zoom: 1.65, pitch: 0.65 });
  expect(
    moveCharacterView(DEFAULT_CHARACTER_VIEW, { zoom: 0.001, pitch: -8 }),
  ).toMatchObject({ zoom: 0.7, pitch: -0.65 });
  expect(moveCharacterView({ yaw: 1, pitch: 0.5, zoom: 1.5 }, "reset")).toEqual(
    DEFAULT_CHARACTER_VIEW,
  );
});

it("wraps rotation in both directions after many turns", () => {
  for (const yaw of [-1000, -8, -Math.PI, 0, Math.PI, 8, 1000]) {
    const next = constrainCharacterView({ yaw, pitch: 0, zoom: 1 });
    expect(next.yaw).toBeGreaterThanOrEqual(-Math.PI);
    expect(next.yaw).toBeLessThan(Math.PI);
    expect(Math.sin(next.yaw)).toBeCloseTo(Math.sin(yaw));
  }
});

it("provides keyboard equivalents without consuming unrelated keys", () => {
  expect(characterKeyAction("ArrowLeft").yaw).toBeLessThan(0);
  expect(characterKeyAction("ArrowRight").yaw).toBeGreaterThan(0);
  expect(characterKeyAction("+").zoom).toBeGreaterThan(1);
  expect(characterKeyAction("-").zoom).toBeLessThan(1);
  expect(characterKeyAction("Home")).toBe("reset");
  expect(characterKeyAction("R")).toBe("reset");
  expect(characterKeyAction(" ")).toBe("rotate");
  expect(characterKeyAction("Tab")).toBe(null);
});

import React from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import AppearanceControl from "./AppearanceControl";
import {
  APPEARANCE_STORAGE_KEY,
  APPEARANCE_THEMES,
  getAppearance,
  resetAppearance,
  setAppearance,
} from "@/lib/appearance";

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  resetAppearance();
});

function openAppearance(tab) {
  render(<AppearanceControl />);
  const trigger = screen.getByRole("button", { name: "Appearance" });
  fireEvent.click(trigger);
  if (tab) fireEvent.click(screen.getByRole("tab", { name: tab }));
  return trigger;
}

function saved() {
  return JSON.parse(localStorage.getItem(APPEARANCE_STORAGE_KEY));
}

it("opens presets, changes display mode, and closes with focus restored", () => {
  const trigger = openAppearance();
  expect(screen.getByRole("dialog", { name: "Appearance" })).toBeTruthy();
  // Focus starts on the dialog's first choice, which is the Layout setting.
  expect(document.activeElement).toBe(
    within(screen.getByRole("group", { name: "Layout" })).getByRole("radio", {
      name: "Standard",
    }),
  );
  fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
  expect(document.documentElement.dataset.theme).toBe("dark");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

it("offers grouped legacy and calm presets and saves the calm settings together", () => {
  setAppearance({
    size: "large",
    customColors: { panel: "#332211" },
    motion: "full",
  });
  openAppearance();
  const palettes = within(screen.getByRole("group", { name: "Color theme" }));
  expect(palettes.getAllByRole("radio")).toHaveLength(APPEARANCE_THEMES.length);
  expect(palettes.getByRole("radio", { name: "Espresso" })).toBeTruthy();
  fireEvent.click(palettes.getByRole("radio", { name: "Quiet Sage" }));
  expect(saved()).toMatchObject({
    palette: "quiet-sage",
    mode: "light",
    size: "large",
    saturation: "balanced",
    brightness: "natural",
    motion: "reduced",
    shadows: "off",
    contrast: "standard",
    customColors: {},
  });
  fireEvent.click(palettes.getByRole("radio", { name: "Night Slate" }));
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(saved().palette).toBe("night-slate");
});

it("changes tabs with arrow keys and preserves the selected tab on reopening", () => {
  const trigger = openAppearance();
  fireEvent.keyDown(screen.getByRole("tab", { name: "Presets" }), {
    key: "ArrowRight",
  });
  expect(document.activeElement).toBe(
    screen.getByRole("tab", { name: "Customize" }),
  );
  expect(screen.getByRole("tabpanel", { name: "Customize" })).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Close appearance settings" }),
  );
  fireEvent.click(trigger);
  expect(
    screen
      .getByRole("tab", { name: "Customize" })
      .getAttribute("aria-selected"),
  ).toBe("true");
});

it("previews valid custom color input immediately and retains it on reopening", () => {
  const trigger = openAppearance("Customize");
  fireEvent.change(
    screen.getByRole("textbox", { name: "Background hex color" }),
    { target: { value: "#234567" } },
  );
  expect(document.documentElement.style.getPropertyValue("--ui-bg")).toBe(
    "#234567",
  );
  expect(saved().customColors.background).toBe("#234567");
  fireEvent.change(screen.getByLabelText("Accent color picker"), {
    target: { value: "#c04070" },
  });
  expect(saved().customColors).toMatchObject({
    background: "#234567",
    accent: "#c04070",
  });
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.click(trigger);
  expect(
    screen.getByRole("textbox", { name: "Background hex color" }).value,
  ).toBe("#234567");
});

it("keeps invalid hex drafts out of the saved theme and accepts short hex on blur", () => {
  openAppearance("Customize");
  const input = screen.getByRole("textbox", { name: "Background hex color" });
  const before = getAppearance().customColors;
  fireEvent.change(input, { target: { value: "#zzzzzz" } });
  fireEvent.blur(input);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(getAppearance().customColors).toEqual(before);
  fireEvent.change(input, { target: { value: "#abc" } });
  fireEvent.blur(input);
  expect(input.value).toBe("#aabbcc");
  expect(saved().customColors.background).toBe("#aabbcc");
});

it("resets a single color while retaining other overrides", () => {
  setAppearance({ customColors: { background: "#123456", panel: "#234567" } });
  openAppearance("Customize");
  fireEvent.click(
    screen.getByRole("button", { name: "Reset background color" }),
  );
  expect(saved().customColors).toEqual({ panel: "#234567" });
  expect(document.activeElement).toBe(
    screen.getByRole("textbox", { name: "Background hex color" }),
  );
  expect(document.documentElement.style.getPropertyValue("--ui-bg")).toBe("");
});

it("exposes additional surface and status colors and gives contrast feedback", () => {
  openAppearance("Customize");
  fireEvent.click(screen.getByText("More colors", { selector: "summary" }));
  expect(screen.getByLabelText("Header color picker")).toBeTruthy();
  expect(screen.getByLabelText("Warning color picker")).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox", { name: "Panels hex color" }), {
    target: { value: "#ffffff" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Text hex color" }), {
    target: { value: "#eeeeee" },
  });
  expect(screen.getByRole("status").textContent).toContain("Text contrast");
  fireEvent.click(
    screen.getByRole("button", { name: "Improve text contrast" }),
  );
  expect(saved().customColors.text).toBe("#000000");
  expect(screen.queryByRole("status")).toBeNull();
});

it("saves font, corners, motion, sizing, and contrast separately", () => {
  openAppearance("Customize");
  fireEvent.click(screen.getByRole("radio", { name: "Humanist" }));
  fireEvent.click(screen.getByRole("radio", { name: "Round" }));
  fireEvent.click(screen.getByRole("radio", { name: "Reduced" }));
  fireEvent.click(screen.getByRole("radio", { name: /Extra large/ }));
  fireEvent.click(screen.getByRole("radio", { name: "High" }));
  expect(saved()).toMatchObject({
    font: "humanist",
    corners: "round",
    motion: "reduced",
    size: "extra-large",
    contrast: "high",
  });
});

it("retains advanced accent controls and background brightness", () => {
  openAppearance("Customize");
  fireEvent.click(
    screen.getByText("Advanced appearance", { selector: "summary" }),
  );
  fireEvent.click(screen.getByRole("radio", { name: "Magenta" }));
  fireEvent.click(screen.getByRole("radio", { name: "Electric" }));
  fireEvent.click(screen.getByRole("radio", { name: "Brightest" }));
  expect(saved()).toMatchObject({
    accentColor: "magenta",
    saturation: "electric",
    backgroundBrightness: "brightest",
  });
});

it("resets custom style to the selected calm theme and can reset all preferences", () => {
  openAppearance();
  fireEvent.click(screen.getByRole("radio", { name: "Soft Blue" }));
  fireEvent.click(screen.getByRole("tab", { name: "Customize" }));
  fireEvent.click(screen.getByRole("radio", { name: "Round" }));
  fireEvent.change(
    screen.getByRole("textbox", { name: "Background hex color" }),
    { target: { value: "#234567" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "Reset to theme" }));
  expect(saved()).toMatchObject({
    palette: "soft-blue",
    customColors: {},
    corners: "soft",
    motion: "reduced",
  });
  fireEvent.click(screen.getByRole("button", { name: "Reset all" }));
  expect(saved()).toMatchObject({
    palette: "graphite",
    mode: "system",
    customColors: {},
    motion: "system",
  });
});

it("closes on outside focus without stealing focus", () => {
  render(
    <>
      <AppearanceControl />
      <button type="button">Outside action</button>
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
  const outside = screen.getByRole("button", { name: "Outside action" });
  act(() => outside.focus());
  fireEvent.pointerDown(outside);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(outside);
});

it("previews calm defaults even when the current theme has vivid custom tuning", () => {
  setAppearance({
    accentColor: "orange",
    saturation: "electric",
    brightness: "neon",
    backgroundBrightness: "brightest",
  });
  openAppearance();
  const sage = screen
    .getByRole("radio", { name: "Quiet Sage" })
    .closest("label");
  expect(sage.style.getPropertyValue("--preview-accent")).toBe("#49775b");
  expect(sage.style.getPropertyValue("--preview-canvas")).toBe("#fcfdfb");
  fireEvent.click(screen.getByRole("radio", { name: "Quiet Sage" }));
  expect(document.documentElement.style.getPropertyValue("--ui-accent")).toBe(
    "#49775b",
  );
});

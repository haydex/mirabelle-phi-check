/**
 * Appearance > Floating bars: the look of the bars of buttons that float over
 * the images (a hidden side, and Full screen's Dock style). The preferences
 * are kept with the rest of Appearance (lib/appearance), which writes them on
 * <html> through applyDockLook; focusDock.css draws the bars from those, and
 * features/focus-mode/dockLens bends the picture at their edges.
 */

/** What the bars are tinted with. Each is mixed with the theme's own surface,
    so the icons on it stay readable. */
export const DOCK_COLORS = [
  { id: "theme", label: "Theme" },
  { id: "accent", label: "Accent" },
  { id: "custom", label: "Custom" },
];
export const DEFAULT_DOCK_COLOR = "#2b6f8f";

/** The four sliders: preference, name and range, with what each one does. */
export const DOCK_SLIDERS = [
  {
    key: "dockOpacity",
    label: "Opacity",
    max: 100,
    step: 2,
    unit: "%",
    hint: "How solid the color is. Lower lets more of the image through.",
  },
  {
    key: "dockBlur",
    label: "Blur",
    max: 40,
    step: 1,
    unit: " px",
    hint: "How frosted the image behind a bar is.",
  },
  {
    key: "dockReflection",
    label: "Reflection",
    max: 100,
    step: 5,
    unit: "%",
    hint: "The light on the glass: a sheen, and a bright line along its edge.",
  },
  {
    key: "dockRefraction",
    label: "Refraction",
    max: 100,
    step: 5,
    unit: "%",
    hint: "How far the edge bends the image behind it. Chrome and Edge only.",
  },
];

/** Ready-made looks: one press sets the four sliders. */
export const DOCK_LOOKS = [
  { id: "solid", label: "Solid", values: [100, 0, 0, 0] },
  { id: "standard", label: "Standard", values: [94, 18, 0, 0] },
  { id: "frosted", label: "Frosted", values: [56, 22, 40, 0] },
  { id: "liquid", label: "Liquid glass", values: [38, 4, 80, 70] },
].map(({ values, ...look }) => ({
  ...look,
  preferences: Object.fromEntries(
    DOCK_SLIDERS.map(({ key }, index) => [key, values[index]]),
  ),
}));

export const DEFAULT_DOCK_LOOK = Object.freeze({
  dockColor: "theme",
  dockColorCustom: DEFAULT_DOCK_COLOR,
  ...DOCK_LOOKS.find(({ id }) => id === "standard").preferences,
});

const KEYS = Object.keys(DEFAULT_DOCK_LOOK);

export const dockLookChanged = (a, b) => KEYS.some((key) => a[key] !== b[key]);

/** Only the bars' own preferences out of all of Appearance's. */
export const dockLookOf = (preferences) =>
  Object.fromEntries(KEYS.map((key) => [key, preferences[key]]));

/** The ready-made look these preferences are, or undefined for a mix. */
export function dockLookId(preferences) {
  return DOCK_LOOKS.find((look) =>
    DOCK_SLIDERS.every(({ key }) => look.preferences[key] === preferences[key]),
  )?.id;
}

function dockColor({ dockColor: choice, dockColorCustom }) {
  if (choice === "accent") {
    return "color-mix(in srgb, var(--ui-accent) 34%, var(--ui-panel-raised))";
  }
  if (choice === "custom") {
    return `color-mix(in srgb, ${dockColorCustom} 60%, var(--ui-panel-raised))`;
  }
  return "var(--ui-panel-raised)";
}

export function applyDockLook(root, preferences) {
  const set = (name, value) => root.style.setProperty(name, value);
  set("--ui-dock-color", dockColor(preferences));
  set("--ui-dock-alpha", `${preferences.dockOpacity}%`);
  set("--ui-dock-blur", `${preferences.dockBlur}px`);
  set("--ui-dock-reflection", `${preferences.dockReflection / 100}`);
}

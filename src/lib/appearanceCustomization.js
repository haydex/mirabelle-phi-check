import {
  getBackgroundColor,
  getThemeAccents,
  mixColors,
  normalizeHexColor,
} from "./appearanceColors";

/** Surface order: background, panel, raised, input, border, text, muted.
 * These mirror the palette fallback declarations in index.css so color inputs
 * can show effective hex values without inspecting the DOM or image canvases. */
const THEME_SURFACES = {
  "quiet-sage": {
    dark: "#18221c #202d24 #2a382e #1b271f #485c4c #dfe9df #aabbaa",
    light: "#f2f5f1 #fcfdfb #e8eee5 #f1f5ee #b7c6b7 #28352d #536950",
  },
  "soft-blue": {
    dark: "#17232c #20303b #293d4b #1a2933 #496474 #e0e9ef #a6bbc7",
    light: "#eff4f8 #f9fcff #e4edf4 #edf4f9 #b5c7d4 #263544 #536d82",
  },
  "night-slate": {
    dark: "#161d26 #202a35 #2b3744 #1b242e #455868 #e3e8ee #a6b6c4",
    light: "#eff3f6 #fbfdff #e5ecf2 #f0f5f8 #bac8d2 #2b3b48 #566d7c",
  },
  graphite: {
    dark: "#17181b #202125 #27292e #1a1c20 #434549 #cecfd1 #9a9da6",
    light: "#f2f2f7 #fcfcfd #f2f2f5 #f4f4f7 #cacacd #4a4b4e #696c75",
  },
  ocean: {
    dark: "#0d1519 #131f25 #1a2930 #0f191f #35444b #c0cdd0 #8aa2ac",
    light: "#edf4f5 #fcfefe #eef5f7 #f3f8f9 #c2ced1 #405c63 #54717a",
  },
  violet: {
    dark: "#14121b #1c1926 #252031 #16131f #413c4d #cac5d4 #a396b3",
    light: "#f3f0f8 #fefcff #f4eff9 #f8f4fc #cec8d5 #584f68 #746486",
  },
  sand: {
    dark: "#171512 #211e19 #2b2620 #1b1814 #46423b #ccc8c0 #ab9f8d",
    light: "#f5f1e9 #fffdf8 #f6f2ea #faf6ee #d0cbc2 #61594e #786a55",
  },
  slate: {
    dark: "#0f131a #171c24 #1e242f #11161e #3a404a #c3c8d0 #909bab",
    light: "#eef1f5 #fcfdff #f3f6fa #f6f8fb #c8ccd5 #4a5568 #616d83",
  },
  mint: {
    dark: "#111b18 #192620 #203128 #132019 #3c4b43 #c4d0c9 #95ad9f",
    light: "#f0f6f2 #fcfefd #eff5f1 #f5faf7 #c5cec9 #4f6156 #5c7262",
  },
  rose: {
    dark: "#20171c #2b2027 #352830 #241a20 #52444c #d4c7ce #b599a8",
    light: "#faf1f5 #fffdfd #f9eff3 #fff6fa #d4c7cd #6b4f5d #856174",
  },
  midnight: {
    dark: "#080f1e #101b30 #16233c #0b1425 #344056 #c5ccdb #90a3c0",
    light: "#edf2fa #fbfcff #eef3fc #f3f6fc #c5ccd6 #49576d #5d6d87",
  },
  pearl: {
    dark: "#181b22 #222731 #292f3b #1b2029 #454b56 #cdd0d8 #a0aaba",
    light: "#f3f5f8 #ffffff #f2f5f9 #f8faff #c8cdd6 #495469 #606e84",
  },
  sage: {
    dark: "#171a15 #21271e #293024 #1a2017 #454c40 #cacec5 #a3af97",
    light: "#f3f5ed #fdfef9 #f1f4e9 #f8faf2 #c9cdc2 #57614e #647056",
  },
  lavender: {
    dark: "#1b1922 #26222e #2f2a39 #201b28 #4b4655 #cfcad6 #aca2bb",
    light: "#f6f3fa #fffefd #f4eff9 #faf7fd #cfc9d3 #63586d #73657e",
  },
  peach: {
    dark: "#211916 #2c211d #372922 #251c17 #52453e #d7cbc4 #b99f91",
    light: "#fff4ed #fffdfb #fbf0e8 #fff8f3 #d5c9c1 #6f5a4c #806656",
  },
  cobalt: {
    dark: "#0e1424 #16213a #1e2b48 #101a30 #394663 #c6ccdd #93a5ca",
    light: "#eef3ff #fcfdff #eef3fe #f4f7ff #c3ccdd #475b82 #566d95",
  },
  espresso: {
    dark: "#1b1715 #28201d #322824 #211a17 #4e443f #d0c7c0 #b19e90",
    light: "#f7f1eb #fffdf9 #f4ede4 #fbf7f1 #d0c8c0 #69594e #786554",
  },
  black: {
    dark: "#080808 #111111 #1b1b1b #0c0c0c #333333 #d4d4d4 #9e9e9e",
    light: "#e8e8e8 #f7f7f7 #dddddd #eeeeee #bbbbbb #404040 #666666",
  },
  white: {
    dark: "#1d1d1d #252525 #303030 #202020 #4a4a4a #dddddd #a6a6a6",
    light: "#f6f6f6 #ffffff #eeeeee #fafafa #cccccc #444444 #707070",
  },
  gray: {
    dark: "#242424 #303030 #3b3b3b #292929 #555555 #d6d6d6 #adadad",
    light: "#dedede #e9e9e9 #d4d4d4 #e2e2e2 #b1b1b1 #444444 #626262",
  },
  aurora: {
    dark: "#101e22 #17282c #1e3439 #122226 #425a60 #cee2e1 #9bb8b7",
    light: "#eef8f5 #fbfefc #dfefe9 #f3faf7 #b8d1c7 #304d47 #58746b",
  },
  sunset: {
    dark: "#201923 #2b2231 #382b3b #231b29 #5c4b61 #e8d6e5 #bfa5b9",
    light: "#fcf2ee #fffbf8 #f5e4df #fff6f0 #d5bdba #5b3d4a #7b5967",
  },
  lagoon: {
    dark: "#0f1d2a #162938 #1f3547 #11222f #405b6d #d2e2e9 #9db8c7",
    light: "#edf6fb #fbfeff #e1eff7 #f1f8fc #b9cddc #2d4c63 #547186",
  },
  citrus: {
    dark: "#1b2118 #252e20 #303b29 #20261c #536047 #e0e6cd #afb99d",
    light: "#f6f8eb #fffff8 #edf0d9 #fafbf0 #c8ceaa #47502f #6b7453",
  },
  blossom: {
    dark: "#231c28 #302536 #3b2e43 #281f2d #5b4a64 #e6d9e9 #bca7c4",
    light: "#faf2f7 #fffbfe #f4e5ef #fdf6fb #d4bdcd #563e54 #785e76",
  },
  terracotta: {
    dark: "#241d18 #30271f #3b3027 #291f19 #645246 #e7dacd #c1ab96",
    light: "#fbf3e9 #fffdf7 #f4e6d5 #fcf7ef #d7c2aa #5c4938 #7d6955",
  },
  ultramarine: {
    dark: "#0e1424 #16213a #1e2b48 #101a30 #394663 #c6ccdd #93a5ca",
    light: "#eef3ff #fcfdff #eef3fe #f4f7ff #c3ccdd #475b82 #566d95",
  },
  fuchsia: {
    dark: "#20171c #2b2027 #352830 #241a20 #52444c #d4c7ce #b599a8",
    light: "#faf1f5 #fffdfd #f9eff3 #fff6fa #d4c7cd #6b4f5d #856174",
  },
  emerald: {
    dark: "#111b18 #192620 #203128 #132019 #3c4b43 #c4d0c9 #95ad9f",
    light: "#f0f6f2 #fcfefd #eff5f1 #f5faf7 #c5cec9 #4f6156 #5c7262",
  },
  saffron: {
    dark: "#171512 #211e19 #2b2620 #1b1814 #46423b #ccc8c0 #ab9f8d",
    light: "#f5f1e9 #fffdf8 #f6f2ea #faf6ee #d0cbc2 #61594e #786a55",
  },
  cherry: {
    dark: "#20171c #2b2027 #352830 #241a20 #52444c #d4c7ce #b599a8",
    light: "#faf1f5 #fffdfd #f9eff3 #fff6fa #d4c7cd #6b4f5d #856174",
  },
  amethyst: {
    dark: "#14121b #1c1926 #252031 #16131f #413c4d #cac5d4 #a396b3",
    light: "#f3f0f8 #fefcff #f4eff9 #f8f4fc #cec8d5 #584f68 #746486",
  },
};

export const CUSTOM_COLOR_FIELDS = [
  { id: "background", label: "Background", token: "--ui-bg" },
  { id: "panel", label: "Panels", token: "--ui-panel" },
  { id: "text", label: "Text", token: "--ui-text" },
  { id: "muted", label: "Muted text", token: "--ui-muted" },
  { id: "accent", label: "Accent", token: "--ui-accent" },
  { id: "border", label: "Borders", token: "--ui-border" },
  { id: "raised", label: "Raised surfaces", token: "--ui-panel-raised" },
  { id: "header", label: "Header", token: "--ui-header-bg" },
  { id: "input", label: "Inputs", token: "--ui-input" },
  { id: "secondary", label: "Secondary accent", token: "--ui-secondary" },
  { id: "warning", label: "Warning", token: "--ui-warning" },
  { id: "danger", label: "Error", token: "--ui-danger" },
  { id: "info", label: "Information", token: "--ui-info" },
  { id: "success", label: "Success", token: "--ui-success" },
];

export const APPEARANCE_FONTS = [
  { id: "system", label: "System" },
  { id: "humanist", label: "Humanist" },
  { id: "mono", label: "Monospace" },
];
export const APPEARANCE_CORNERS = [
  { id: "square", label: "Square" },
  { id: "soft", label: "Soft" },
  { id: "round", label: "Round" },
];
export const APPEARANCE_MOTIONS = [
  { id: "system", label: "Follow system" },
  { id: "reduced", label: "Reduced" },
  { id: "full", label: "Full" },
];

export function sanitizeCustomColors(value) {
  const colors = {};
  for (const { id } of CUSTOM_COLOR_FIELDS) {
    const color = normalizeHexColor(value?.[id]);
    if (color) colors[id] = color;
  }
  return colors;
}

/** Predict the same color-mix surface values as CSS, including contrast. */
export function resolveAppearanceColors(appearance, theme) {
  const mode =
    (appearance.resolvedTheme ?? appearance.mode) === "dark" ? "dark" : "light";
  const row = (
    THEME_SURFACES[theme.id]?.[mode] ?? THEME_SURFACES.graphite[mode]
  ).split(" ");
  const [background, panel, raised, input, border, text, muted] = row;
  const endpoint = mode === "dark" ? "#ffffff" : "#000000";
  const levels = {
    low: [0, 0, 0, 0],
    standard: [0.12, 0.14, 0.2, 0.03],
    high: [0.3, 0.35, 0.42, 0.06],
  }[appearance.contrast ?? "low"];
  const adjusted = (value) =>
    getBackgroundColor(value, mode, appearance.backgroundBrightness);
  const custom = sanitizeCustomColors(appearance.customColors);
  const surfaces = {
    background: adjusted(background),
    panel: adjusted(panel),
    raised: mixColors(adjusted(raised), text, levels[3]),
    input: adjusted(input),
    border: mixColors(border, endpoint, levels[2]),
    text: mixColors(text, endpoint, levels[0]),
    muted: mixColors(muted, endpoint, levels[1]),
    ...custom,
  };
  const accents = getThemeAccents(
    theme,
    mode,
    appearance.saturation,
    appearance.accentColor,
    appearance.brightness,
    appearance.backgroundBrightness,
    { ...custom, panel: surfaces.panel },
  );
  return {
    colors: {
      ...surfaces,
      header: mixColors(surfaces.panel, accents.secondary, 0.04),
      accent: accents.accent,
      secondary: accents.secondary,
      ...Object.fromEntries(
        Object.entries(accents.status).map(([id, value]) => [id, value.color]),
      ),
      ...custom,
    },
    accents,
  };
}

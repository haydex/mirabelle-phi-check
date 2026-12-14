/**
 * The Aurora assistant's look: the electric fields, colour sets, moves and
 * switches of the curator's Aurora Studio, and the look Mirabelle starts with.
 *
 * Ported from the curator's own "Mirabelle · Aurora Studio" page. The numbers
 * are that page's, so the fruit looks the same here.
 */

export const FIELDS = Object.freeze([
  "Aurora",
  "Helix",
  "Vortex",
  "Plasma",
  "Bloom",
  "Echo",
]);

export const PALETTES = Object.freeze(
  [
    ["Borealis", "#21edff", "#404aff", "#c049ff"],
    ["Sunflare", "#ffdc72", "#ff6133", "#ff3388"],
    ["Lagoon", "#8effdc", "#00bcce", "#5871ff"],
    ["Orchid", "#ff9bc1", "#cd57ff", "#9280ff"],
    ["Ember", "#ffc788", "#e8304b", "#ff8275"],
    ["Glacier", "#edffff", "#7db9ff", "#92f2ff"],
    ["Prism", "#59e9ff", "#a05cff", "#ffaf43"],
    ["Moonlight", "#f9f6de", "#92a1c4", "#e7eaff"],
    ["Solstice", "#ffe3a3", "#ce881e", "#fff1bd"],
  ].map(([name, ...colors]) => Object.freeze({ name, colors })),
);

// Each move's symbol, on a 24 x 24 grid, shown beside the fruit when
// "Reaction symbols" is on and in the Studio's list of moves.
export const MOTIONS = Object.freeze(
  [
    [
      "Wait",
      "M5 2H19M5 22H19M6 2V5Q6 9 12 12Q18 15 18 19V22M18 2V5Q18 9 12 12Q6 15 6 19V22M9 7H15L12 9ZM9 19L12 17L15 19Z",
    ],
    ["Success", "M3 13L9 19L22 4"],
    [
      "Alert",
      "M2 19L10.4 4Q12 1 13.6 4L22 19Q23 21 21 21H3Q1 21 2 19ZM12 9V13M12 17V17.2",
    ],
    ["Error", "M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M8 8L16 16M16 8L8 16"],
    [
      "Offline",
      "M2 8Q9 2 16 5M6 11Q9 9 12 9M18 10L19 11M14 14Q15 14 16 15M12 19H12.3M3 21L21 3",
    ],
    ["Retry", "M4 10A8.5 8.5 0 1 1 6 18M3 4L3 11L10 10"],
    [
      "Mute",
      "M9 11V5A3 3 0 0 1 15 5V6M15 12Q15 15 12 15M5 10Q5 13 6 14M9 17Q19 20 19 10M12 18V22M8 22H16M2 22L22 2",
    ],
    [
      "Private",
      "M5 10H19Q21 10 21 12V20Q21 22 19 22H5Q3 22 3 20V12Q3 10 5 10ZM7 10V7A5 5 0 0 1 17 7V10M12 15V18M13 15A1 1 0 1 1 11 15A1 1 0 1 1 13 15",
    ],
    [
      "Goodbye",
      "M22 6H11Q2 6 2 15M22 6L17 1M22 6L17 11M22 14H15Q10 14 8 19M22 19H18",
    ],
    ["Listen", "M2 10V14M7 6V18M12 3V21M17 7V17M22 10V14"],
    ["Think", "M5 11A7 7 0 1 1 19 11L15 16H9ZM9 20H15"],
    ["Speak", "M3 4H21V17H10L4 21V17H3ZM8 10H8.1M12 10H12.1M16 10H16.1"],
    ["Pulse", "M1 12H6L9 3L14 21L18 12H23"],
    ["Float", "M2 9Q7 4 12 9T22 9M2 15Q7 10 12 15T22 15"],
    ["Twirl", "M12 12C12 9 17 9 17 13S7 20 6 12S21 0 21 12S3 25 2 12"],
  ].map(([name, symbol]) => Object.freeze({ name, symbol })),
);

// The Success symbol carries a small sparkle drawn filled.
export const SUCCESS_SPARKLE = "M-1 1L0 4L3 5L0 6L-1 9L-2 5Z";

/** A move's symbol colour and glow: pink for Error, lilac for warnings. */
export function symbolStyle(motion) {
  const color =
    motion === 3
      ? "#ffb6e0"
      : motion === 2 || motion === 4
        ? "#e4cdff"
        : "#cbfaff";
  const glow = motion === 3 ? "#f343ba" : "#32cfff";
  return {
    color,
    filter: `drop-shadow(0 0 4px ${glow}) drop-shadow(0 0 10px #576eff)`,
  };
}

/** The Studio page's own first look, before anything was changed. */
export const ORIGINAL_LOOK = Object.freeze({
  // Which field (FIELDS) fills the fruit, and a second one laid over it.
  mode: 0,
  overlay: -1,
  opacity: 38,
  // The colour set (PALETTES), -1 once a colour is picked by hand.
  scheme: 0,
  colors: Object.freeze(PALETTES[0].colors),
  // Percentages: field size, brightness, density, speed and spin speed.
  size: 100,
  gain: 100,
  complexity: 100,
  rate: 100,
  rotation: 100,
  // Layers inside the fruit.
  core: true,
  arcs: true,
  sparks: true,
  glow: true,
  // Layers outside it.
  shell: true,
  leaf: true,
  veil: true,
  wings: false,
  trim: true,
  // The scene around it.
  stars: true,
  symbols: false,
  // Moves by themselves.
  beat: false,
  cycle: false,
  cycleField: false,
  // Colours.
  black: false,
  match: true,
  body: "#4480ff",
  petal: "#cf8aff",
  // The move (MOTIONS) and whether the fruit turns by itself.
  motion: 0,
  spin: false,
});

/**
 * The curator's look, saved in their Aurora Studio on 2026-12-14: Bloom in
 * Solstice gold, a little smaller and brighter, no silk ribbon, turning.
 */
export const MIRABELLE_LOOK = Object.freeze({
  ...ORIGINAL_LOOK,
  mode: 4,
  scheme: 8,
  colors: Object.freeze(PALETTES[8].colors),
  size: 95,
  gain: 115,
  veil: false,
  spin: true,
});

/** The Studio's sliders: which look key each sets, and its range. */
export const SLIDERS = Object.freeze({
  size: { label: "Field size", min: 30, max: 165, step: 5, unit: "%" },
  gain: { label: "Brightness", min: 10, max: 180, step: 5, unit: "%" },
  complexity: { label: "Density", min: 35, max: 170, step: 5, unit: "%" },
  opacity: { label: "Overlay light", min: 5, max: 90, step: 5, unit: "%" },
  rate: { label: "Speed", min: 20, max: 240, step: 5, unit: "×" },
  rotation: { label: "Spin speed", min: 10, max: 300, step: 10, unit: "×" },
});

/** The Studio's switches, by the group they are listed in. */
export const SWITCH_GROUPS = Object.freeze({
  tones: {
    match: "Match shell and leaf to palette",
    black: "Black background",
  },
  interior: {
    core: "Electric field",
    arcs: "Branching lightning",
    sparks: "Moving sparks",
    glow: "Light bloom",
  },
  exterior: {
    shell: "Plum shell",
    leaf: "Stem and leaf",
    veil: "Silk ribbon",
    wings: "Orbit rings",
    trim: "Surface shimmer",
  },
  surround: { stars: "Starfield", symbols: "Reaction symbols" },
  auto: {
    beat: "Pulse loop",
    cycle: "Cycle motions",
    cycleField: "Cycle fields",
  },
});

// ————— Colours —————

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export const isHexColor = (value) =>
  typeof value === "string" && HEX_COLOR.test(value);

/** "#rrggbb" to [r, g, b], each 0-255. */
export function hexToRgb(hex) {
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
}

/** [r, g, b] to "#rrggbb", each channel rounded and kept within 0-255. */
export function rgbToHex(channels) {
  const toHex = (channel) =>
    Math.round(Math.min(255, Math.max(0, channel)))
      .toString(16)
      .padStart(2, "0");
  return `#${channels.map(toHex).join("")}`;
}

/** The colour `share` of the way from `from` to `to`. */
export function mixColor(from, to, share) {
  const start = hexToRgb(from);
  const end = hexToRgb(to);
  return rgbToHex(
    start.map((channel, i) => channel + (end[i] - channel) * share),
  );
}

/**
 * The colours the painter uses: the palette's three, the shell's and the
 * leaf's (from the palette when `match` is on), and the glass's in linear light.
 */
export function lookColors(look) {
  const [start, center, end] = look.colors;
  const primary = look.match ? start : mixColor(look.body, "#ffffff", 0.39);
  const mid = look.match ? center : look.body;
  const accent = look.match ? end : look.body;
  return {
    start,
    center,
    end,
    primary,
    mid,
    accent,
    petal: look.match ? end : look.petal,
    glass: [primary, mid, accent].map((color) =>
      hexToRgb(color).map((channel) => (channel / 255) ** 2.14),
    ),
  };
}

/** The shell and leaf colours as the Studio's colour chips show them. */
export function shellColor(look) {
  return look.match ? look.colors[1] : look.body;
}

export function leafColor(look) {
  return look.match ? look.colors[2] : look.petal;
}

// ————— Checking a stored look —————

const isWholeBetween = (value, min, max) =>
  Number.isInteger(value) && value >= min && value <= max;

const NUMBER_RANGES = Object.freeze({
  mode: [0, FIELDS.length - 1],
  overlay: [-1, FIELDS.length - 1],
  scheme: [-1, PALETTES.length - 1],
  motion: [0, MOTIONS.length - 1],
  ...Object.fromEntries(
    Object.entries(SLIDERS).map(([key, { min, max }]) => [key, [min, max]]),
  ),
});

function cleanValue(key, value, fallback) {
  if (key === "colors") {
    const usable =
      Array.isArray(value) && value.length === 3 && value.every(isHexColor);
    return usable ? Object.freeze([...value]) : fallback;
  }
  if (key in NUMBER_RANGES) {
    const [min, max] = NUMBER_RANGES[key];
    return isWholeBetween(value, min, max) ? value : fallback;
  }
  if (typeof fallback === "boolean") {
    return typeof value === "boolean" ? value : fallback;
  }
  return isHexColor(value) ? value : fallback;
}

/**
 * A complete look from a stored or imported one: every key the look has, each
 * checked, and `fallback`'s value wherever one is missing or unusable. Keys it
 * doesn't know are dropped.
 */
export function cleanLook(value, fallback = MIRABELLE_LOOK) {
  const source = value && typeof value === "object" ? value : {};
  return Object.freeze(
    Object.fromEntries(
      Object.entries(fallback).map(([key, usual]) => [
        key,
        cleanValue(key, source[key], usual),
      ]),
    ),
  );
}

export const isLookObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

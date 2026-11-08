export const ACCENT_COLORS = [
  { id: "theme", label: "Theme" },
  { id: "orange", label: "Orange", primary: "#ff7a00", secondary: "#1e98ff" },
  { id: "red", label: "Red", primary: "#ff304f", secondary: "#19d9b0" },
  { id: "blue", label: "Blue", primary: "#2675ff", secondary: "#ffae00" },
  { id: "green", label: "Green", primary: "#00c978", secondary: "#ff941a" },
  { id: "cyan", label: "Cyan", primary: "#00cce8", secondary: "#f846a3" },
  { id: "violet", label: "Violet", primary: "#924bff", secondary: "#b9e326" },
  { id: "pink", label: "Pink", primary: "#f129a3", secondary: "#00ced1" },
  { id: "gold", label: "Gold", primary: "#ffc400", secondary: "#7455ff" },
  { id: "amber", label: "Amber", primary: "#ffad00", secondary: "#325bff" },
  { id: "coral", label: "Coral", primary: "#ff6048", secondary: "#00c9bb" },
  { id: "crimson", label: "Crimson", primary: "#e60053", secondary: "#3ddd9c" },
  {
    id: "tangerine",
    label: "Tangerine",
    primary: "#ff5400",
    secondary: "#008bff",
  },
  { id: "lime", label: "Lime", primary: "#a3e600", secondary: "#bf4dff" },
  { id: "mint", label: "Mint", primary: "#36e5a2", secondary: "#ff549b" },
  { id: "teal", label: "Teal", primary: "#00a999", secondary: "#ff7552" },
  {
    id: "turquoise",
    label: "Turquoise",
    primary: "#00e0c4",
    secondary: "#ff548f",
  },
  { id: "sky", label: "Sky", primary: "#00a6ff", secondary: "#ffae30" },
  { id: "indigo", label: "Indigo", primary: "#533bff", secondary: "#ffc52b" },
  {
    id: "lavender",
    label: "Lavender",
    primary: "#ba8cff",
    secondary: "#c8ee4d",
  },
  { id: "magenta", label: "Magenta", primary: "#de00e8", secondary: "#56e51c" },
];

export const ACCENT_BRIGHTNESSES = [
  { id: "natural", label: "Natural" },
  { id: "bright", label: "Bright" },
  { id: "neon", label: "Neon" },
];

export const BACKGROUND_BRIGHTNESSES = [
  { id: "darkest", label: "Darkest", dark: -0.6, light: -0.12 },
  { id: "darker", label: "Darker", dark: -0.3, light: -0.06 },
  { id: "default", label: "Default", dark: 0, light: 0 },
  { id: "brighter", label: "Brighter", dark: 0.06, light: 0.35 },
  { id: "brightest", label: "Brightest", dark: 0.12, light: 0.65 },
];

export const ACCENT_SATURATIONS = [
  { id: "muted", label: "Muted", factor: 0.6 },
  { id: "balanced", label: "Balanced", factor: 1 },
  { id: "vivid", label: "Vivid", factor: 1.35 },
  { id: "bold", label: "Bold", factor: 1.7 },
  { id: "electric", label: "Electric", factor: 2.2 },
];

function rgb(hex) {
  return [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
}

function hex(channels) {
  return `#${channels
    .map((value) => Math.round(value).toString(16).padStart(2, "0"))
    .join("")}`;
}

function mix(a, b, amount) {
  return a.map((value, index) => value + (b[index] - value) * amount);
}

/** Shared by CSS surfaces, theme previews, and readable accent text. */
export function getBackgroundBrightness(mode, brightness = "default") {
  const amount =
    BACKGROUND_BRIGHTNESSES.find(({ id }) => id === brightness)?.[mode] ?? 0;
  return {
    target: amount > 0 ? "#ffffff" : "#000000",
    strength: Math.abs(amount),
  };
}

export function getBackgroundColor(color, mode, brightness = "default") {
  const { target, strength } = getBackgroundBrightness(mode, brightness);
  return hex(mix(rgb(color), rgb(target), strength));
}

function luminance(channels) {
  return channels
    .map((value) => value / 255)
    .map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    )
    .reduce(
      (sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index],
      0,
    );
}

function contrast(a, b) {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function saturate(
  color,
  factor,
  dark,
  brightness,
  enforceSaturationFloor = true,
) {
  const channels = color.map((value) => value / 255);
  const max = Math.max(...channels);
  const min = Math.min(...channels);
  const delta = max - min;
  // Neutral themes must stay neutral at every setting.
  if (delta < 0.001) return color;
  const lightness = (max + min) / 2;
  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  const saturationLimit =
    factor < 1
      ? 0.35
      : factor === 1
        ? 0.7
        : factor < 1.5
          ? 0.88
          : factor < 2
            ? 0.96
            : 1;
  const hue =
    (max === channels[0]
      ? (channels[1] - channels[2]) / delta +
        (channels[1] < channels[2] ? 6 : 0)
      : max === channels[1]
        ? (channels[2] - channels[0]) / delta + 2
        : (channels[0] - channels[1]) / delta + 4) / 6;
  const intensity = Math.min(1, Math.max(0, (factor - 1) / 1.2));
  let level = lightness + ((dark ? 0.56 : 0.48) - lightness) * intensity;
  if (brightness === "bright") {
    level += ((dark ? 0.6 : 0.5) - level) * 0.65;
  } else if (brightness === "neon") {
    level += (0.65 - level) * 0.9;
  }
  const chroma =
    (1 - Math.abs(2 * level - 1)) *
    Math.max(
      enforceSaturationFloor ? saturationLimit - 0.15 : 0,
      Math.min(saturationLimit, saturation * factor),
    );
  const x = chroma * (1 - Math.abs(((hue * 6) % 2) - 1));
  const offset = level - chroma / 2;
  const sectors = [
    [chroma, x, 0],
    [x, chroma, 0],
    [0, chroma, x],
    [0, x, chroma],
    [x, 0, chroma],
    [chroma, 0, x],
  ];
  return sectors[Math.min(5, Math.floor(hue * 6))].map((value) =>
    Math.round((value + offset) * 255),
  );
}

function readableInk(color, background) {
  const endpoint = onColor(background);
  for (let step = 0; step <= 100; step++) {
    const candidate = rgb(hex(mix(color, endpoint, step / 100)));
    if (contrast(candidate, background) >= 4.6) return candidate;
  }
  return endpoint;
}

function onColor(color) {
  return contrast([255, 255, 255], color) >= contrast([0, 0, 0], color)
    ? [255, 255, 255]
    : [0, 0, 0];
}

/** Bright fills retain their chroma; readable text is calculated separately. */
export function getThemeAccents(
  theme,
  mode,
  saturation = "vivid",
  accentColor = "theme",
  brightness = "bright",
  backgroundBrightness = "default",
  overrides = {},
) {
  const dark = mode === "dark";
  const preview = theme.previews[mode];
  const panel = rgb(
    overrides.panel ??
      getBackgroundColor(preview[1], mode, backgroundBrightness),
  );
  const factor =
    ACCENT_SATURATIONS.find(({ id }) => id === saturation)?.factor ?? 1.35;
  const preset = ACCENT_COLORS.find(({ id }) => id === accentColor);
  // Calm palette accents are deliberately desaturated. Keep their natural,
  // balanced values faithful to the palette instead of applying the vivid
  // themes' saturation floor. Named accent overrides retain their usual look.
  const enforceSaturationFloor =
    theme.group !== "calm" || Boolean(preset?.primary);
  const accent = overrides.accent
    ? rgb(overrides.accent)
    : saturate(
        rgb(preset?.primary ?? preview[2]),
        factor,
        dark,
        brightness,
        enforceSaturationFloor,
      );
  const secondary = overrides.secondary
    ? rgb(overrides.secondary)
    : saturate(
        rgb(preset?.secondary ?? preview[3]),
        factor,
        dark,
        brightness,
        enforceSaturationFloor,
      );
  const text = onColor(accent);
  const hover = rgb(
    hex(mix(accent, text[0] === 255 ? [0, 0, 0] : [255, 255, 255], 0.12)),
  );
  const ink = readableInk(accent, mix(panel, accent, 0.24));
  const secondaryInk = readableInk(secondary, panel);
  const status = {};
  for (const [name, base] of Object.entries({
    danger: "#ff354e",
    warning: "#ff9800",
    success: "#11d57c",
    info: "#1c86ff",
  })) {
    const color = overrides[name]
      ? rgb(overrides[name])
      : saturate(rgb(base), factor, dark, brightness);
    status[name] = {
      color: hex(color),
      ink: hex(readableInk(color, mix(panel, color, 0.24))),
      onColor: hex(onColor(color)),
    };
  }
  return {
    accent: hex(accent),
    hover: hex(hover),
    secondary: hex(secondary),
    ink: hex(ink),
    secondaryInk: hex(secondaryInk),
    onAccent: hex(text),
    status,
  };
}

/** Accept only color values that are safe for both CSS and native color inputs. */
export function normalizeHexColor(value) {
  if (typeof value !== "string") return null;
  const hexValue = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(hexValue)) return hexValue;
  if (/^#[0-9a-f]{3}$/.test(hexValue)) {
    return `#${hexValue
      .slice(1)
      .split("")
      .map((digit) => digit + digit)
      .join("")}`;
  }
  return null;
}

export function mixColors(first, second, amount) {
  return hex(mix(rgb(first), rgb(second), amount));
}

export function getContrastRatio(first, second) {
  if (!normalizeHexColor(first) || !normalizeHexColor(second)) return 0;
  return contrast(
    rgb(normalizeHexColor(first)),
    rgb(normalizeHexColor(second)),
  );
}

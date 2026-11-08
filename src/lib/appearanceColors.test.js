import { expect, it } from "vitest";
import { APPEARANCE_THEMES } from "./appearance";
import {
  ACCENT_SATURATIONS,
  ACCENT_COLORS,
  ACCENT_BRIGHTNESSES,
  BACKGROUND_BRIGHTNESSES,
  getBackgroundColor,
  getThemeAccents,
} from "./appearanceColors";

function channels(hex) {
  return [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
}

function luminance(color) {
  return color
    .map((value) => value / 255)
    .map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    )
    .reduce(
      (sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index],
      0,
    );
}

function ratio(a, b) {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

it("makes background brightness levels ordered and keeps default palette colors", () => {
  for (const theme of APPEARANCE_THEMES)
    for (const mode of ["dark", "light"]) {
      const original = theme.previews[mode][0];
      expect(getBackgroundColor(original, mode)).toBe(original);
      const levels = BACKGROUND_BRIGHTNESSES.map(({ id }) =>
        luminance(channels(getBackgroundColor(original, mode, id))),
      );
      expect(new Set(levels).size).toBe(5);
      expect(levels).toEqual([...levels].sort((a, b) => a - b));
    }
});

it.each(BACKGROUND_BRIGHTNESSES)(
  "keeps accent and status text readable on $label backgrounds without changing accent fills",
  ({ id }) => {
    for (const theme of APPEARANCE_THEMES)
      for (const mode of ["dark", "light"]) {
        const original = getThemeAccents(theme, mode, "vivid", "orange");
        const colors = getThemeAccents(
          theme,
          mode,
          "vivid",
          "orange",
          "bright",
          id,
        );
        const panel = channels(
          getBackgroundColor(theme.previews[mode][1], mode, id),
        );
        const selected = panel.map(
          (value, index) =>
            value * 0.76 + channels(colors.accent)[index] * 0.24,
        );
        expect(colors.accent).toBe(original.accent);
        expect(colors.onAccent).toBe(original.onAccent);
        expect(ratio(channels(colors.ink), selected)).toBeGreaterThanOrEqual(
          4.5,
        );
        expect(
          ratio(channels(colors.secondaryInk), panel),
        ).toBeGreaterThanOrEqual(4.5);
        for (const status of Object.values(colors.status)) {
          const tint = panel.map(
            (value, index) =>
              value * 0.76 + channels(status.color)[index] * 0.24,
          );
          expect(ratio(channels(status.ink), tint)).toBeGreaterThanOrEqual(4.5);
        }
      }
  },
);

it.each(ACCENT_SATURATIONS)(
  "keeps accent text readable at $label saturation",
  ({ id }) => {
    for (const theme of APPEARANCE_THEMES)
      for (const mode of ["dark", "light"]) {
        const colors = getThemeAccents(theme, mode, id);
        const accent = channels(colors.accent);
        const panel = channels(theme.previews[mode][1]);
        const selected = panel.map(
          (value, index) => value * 0.76 + accent[index] * 0.24,
        );
        const accentText = channels(colors.ink);
        const secondaryText = channels(colors.secondaryInk);
        const context = `${theme.id}/${mode}/${id}`;
        expect(ratio(accentText, selected), context).toBeGreaterThanOrEqual(
          4.5,
        );
        expect(ratio(secondaryText, panel), context).toBeGreaterThanOrEqual(
          4.5,
        );
        expect(
          ratio(channels(colors.onAccent), accent),
          context,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          ratio(channels(colors.onAccent), channels(colors.hover)),
          context,
        ).toBeGreaterThanOrEqual(4.5);
      }
  },
);

it("keeps monochrome accents neutral at every saturation level", () => {
  for (const theme of APPEARANCE_THEMES.filter(
    ({ group }) => group === "monochrome",
  )) {
    for (const mode of ["dark", "light"]) {
      const balanced = getThemeAccents(theme, mode, "balanced");
      for (const { id } of ACCENT_SATURATIONS) {
        const colors = getThemeAccents(theme, mode, id);
        for (const name of [
          "accent",
          "hover",
          "secondary",
          "ink",
          "secondaryInk",
          "onAccent",
        ]) {
          const color = colors[name];
          expect(color).toBe(balanced[name]);
          expect(new Set(channels(color)).size).toBe(1);
        }
      }
    }
  }
});

it("makes all five saturation levels distinct for named colors on a black theme", () => {
  const theme = APPEARANCE_THEMES.find(({ id }) => id === "black");
  for (const { id } of ACCENT_COLORS.filter(({ id }) => id !== "theme")) {
    const values = ACCENT_SATURATIONS.map(
      ({ id: level }) =>
        getThemeAccents(theme, "dark", level, id, "bright").accent,
    );
    expect(new Set(values).size, id).toBe(5);
  }
});

it("updates the orange, red, blue, and green status colors with saturation and brightness", () => {
  const theme = APPEARANCE_THEMES.find(({ id }) => id === "black");
  const muted = getThemeAccents(theme, "dark", "muted");
  const electric = getThemeAccents(theme, "dark", "electric");
  const neon = getThemeAccents(theme, "dark", "electric", "theme", "neon");
  for (const name of ["warning", "danger", "info", "success"]) {
    expect(electric.status[name].color).not.toBe(muted.status[name].color);
    expect(neon.status[name].color).not.toBe(electric.status[name].color);
  }
});

it.each(ACCENT_COLORS)(
  "keeps $label accents readable at every brightness and saturation",
  ({ id }) => {
    for (const mode of ["dark", "light"]) {
      const theme = APPEARANCE_THEMES.find(
        ({ id }) => id === (mode === "dark" ? "black" : "white"),
      );
      const panel = channels(theme.previews[mode][1]);
      for (const { id: level } of ACCENT_SATURATIONS) {
        for (const { id: brightness } of ACCENT_BRIGHTNESSES) {
          const colors = getThemeAccents(theme, mode, level, id, brightness);
          const context = `${id}/${mode}/${level}/${brightness}`;
          const accent = channels(colors.accent);
          const selected = panel.map(
            (value, index) => value * 0.76 + accent[index] * 0.24,
          );
          expect(
            ratio(channels(colors.ink), selected),
            context,
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            ratio(channels(colors.onAccent), accent),
            context,
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            ratio(channels(colors.onAccent), channels(colors.hover)),
            context,
          ).toBeGreaterThanOrEqual(4.5);
          for (const color of Object.values(colors.status)) {
            const status = channels(color.color);
            const background = panel.map(
              (value, index) => value * 0.76 + status[index] * 0.24,
            );
            expect(
              ratio(channels(color.ink), background),
              context,
            ).toBeGreaterThanOrEqual(4.5);
            expect(
              ratio(channels(color.onColor), status),
              context,
            ).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    }
  },
);

it("makes colored accents more vivid and uses Vivid for unknown levels", () => {
  const theme = APPEARANCE_THEMES.find(({ id }) => id === "aurora");
  const muted = channels(getThemeAccents(theme, "dark", "muted").accent);
  const electric = channels(getThemeAccents(theme, "dark", "electric").accent);
  expect(Math.max(...electric) - Math.min(...electric)).toBeGreaterThan(
    Math.max(...muted) - Math.min(...muted),
  );
  expect(getThemeAccents(theme, "dark", "invalid")).toEqual(
    getThemeAccents(theme, "dark", "vivid"),
  );
});

it("preserves calm palette colors at natural brightness and reduces them in Muted", () => {
  for (const theme of APPEARANCE_THEMES.filter(
    ({ group }) => group === "calm",
  )) {
    for (const mode of ["dark", "light"]) {
      const balanced = getThemeAccents(
        theme,
        mode,
        "balanced",
        "theme",
        "natural",
      );
      expect(balanced.accent).toBe(theme.previews[mode][2]);
      expect(balanced.secondary).toBe(theme.previews[mode][3]);
      const muted = getThemeAccents(theme, mode, "muted", "theme", "natural");
      for (const name of ["accent", "secondary"]) {
        const before = channels(balanced[name]);
        const after = channels(muted[name]);
        expect(Math.max(...after) - Math.min(...after)).toBeLessThan(
          Math.max(...before) - Math.min(...before),
        );
      }
    }
  }
});

it("allows tuning calm accents while preserving named accent and status behavior", () => {
  const graphite = APPEARANCE_THEMES.find(({ id }) => id === "graphite");
  for (const theme of APPEARANCE_THEMES.filter(
    ({ group }) => group === "calm",
  )) {
    for (const mode of ["dark", "light"]) {
      const balanced = getThemeAccents(
        theme,
        mode,
        "balanced",
        "theme",
        "natural",
      );
      const bright = getThemeAccents(
        theme,
        mode,
        "balanced",
        "theme",
        "bright",
      );
      const vivid = getThemeAccents(theme, mode, "vivid", "theme", "natural");
      expect(bright.accent).not.toBe(balanced.accent);
      expect(vivid.accent).not.toBe(balanced.accent);
      const named = getThemeAccents(
        theme,
        mode,
        "balanced",
        "orange",
        "natural",
      );
      const reference = getThemeAccents(
        graphite,
        mode,
        "balanced",
        "orange",
        "natural",
      );
      expect(named.accent).toBe(reference.accent);
      expect(named.secondary).toBe(reference.secondary);
      for (const name of ["warning", "danger", "info", "success"]) {
        expect(balanced.status[name].color).toBe(reference.status[name].color);
        expect(
          ratio(
            channels(balanced.status[name].onColor),
            channels(balanced.status[name].color),
          ),
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

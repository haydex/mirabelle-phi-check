import { describe, expect, it } from "vitest";
import {
  APPEARANCE_THEMES,
  CUSTOM_COLOR_FIELDS,
  getAppearanceColors,
  getContrastRatio,
  getThemePreferences,
  normalizeHexColor,
} from "./appearance";

describe("custom interface colors", () => {
  it("accepts only complete hexadecimal colors", () => {
    expect(normalizeHexColor(" #aBc ")).toBe("#aabbcc");
    expect(normalizeHexColor("#A0B1C2")).toBe("#a0b1c2");
    for (const value of [null, {}, "red", "#abcd", "#12345", "url(x)"]) {
      expect(normalizeHexColor(value)).toBeNull();
    }
    expect(getContrastRatio("#fff", "#000")).toBe(21);
    expect(getContrastRatio("bad", "#000000")).toBe(0);
  });

  it("provides usable native color-input values for every preset and mode", () => {
    for (const theme of APPEARANCE_THEMES) {
      for (const resolvedTheme of ["light", "dark"]) {
        for (const contrast of ["low", "standard", "high"]) {
          const colors = getAppearanceColors({
            palette: theme.id,
            resolvedTheme,
            contrast,
          });
          for (const { id } of CUSTOM_COLOR_FIELDS) {
            expect(colors[id], `${theme.id}/${resolvedTheme}/${id}`).toMatch(
              /^#[0-9a-f]{6}$/,
            );
          }
        }
      }
    }
  });

  it.each(["quiet-sage", "soft-blue", "night-slate"])(
    "keeps text readable in both display modes of %s",
    (palette) => {
      const preferences = getThemePreferences(palette);
      for (const resolvedTheme of ["light", "dark"]) {
        const colors = getAppearanceColors({ ...preferences, resolvedTheme });
        expect(getContrastRatio(colors.text, colors.panel)).toBeGreaterThan(7);
        expect(
          getContrastRatio(colors.text, colors.background),
        ).toBeGreaterThan(7);
        expect(getContrastRatio(colors.muted, colors.panel)).toBeGreaterThan(
          4.5,
        );
      }
    },
  );

  it("preserves chosen custom colors through palette adjustments", () => {
    const customColors = {
      panel: "#123456",
      raised: "#234567",
      header: "#345678",
      text: "#fefefe",
      border: "#abcdef",
      accent: "#fa6600",
      success: "#65aa99",
    };
    for (const resolvedTheme of ["light", "dark"]) {
      expect(
        getAppearanceColors({
          palette: "graphite",
          resolvedTheme,
          contrast: "high",
          brightness: "neon",
          saturation: "electric",
          backgroundBrightness: "brightest",
          customColors,
        }),
      ).toMatchObject(customColors);
    }
  });

  it("matches the approved calm background and accent colors", () => {
    expect(
      getAppearanceColors({
        ...getThemePreferences("quiet-sage"),
        resolvedTheme: "light",
      }),
    ).toMatchObject({ background: "#f2f5f1", panel: "#fcfdfb" });
    expect(
      getAppearanceColors({
        ...getThemePreferences("soft-blue"),
        resolvedTheme: "light",
      }),
    ).toMatchObject({ background: "#eff4f8", panel: "#f9fcff" });
    expect(
      getAppearanceColors({
        ...getThemePreferences("night-slate"),
        resolvedTheme: "dark",
      }),
    ).toMatchObject({ background: "#161d26", panel: "#202a35" });
  });
});

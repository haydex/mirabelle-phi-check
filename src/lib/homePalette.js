import { useSyncExternalStore } from "react";

import {
  getAppearance,
  getAppearanceColors,
  getContrastRatio,
  subscribeAppearance,
} from "@/lib/appearance";

function readableOn(color) {
  return getContrastRatio(color, "#ffffff") > getContrastRatio(color, "#000000")
    ? "#ffffff"
    : "#000000";
}

/* The homepage palette, shared by the page and the header above it so the two
   read as one surface. Dark mode keeps the anatomy stage's own studio palette;
   light mode follows the chosen theme. Explicit custom colors still apply. */
export function useHomePalette() {
  const appearance = useSyncExternalStore(
    subscribeAppearance,
    getAppearance,
    getAppearance,
  );
  const custom =
    appearance.resolvedTheme === "light"
      ? getAppearanceColors(appearance)
      : appearance.customColors;
  const background = custom.background ?? "#11161b";
  const accent = custom.accent ?? "#2f6fe4";
  const lightBackground =
    getContrastRatio(background, "#000000") >
    getContrastRatio(background, "#ffffff");

  return {
    lightBackground,
    style: {
      "--home-bg": background,
      "--home-surface": custom.panel ?? "#1b232b",
      "--home-text": custom.text ?? (lightBackground ? "#18222c" : "#f2f5f8"),
      "--home-muted": custom.muted ?? (lightBackground ? "#53616e" : "#a8b6c2"),
      "--home-accent": accent,
      "--home-on-accent": readableOn(accent),
      "--home-border": custom.border ?? "#35424d",
      "--home-secondary": custom.secondary ?? "#77dce4",
      // Light themes always resolve a header tint; only a color the curator
      // picked themselves may set the header apart from the page.
      "--home-header": appearance.customColors.header ?? background,
    },
  };
}

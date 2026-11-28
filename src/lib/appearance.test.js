import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APPEARANCE_PALETTES,
  APPEARANCE_STORAGE_KEY,
  createAppearanceStore,
  getThemePreferences,
  getAppearanceColors,
  getContrastRatio,
} from "./appearance";

const stores = [];

function setup({ dark = false, saved = null, blockedStorage = false } = {}) {
  const mediaListeners = new Set();
  const windowListeners = new Map();
  const mediaQuery = {
    matches: dark,
    addEventListener: vi.fn((event, listener) => mediaListeners.add(listener)),
    removeEventListener: vi.fn((event, listener) =>
      mediaListeners.delete(listener),
    ),
  };
  const storage = {
    getItem: vi.fn(() => saved),
    setItem: vi.fn(),
  };
  const targetWindow = {
    matchMedia: vi.fn(() => mediaQuery),
    addEventListener: vi.fn((event, listener) =>
      windowListeners.set(event, listener),
    ),
    removeEventListener: vi.fn((event) => windowListeners.delete(event)),
    get localStorage() {
      if (blockedStorage) throw new Error("Storage disabled");
      return storage;
    },
  };
  const root = document.createElement("html");
  const store = createAppearanceStore({ targetWindow, root });
  stores.push(store);
  return {
    store,
    root,
    storage,
    mediaQuery,
    targetWindow,
    changeSystem(darkMode) {
      mediaQuery.matches = darkMode;
      mediaListeners.forEach((listener) => listener({ matches: darkMode }));
    },
    changeStorage(newValue, key = APPEARANCE_STORAGE_KEY) {
      windowListeners.get("storage")?.({ key, newValue });
    },
  };
}

afterEach(() => stores.splice(0).forEach((store) => store.destroy()));

describe("appearance preferences", () => {
  it("validates custom colors and restores saved style preferences before rendering", () => {
    const { store, root, storage } = setup({
      saved: JSON.stringify({
        mode: "light",
        customColors: {
          background: "#abc",
          panel: "#123456",
          text: "var(--unsafe)",
          accent: "red; background:url(example)",
          unknown: "#ffffff",
        },
        font: "humanist",
        corners: "round",
        motion: "reduced",
      }),
    });
    store.initialize();
    expect(root.style.getPropertyValue("--ui-bg")).toBe("#aabbcc");
    expect(root.style.getPropertyValue("--ui-panel")).toBe("#123456");
    expect(root.style.getPropertyValue("--ui-text")).toBe("");
    expect(store.getSnapshot().customColors).toEqual({
      background: "#aabbcc",
      panel: "#123456",
    });
    expect(root.dataset).toMatchObject({
      font: "humanist",
      corners: "round",
      motion: "reduced",
    });
    store.setAppearance({ font: "mono", corners: "square", motion: "full" });
    expect(JSON.parse(storage.setItem.mock.lastCall[1])).toMatchObject({
      font: "mono",
      corners: "square",
      motion: "full",
      customColors: { background: "#aabbcc", panel: "#123456" },
    });
    store.setAppearance({ font: "bad", corners: "bad", motion: "bad" });
    expect(root.dataset).toMatchObject({
      font: "system",
      corners: "soft",
      motion: "system",
    });
  });

  it("synchronizes custom colors across tabs and removes stale overrides on reset", () => {
    const { store, root, changeStorage } = setup();
    store.initialize();
    const originalAccent = root.style.getPropertyValue("--ui-accent");
    changeStorage(
      JSON.stringify({
        customColors: {
          background: "#242424",
          header: "#112233",
          accent: "#ff77aa",
          warning: "#eebb00",
        },
      }),
    );
    expect(root.style.getPropertyValue("--ui-header-bg")).toBe("#112233");
    expect(root.style.getPropertyValue("--ui-accent")).toBe("#ff77aa");
    expect(root.style.getPropertyValue("--ui-warning")).toBe("#eebb00");
    store.setAppearance({ customColors: {} });
    expect(root.style.getPropertyValue("--ui-bg")).toBe("");
    expect(root.style.getPropertyValue("--ui-header-bg")).toBe("");
    expect(root.style.getPropertyValue("--ui-accent")).toBe(originalAccent);
    expect(root.style.getPropertyValue("--ui-warning")).not.toBe("#eebb00");
    store.setAppearance({ customColors: { text: "#fedcba" } });
    changeStorage(null, null);
    expect(root.style.getPropertyValue("--ui-text")).toBe("");
    expect(store.getSnapshot().customColors).toEqual({});
  });

  it("keeps nested snapshots stable for equivalent custom colors", () => {
    const { store, changeStorage } = setup({
      saved: JSON.stringify({ customColors: { text: "#abc" } }),
    });
    store.initialize();
    const snapshot = store.getSnapshot();
    const listener = vi.fn();
    store.subscribe(listener);
    store.setAppearance({ customColors: { text: "#AABBCC" } });
    changeStorage(JSON.stringify({ customColors: { text: "#aabbcc" } }));
    expect(store.getSnapshot()).toBe(snapshot);
    expect(listener).not.toHaveBeenCalled();
  });

  it("adapts accent and status text to customized light and dark surfaces", () => {
    const { store, root } = setup();
    for (const mode of ["light", "dark"]) {
      for (const panel of ["#ffffff", "#000000"]) {
        store.setAppearance({
          mode,
          customColors: {
            panel,
            accent: "#888888",
            secondary: "#555555",
            danger: "#555555",
          },
        });
        const effective = getAppearanceColors(store.getSnapshot());
        expect(effective.panel).toBe(panel);
        expect(effective.accent).toBe("#888888");
        expect(
          getContrastRatio(
            root.style.getPropertyValue("--ui-on-accent"),
            effective.accent,
          ),
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          getContrastRatio(
            root.style.getPropertyValue("--ui-secondary-ink"),
            panel,
          ),
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          getContrastRatio(
            root.style.getPropertyValue("--ui-on-danger"),
            effective.danger,
          ),
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("applies calm preset presentation and resets all settings on request", () => {
    const { store, root } = setup();
    store.setAppearance({
      font: "mono",
      corners: "round",
      size: "large",
      customColors: { panel: "#123456" },
      saturation: "electric",
      motion: "full",
    });
    store.setAppearance(getThemePreferences("quiet-sage"));
    expect(store.getSnapshot()).toMatchObject({
      palette: "quiet-sage",
      mode: "light",
      contrast: "standard",
      brightness: "natural",
      saturation: "balanced",
      motion: "reduced",
      shadows: "off",
      selectedButtons: "subtle",
      customColors: {},
      size: "large",
      font: "mono",
    });
    expect(root.style.getPropertyValue("--ui-panel")).toBe("");
    store.resetAppearance();
    expect(store.getSnapshot()).toMatchObject({
      palette: "graphite",
      mode: "system",
      font: "system",
      corners: "soft",
      motion: "system",
      size: "standard",
      customColors: {},
    });
  });

  it("restores background brightness, adapts it to display mode, and synchronizes it", () => {
    const { store, root, storage, changeStorage } = setup({
      saved: JSON.stringify({ mode: "dark", palette: "black" }),
    });
    store.initialize();
    expect(root.dataset.backgroundBrightness).toBe("default");
    expect(root.style.getPropertyValue("--ui-background-mix")).toBe("0%");
    const accent = root.style.getPropertyValue("--ui-accent");
    store.setAppearance({ backgroundBrightness: "brightest" });
    expect(root.dataset.backgroundBrightness).toBe("brightest");
    expect(root.style.getPropertyValue("--ui-background-tint")).toBe("#ffffff");
    expect(root.style.getPropertyValue("--ui-background-mix")).toBe("12%");
    expect(root.style.getPropertyValue("--ui-accent")).toBe(accent);
    expect(JSON.parse(storage.setItem.mock.lastCall[1])).toMatchObject({
      backgroundBrightness: "brightest",
      palette: "black",
      contrast: "low",
      selectedButtons: "bright",
      brightness: "bright",
      shadows: "off",
    });
    store.setAppearance({ mode: "light", palette: "ocean" });
    expect(root.dataset.backgroundBrightness).toBe("brightest");
    expect(root.style.getPropertyValue("--ui-background-mix")).toBe("65%");
    changeStorage(
      JSON.stringify({ mode: "dark", backgroundBrightness: "darkest" }),
    );
    expect(root.dataset.backgroundBrightness).toBe("darkest");
    expect(root.style.getPropertyValue("--ui-background-tint")).toBe("#000000");
    expect(root.style.getPropertyValue("--ui-background-mix")).toBe("60%");
    store.setAppearance({ backgroundBrightness: "invalid" });
    expect(root.dataset.backgroundBrightness).toBe("default");
    expect(root.style.getPropertyValue("--ui-background-mix")).toBe("0%");
    const restored = setup({
      saved: JSON.stringify({ backgroundBrightness: "darker" }),
    });
    restored.store.initialize();
    expect(restored.root.dataset.backgroundBrightness).toBe("darker");
  });

  it("defaults to bright selected buttons and saves and synchronizes their style independently", () => {
    const { store, root, storage, changeStorage } = setup({
      saved: JSON.stringify({ mode: "dark", palette: "black" }),
    });
    store.initialize();
    expect(root.dataset.selectedButtons).toBe("bright");
    const accent = root.style.getPropertyValue("--ui-accent");
    const listener = vi.fn();
    store.subscribe(listener);
    store.setAppearance({ selectedButtons: "subtle" });
    expect(root.dataset.selectedButtons).toBe("subtle");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.setItem.mock.lastCall[1])).toMatchObject({
      selectedButtons: "subtle",
      mode: "dark",
      palette: "black",
      contrast: "low",
      shadows: "off",
    });
    expect(root.style.getPropertyValue("--ui-accent")).toBe(accent);
    changeStorage(
      JSON.stringify({ ...store.getSnapshot(), selectedButtons: "bright" }),
    );
    expect(root.dataset.selectedButtons).toBe("bright");
    store.setAppearance({ selectedButtons: "invalid" });
    expect(store.getSnapshot().selectedButtons).toBe("bright");
  });

  it("defaults to flat controls and restores, saves, and synchronizes shadows", () => {
    const { store, root, storage, changeStorage } = setup({
      saved: JSON.stringify({ mode: "dark", palette: "black" }),
    });
    store.initialize();
    expect(root.dataset.shadows).toBe("off");
    const listener = vi.fn();
    store.subscribe(listener);
    store.setAppearance({ shadows: "on" });
    expect(root.dataset.shadows).toBe("on");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.setItem.mock.lastCall[1]).shadows).toBe("on");
    store.setAppearance({
      mode: "light",
      palette: "aurora",
      accentColor: "orange",
    });
    expect(root.dataset.shadows).toBe("on");
    changeStorage(JSON.stringify({ shadows: "off" }));
    expect(root.dataset.shadows).toBe("off");
    store.setAppearance({ shadows: "invalid" });
    expect(store.getSnapshot().shadows).toBe("off");
  });

  it("applies a bright named accent on a monochrome theme and persists it", () => {
    const preferences = {
      mode: "dark",
      palette: "black",
      size: "standard",
      contrast: "low",
      saturation: "muted",
      accentColor: "orange",
      brightness: "bright",
      shadows: "off",
      selectedButtons: "bright",
      backgroundBrightness: "default",
      customColors: {},
      font: "system",
      corners: "soft",
      motion: "system",
    };
    const { store, root, storage, changeStorage } = setup({
      saved: JSON.stringify(preferences),
    });
    store.initialize();
    const muted = root.style.getPropertyValue("--ui-accent");
    const warning = root.style.getPropertyValue("--ui-warning");
    store.setAppearance({ saturation: "electric", brightness: "neon" });
    expect(root.dataset.palette).toBe("black");
    expect(root.style.getPropertyValue("--ui-accent")).not.toBe(muted);
    expect(root.style.getPropertyValue("--ui-warning")).not.toBe(warning);
    expect(root.style.getPropertyValue("--ui-accent-ink")).toMatch(
      /^#[\da-f]{6}$/,
    );
    expect(JSON.parse(storage.setItem.mock.lastCall[1])).toMatchObject({
      accentColor: "orange",
      brightness: "neon",
      saturation: "electric",
    });
    changeStorage(JSON.stringify(preferences));
    expect(root.style.getPropertyValue("--ui-accent")).toBe(muted);
    store.setAppearance({ accentColor: "invalid", brightness: "invalid" });
    expect(root.dataset.accentColor).toBe("theme");
    expect(root.dataset.brightness).toBe("bright");
  });

  it("restores saturation, applies accent colors, and synchronizes changes", () => {
    const preferences = {
      mode: "dark",
      palette: "aurora",
      size: "large",
      contrast: "low",
      saturation: "muted",
      accentColor: "theme",
      brightness: "bright",
      shadows: "off",
      selectedButtons: "bright",
      backgroundBrightness: "default",
      customColors: {},
      font: "system",
      corners: "soft",
      motion: "system",
      viewportBackground: "black",
      layout: "standard",
    };
    const { store, root, storage, changeStorage } = setup({
      saved: JSON.stringify(preferences),
    });
    store.initialize();
    expect(root.dataset.saturation).toBe("muted");
    const muted = root.style.getPropertyValue("--ui-accent");
    const listener = vi.fn();
    store.subscribe(listener);
    store.setAppearance({ saturation: "electric" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(root.style.getPropertyValue("--ui-accent")).not.toBe(muted);
    expect(JSON.parse(storage.setItem.mock.lastCall[1])).toEqual({
      ...preferences,
      saturation: "electric",
    });
    store.setAppearance({ mode: "light", palette: "cherry", contrast: "high" });
    expect(root.dataset.saturation).toBe("electric");
    changeStorage(JSON.stringify(preferences));
    expect(root.style.getPropertyValue("--ui-accent")).toBe(muted);
    store.setAppearance({ saturation: "invalid" });
    expect(root.dataset.saturation).toBe("vivid");
  });

  it("retains low contrast for legacy preferences and rejects invalid levels", () => {
    const { store, root } = setup({
      saved: JSON.stringify({ mode: "dark", palette: "ocean" }),
    });
    store.initialize();
    expect(root.dataset.contrast).toBe("low");
    store.setAppearance({ contrast: "invalid" });
    expect(store.getSnapshot().contrast).toBe("low");
  });

  it("restores contrast, persists changes, and synchronizes other tabs", () => {
    const preferences = {
      mode: "light",
      palette: "ocean",
      size: "large",
      contrast: "standard",
      saturation: "vivid",
      accentColor: "theme",
      brightness: "bright",
      shadows: "off",
      selectedButtons: "bright",
      backgroundBrightness: "default",
      customColors: {},
      font: "system",
      corners: "soft",
      motion: "system",
      viewportBackground: "black",
      layout: "standard",
    };
    const { store, root, storage, changeStorage } = setup({
      saved: JSON.stringify(preferences),
    });
    store.initialize();
    expect(root.dataset.contrast).toBe("standard");
    const listener = vi.fn();
    store.subscribe(listener);
    store.setAppearance({ contrast: "high" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(root.dataset.contrast).toBe("high");
    expect(JSON.parse(storage.setItem.mock.lastCall[1])).toEqual({
      ...preferences,
      contrast: "high",
      saturation: "vivid",
      accentColor: "theme",
      brightness: "bright",
      shadows: "off",
      selectedButtons: "bright",
      backgroundBrightness: "default",
      customColors: {},
      font: "system",
      corners: "soft",
      motion: "system",
    });
    store.setAppearance({ palette: "sand", mode: "dark" });
    expect(root.dataset.contrast).toBe("high");
    changeStorage(JSON.stringify({ ...preferences, contrast: "low" }));
    expect(root.dataset.contrast).toBe("low");
    expect(store.getSnapshot()).toMatchObject({
      ...preferences,
      contrast: "low",
      saturation: "vivid",
      accentColor: "theme",
      brightness: "bright",
      shadows: "off",
      selectedButtons: "bright",
      backgroundBrightness: "default",
      customColors: {},
      font: "system",
      corners: "soft",
      motion: "system",
    });
  });

  it("restores legacy preferences and saves a manual size independently of the theme", () => {
    const { store, root, storage } = setup({
      saved: '{"mode":"light","palette":"ocean"}',
    });
    store.initialize();
    expect(root.dataset.uiSize).toBe("standard");
    store.setAppearance({ size: "extra-large" });
    expect(root.dataset.uiSize).toBe("extra-large");
    expect(store.getSnapshot()).toEqual({
      mode: "light",
      palette: "ocean",
      size: "extra-large",
      contrast: "low",
      saturation: "vivid",
      accentColor: "theme",
      brightness: "bright",
      shadows: "off",
      selectedButtons: "bright",
      backgroundBrightness: "default",
      customColors: {},
      font: "system",
      corners: "soft",
      motion: "system",
      viewportBackground: "black",
      layout: "standard",
      resolvedTheme: "light",
    });
    expect(JSON.parse(storage.setItem.mock.lastCall[1]).size).toBe(
      "extra-large",
    );
    store.setAppearance({ palette: "sand" });
    expect(root.dataset.uiSize).toBe("extra-large");
    store.setAppearance({ size: "invalid" });
    expect(root.dataset.uiSize).toBe("standard");
  });
  it("starts in system mode and sets the root theme before React renders", () => {
    const { store, root, mediaQuery, targetWindow } = setup({ dark: true });
    store.initialize();
    store.initialize();
    expect(store.getSnapshot()).toEqual({
      mode: "system",
      palette: "graphite",
      size: "standard",
      contrast: "low",
      saturation: "vivid",
      accentColor: "theme",
      brightness: "bright",
      shadows: "off",
      selectedButtons: "bright",
      backgroundBrightness: "default",
      customColors: {},
      font: "system",
      corners: "soft",
      motion: "system",
      viewportBackground: "black",
      layout: "standard",
      resolvedTheme: "dark",
    });
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.themeMode).toBe("system");
    expect(root.dataset.palette).toBe("graphite");
    expect(root.classList.contains("dark")).toBe(true);
    expect(mediaQuery.addEventListener).toHaveBeenCalledTimes(1);
    expect(targetWindow.addEventListener).toHaveBeenCalledTimes(1);
  });

  it("restores saved light mode and palette independently of a dark OS", () => {
    const { store, root } = setup({
      dark: true,
      saved: JSON.stringify({ mode: "light", palette: "ocean" }),
    });
    store.initialize();
    expect(root.dataset.theme).toBe("light");
    expect(root.dataset.palette).toBe("ocean");
    expect(root.classList.contains("dark")).toBe(false);
  });

  it.each(APPEARANCE_PALETTES)(
    "restores and persists the %s palette without resetting the mode",
    (palette) => {
      const { store, root, storage } = setup({
        saved: JSON.stringify({ mode: "dark", palette }),
      });
      store.initialize();
      expect(root.dataset.palette).toBe(palette);
      expect(root.dataset.theme).toBe("dark");
      store.setAppearance({ mode: "light" });
      expect(storage.setItem).toHaveBeenLastCalledWith(
        APPEARANCE_STORAGE_KEY,
        JSON.stringify({
          mode: "light",
          palette,
          size: "standard",
          contrast: "low",
          saturation: "vivid",
          accentColor: "theme",
          brightness: "bright",
          shadows: "off",
          selectedButtons: "bright",
          backgroundBrightness: "default",
          customColors: {},
          font: "system",
          corners: "soft",
          motion: "system",
          viewportBackground: "black",
          layout: "standard",
        }),
      );
    },
  );

  it("tracks OS changes only in system mode and picks up the current OS on return", () => {
    const { store, root, changeSystem } = setup();
    store.initialize();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    changeSystem(true);
    expect(root.dataset.theme).toBe("dark");
    expect(listener).toHaveBeenCalledTimes(1);
    store.setAppearance({ mode: "light" });
    changeSystem(false);
    changeSystem(true);
    expect(root.dataset.theme).toBe("light");
    expect(listener).toHaveBeenCalledTimes(2);
    store.setAppearance({ mode: "system" });
    expect(root.dataset.theme).toBe("dark");
    unsubscribe();
    changeSystem(false);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("preserves the mode when changing palette and saves only preferences", () => {
    const { store, storage, root } = setup();
    store.setAppearance({ mode: "dark" });
    store.setAppearance({ palette: "sand" });
    expect(storage.setItem).toHaveBeenLastCalledWith(
      APPEARANCE_STORAGE_KEY,
      JSON.stringify({
        mode: "dark",
        palette: "sand",
        size: "standard",
        contrast: "low",
        saturation: "vivid",
        accentColor: "theme",
        brightness: "bright",
        shadows: "off",
        selectedButtons: "bright",
        backgroundBrightness: "default",
        customColors: {},
        font: "system",
        corners: "soft",
        motion: "system",
        viewportBackground: "black",
        layout: "standard",
      }),
    );
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.palette).toBe("sand");
  });

  it.each([
    "invalid json",
    "null",
    JSON.stringify({ mode: "invalid", palette: "invalid" }),
  ])("uses safe defaults for malformed preferences: %s", (saved) => {
    const { store } = setup({ saved });
    store.initialize();
    expect(store.getSnapshot()).toEqual({
      mode: "system",
      palette: "graphite",
      size: "standard",
      contrast: "low",
      saturation: "vivid",
      accentColor: "theme",
      brightness: "bright",
      shadows: "off",
      selectedButtons: "bright",
      backgroundBrightness: "default",
      customColors: {},
      font: "system",
      corners: "soft",
      motion: "system",
      viewportBackground: "black",
      layout: "standard",
      resolvedTheme: "light",
    });
  });

  it("remains usable when browser storage is unavailable", () => {
    const { store, root } = setup({ blockedStorage: true });
    expect(() => store.initialize()).not.toThrow();
    expect(() =>
      store.setAppearance({ mode: "dark", palette: "violet" }),
    ).not.toThrow();
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.palette).toBe("violet");
  });

  it("synchronizes another tab and storage clear without writing back", () => {
    const { store, root, storage, changeStorage } = setup({ dark: true });
    store.initialize();
    changeStorage(JSON.stringify({ mode: "light", palette: "violet" }));
    expect(root.dataset.theme).toBe("light");
    expect(root.dataset.palette).toBe("violet");
    changeStorage(null, null);
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.palette).toBe("graphite");
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("keeps snapshots stable for unrelated storage and duplicate changes", () => {
    const { store, changeStorage, changeSystem } = setup();
    store.initialize();
    const snapshot = store.getSnapshot();
    const listener = vi.fn();
    store.subscribe(listener);
    changeStorage(JSON.stringify({ mode: "dark" }), "unrelated");
    changeSystem(false);
    expect(store.getSnapshot()).toBe(snapshot);
    expect(listener).not.toHaveBeenCalled();
  });

  it("removes browser listeners on teardown", () => {
    const { store, mediaQuery, targetWindow, changeSystem } = setup();
    store.initialize();
    const listener = vi.fn();
    store.subscribe(listener);
    store.destroy();
    changeSystem(true);
    expect(listener).not.toHaveBeenCalled();
    expect(mediaQuery.removeEventListener).toHaveBeenCalledTimes(1);
    expect(targetWindow.removeEventListener).toHaveBeenCalledWith(
      "storage",
      expect.any(Function),
    );
  });
});

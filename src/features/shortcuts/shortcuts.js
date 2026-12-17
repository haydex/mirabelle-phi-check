/**
 * Every keyboard shortcut in Mirabelle, in one place: what the key does, how it
 * is written on a button and in a tooltip, and where it is listed on the
 * shortcut sheet (press ?).
 *
 * `keys` is written the way react-hotkeys-hook reads it: alternatives split by
 * commas, "mod" for ⌘ on a Mac and Ctrl elsewhere. A letter or digit names the
 * physical key, so it works on any keyboard layout. `useKey` entries match the
 * character typed instead, for punctuation that moves between layouts.
 *
 * `external` shortcuts are bound where their action lives (the review pages'
 * own useHotkeys calls). They are here so that their buttons can show the key
 * and the sheet can list them. Change such a key there and here together.
 * Everything else is bound through useShortcut.
 *
 * `when` is a selector that says the shortcut applies to this page, for one
 * that has no button of its own to go by.
 *
 * `inFields` lets a chord that can't be typed work while the cursor is in a
 * text field; every other shortcut is off there.
 */

export const SHORTCUT_GROUPS = Object.freeze([
  "Review decisions",
  "Masking",
  "Worklist",
  "Slices",
  "Mouse tools",
  "View",
  "PHI Check",
  "Explorer",
  "Panels and screen",
  "Help",
]);

const external = (group, label, keys, options = {}) =>
  Object.freeze({ group, label, keys, external: true, ...options });
const bound = (group, label, keys, options = {}) =>
  Object.freeze({ group, label, keys, external: false, ...options });

export const SHORTCUTS = Object.freeze({
  // ————— Bound by the review pages —————
  "decision.good": external("Review decisions", "Good", "g"),
  "decision.bad": external("Review decisions", "Bad", "b"),
  "decision.blank": external("Review decisions", "Blank", "l"),
  "decision.scout": external("Review decisions", "Scout", "s"),
  "decision.other": external("Review decisions", "Other", "o"),
  "decision.flag": external("Review decisions", "Flag for masking", "f"),
  "review.accept": external("Review decisions", "Accept mask", "a"),
  "review.reject": external("Review decisions", "Reject mask", "r"),

  "mask.accept": external("Masking", "Accept selection", "a"),
  "mask.clear": external("Masking", "Clear selection", "c"),
  "mask.skip": external("Masking", "Skip mask", "s"),
  "mask.nonmaskable": external("Masking", "Non-maskable", "n"),
  "mask.undo": external("Masking", "Undo", "mod+z"),
  "mask.redo": external("Masking", "Redo", "mod+shift+z, ctrl+y"),
  "mask.deleteBox": external(
    "Masking",
    "Remove the chosen mask box",
    "delete, backspace",
    { when: ".auto-mask-summary" },
  ),

  "nav.next": external("Worklist", "Next exam", "right, tab"),
  "nav.previous": external("Worklist", "Previous exam", "left"),
  "nav.first": bound("Worklist", "First exam", "shift+left"),
  "nav.last": bound("Worklist", "Last exam", "shift+right"),
  // Back and Forward through the exams opened in this tab (ExamHistory), as
  // a browser's ⌥←/Alt+← goes back a page; prevented, so the browser doesn't
  // also leave the app's page.
  "nav.visitBack": bound(
    "Worklist",
    "Back to the last exam visited",
    "alt+left",
    {
      preventDefault: true,
    },
  ),
  "nav.visitForward": bound(
    "Worklist",
    "Forward to the next exam visited",
    "alt+right",
    { preventDefault: true },
  ),
  // Not Shift+S: that is screen.style, and Full screen keeps this button too,
  // so one press did both.
  "nav.slideshow": bound("Worklist", "Play or pause the slideshow", "shift+p"),

  "phi.next": external("PHI Check", "Next flag", "j", { when: ".phi-card" }),
  "phi.previous": external("PHI Check", "Previous flag", "k", {
    when: ".phi-card",
  }),
  "phi.isPhi": external("PHI Check", "Mark the flag PHI", "p", {
    when: ".phi-card",
  }),
  "phi.notPhi": external("PHI Check", "Mark the flag Not PHI", "x", {
    when: ".phi-card",
  }),
  "phi.marks": external("PHI Check", "Show or hide the marks", "m", {
    when: "#phi-panel",
  }),

  // ————— Bound through useShortcut —————
  // Stacks bind these themselves (StackViewport); volumes get them from
  // GlobalShortcuts, for the pane under the pointer.
  "slice.previous": bound("Slices", "Previous slice", "up", {
    when: "#stack-view, #volume-view",
    repeats: true,
    preventDefault: true,
  }),
  "slice.next": bound("Slices", "Next slice", "down", {
    when: "#stack-view, #volume-view",
    repeats: true,
    preventDefault: true,
  }),
  "slice.back10": bound("Slices", "Back 10 slices", "pageup", {
    when: "#stack-view, #volume-view",
    repeats: true,
    preventDefault: true,
  }),
  "slice.forward10": bound("Slices", "Forward 10 slices", "pagedown", {
    when: "#stack-view, #volume-view",
    repeats: true,
    preventDefault: true,
  }),
  "slice.first": bound("Slices", "First slice", "home", {
    when: "#stack-view, #volume-view",
    preventDefault: true,
  }),
  "slice.last": bound("Slices", "Last slice", "end", {
    when: "#stack-view, #volume-view",
    preventDefault: true,
  }),

  "tool.window": bound("Mouse tools", "Window on the left button", "w"),
  "tool.crosshair": bound("Mouse tools", "Crosshair on the left button", "t"),
  "tool.select": bound("Mouse tools", "Select on the left button", "d"),
  "tool.zoom": bound("Mouse tools", "Zoom on the right button", "z"),
  "tool.pan": bound("Mouse tools", "Pan on the right button", "h"),

  // The Single mode's green box, which carries the × that does the same. In
  // Multi the same keys are mask.deleteBox, for the chosen box.
  "mask.removeSelection": bound(
    "Masking",
    "Remove the selection",
    "backspace, delete",
  ),

  "view.volume": bound("View", "Volume view", "1"),
  "view.mip": bound("View", "MIP view", "2"),
  "view.minip": bound("View", "MinIP view", "3"),
  "view.stack": bound("View", "Stack view", "1"),
  "view.tomo": bound("View", "Tomo view", "2"),
  "view.expand": bound("View", "Expand or restore the pane", "e"),
  "view.resetCameras": bound("View", "Reset the cameras", "0"),
  "view.resetAll": bound("View", "Reset everything", "shift+0"),
  "mask.toggleSelection": bound("View", "Show or hide the selection", "v"),
  "mask.toggleSubmitted": bound(
    "View",
    "Show or hide the previous mask",
    "shift+v",
  ),

  // ————— The Explorer's pages (features/explorer) —————
  "explorer.search": bound("Explorer", "Search", "/", {
    useKey: true,
    preventDefault: true,
  }),
  "explorer.left": bound("Explorer", "Move left", "left", {
    repeats: true,
    preventDefault: true,
  }),
  "explorer.right": bound("Explorer", "Move right", "right", {
    repeats: true,
    preventDefault: true,
  }),
  "explorer.up": bound("Explorer", "Move up", "up", {
    repeats: true,
    preventDefault: true,
  }),
  "explorer.down": bound("Explorer", "Move down", "down", {
    repeats: true,
    preventDefault: true,
  }),
  "explorer.first": bound("Explorer", "First in the list", "home", {
    preventDefault: true,
  }),
  "explorer.last": bound("Explorer", "Last in the list", "end", {
    preventDefault: true,
  }),
  "explorer.open": bound("Explorer", "Open the exam in its viewer", "enter"),
  "explorer.resume": bound(
    "Explorer",
    "Resume where you left off",
    "shift+enter",
  ),
  // The library's lists share 1 to 3 with a review's tabs: only one of the
  // two pages is on screen.
  "explorer.listAll": bound("Explorer", "Library: every list", "1"),
  "explorer.listRecent": bound("Explorer", "Library: recent", "2"),
  "explorer.listOpen": bound("Explorer", "Library: in progress", "3"),
  "explorer.listExamples": bound("Explorer", "Library: examples", "4"),
  "explorer.format": bound("Explorer", "Library: next format", "f"),
  "explorer.review": bound("Explorer", "Review tab", "1"),
  "explorer.mask": bound("Explorer", "Mask tab", "2"),
  "explorer.check": bound("Explorer", "Check masks tab", "3"),
  "explorer.previewMode": bound("Explorer", "Preview in 3D or as slices", "v"),
  "explorer.previewLook": bound("Explorer", "Surface or projection", "m"),
  "explorer.previewColours": bound("Explorer", "Next colours", "c"),
  "explorer.previewTurn": bound("Explorer", "Turn the preview by itself", "r"),
  "explorer.previewReset": bound("Explorer", "Reset the preview's view", "0"),
  "explorer.previewExpand": bound("Explorer", "Larger or smaller preview", "e"),
  "explorer.sliceBack": bound(
    "Explorer",
    "Previous slice in the preview",
    "shift+up",
    { repeats: true, preventDefault: true },
  ),
  "explorer.sliceOn": bound(
    "Explorer",
    "Next slice in the preview",
    "shift+down",
    { repeats: true, preventDefault: true },
  ),
  // In the viewer: back to the Explorer page the exam was opened from. On a
  // review's page: back to the library.
  "explorer.close": bound("Explorer", "Close and go back", "shift+x"),

  "panel.left": bound(
    "Panels and screen",
    "Show or hide the left panels",
    "[",
    {
      useKey: true,
    },
  ),
  "panel.right": bound(
    "Panels and screen",
    "Show or hide the right panels",
    "]",
    { useKey: true },
  ),
  "panel.all": bound("Panels and screen", "Hide or show all four sides", "\\", {
    useKey: true,
  }),
  "screen.focus": bound("Panels and screen", "Full screen", "shift+f"),
  "screen.style": bound(
    "Panels and screen",
    "Next Full screen style",
    "shift+s",
  ),

  // Prevented, or the ? would be typed into the sheet's search box.
  "help.shortcuts": bound("Help", "Keyboard shortcuts", "?", {
    useKey: true,
    preventDefault: true,
  }),
  // The title bar's search (features/search). Prevented, so the browser's own
  // ⌘K / Ctrl+K stays out of the way and "/" isn't typed into the field.
  "search.open": bound("Help", "Search this page", "mod+k", {
    preventDefault: true,
    inFields: true,
  }),
  "search.slash": bound("Help", "Search this page", "/", {
    useKey: true,
    preventDefault: true,
  }),
});

const IS_MAC =
  typeof navigator !== "undefined" &&
  /mac/i.test(navigator.userAgent) &&
  !/iphone|ipad|ipod/i.test(navigator.userAgent);

const MODIFIERS = ["mod", "ctrl", "alt", "shift", "meta"];

// How a key is written on a button.
const KEY_NAMES = {
  right: "→",
  left: "←",
  up: "↑",
  down: "↓",
  tab: "Tab",
  delete: "Del",
  backspace: "⌫",
  pageup: "PgUp",
  pagedown: "PgDn",
  home: "Home",
  end: "End",
  escape: "Esc",
  enter: "↵",
};
const MODIFIER_NAMES = IS_MAC
  ? { mod: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧", meta: "⌘" }
  : { mod: "Ctrl", ctrl: "Ctrl", alt: "Alt", shift: "Shift", meta: "Win" };

// What KeyboardEvent.code says for a key named the react-hotkeys-hook way.
const CODE_NAMES = {
  right: "arrowright",
  left: "arrowleft",
  up: "arrowup",
  down: "arrowdown",
  esc: "escape",
};

/** One alternative of a `keys` string, as its modifiers and its key. */
function parseCombo(combo) {
  const parts = combo.trim().toLowerCase().split("+");
  const key = parts.filter((part) => !MODIFIERS.includes(part)).join("+");
  return { key, modifiers: parts.filter((part) => MODIFIERS.includes(part)) };
}

function combosOf(shortcut) {
  return shortcut.keys.split(",").map(parseCombo);
}

// The order modifiers are written in: ⌃⌥⇧⌘ on a Mac, Ctrl+Alt+Shift elsewhere.
const MODIFIER_ORDER = IS_MAC
  ? ["ctrl", "alt", "shift", "mod", "meta"]
  : ["mod", "ctrl", "meta", "alt", "shift"];

function comboLabel({ key, modifiers }) {
  const name = KEY_NAMES[key] ?? key.toUpperCase();
  const names = MODIFIER_ORDER.filter((modifier) =>
    modifiers.includes(modifier),
  ).map((modifier) => MODIFIER_NAMES[modifier]);
  // ⇧⌘Z on a Mac, Ctrl+Shift+Z elsewhere.
  return IS_MAC ? [...names, name].join("") : [...names, name].join("+");
}

/** Every way to press a shortcut, as written on a button: ["→", "Tab"]. */
export function shortcutKeys(id) {
  const shortcut = SHORTCUTS[id];
  return shortcut ? combosOf(shortcut).map(comboLabel) : [];
}

/**
 * What a control with a shortcut carries: the id (for the tooltip, the sheet
 * and the flash when its key is pressed), and the key to show on it.
 */
export function shortcutProps(id) {
  const [first] = shortcutKeys(id);
  if (!first) return {};
  return {
    "data-shortcut": id,
    "data-keys": first,
    "aria-keyshortcuts": shortcutAria(id),
  };
}

// aria-keyshortcuts wants "Control+Z Meta+Z", spelled out and space-separated.
function shortcutAria(id) {
  const names = { mod: IS_MAC ? "Meta" : "Control", ctrl: "Control" };
  const word = (part) =>
    names[part] ?? part.charAt(0).toUpperCase() + part.slice(1);
  return combosOf(SHORTCUTS[id])
    .map(({ key, modifiers }) => [...modifiers, key].map(word).join("+"))
    .join(" ");
}

function normalizedCode(code) {
  return code.toLowerCase().replace(/^(key|digit|numpad)/, "");
}

/** Whether a key press is this shortcut, by the rules react-hotkeys-hook uses. */
export function matchesKeyEvent(shortcut, event) {
  return combosOf(shortcut).some(({ key, modifiers }) => {
    if (shortcut.useKey) {
      return (
        event.key.toLowerCase() === key &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      );
    }
    if (normalizedCode(event.code ?? "") !== (CODE_NAMES[key] ?? key)) {
      return false;
    }
    const wantsMod = modifiers.includes("mod");
    const wantsCtrl = modifiers.includes("ctrl") || (wantsMod && !IS_MAC);
    const wantsMeta = modifiers.includes("meta") || (wantsMod && IS_MAC);
    return (
      event.shiftKey === modifiers.includes("shift") &&
      event.altKey === modifiers.includes("alt") &&
      event.ctrlKey === wantsCtrl &&
      event.metaKey === wantsMeta
    );
  });
}

/** Shortcuts by group, in the sheet's order. */
export function shortcutsByGroup() {
  return SHORTCUT_GROUPS.map((group) => ({
    group,
    ids: Object.keys(SHORTCUTS).filter((id) => SHORTCUTS[id].group === group),
  }));
}

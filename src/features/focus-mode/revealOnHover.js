/**
 * Shows focus mode's controls on demand, for the two styles that hide them.
 * focusMode.css shows and hides from the attribute each one writes on <html>.
 *
 * - Auto-hide (revealEdges): a screen edge brings back that side's controls,
 *   as tokens in data-focus-show ("top left").
 * - Icons (revealParts): a part's icon, or the part itself, keeps that one
 *   part open, named in data-focus-open ("tools").
 *
 * Either way a part shows at once, stays while the pointer is on it, and
 * hides HIDE_DELAY ms after the pointer has gone. Keyboard focus that Tab
 * (or Enter and Space on an icon) puts in a part keeps it open too.
 */

// How close to an edge the pointer has to come, in CSS pixels. Small, so the
// viewports' own corner buttons stay reachable.
const EDGE = 12;
const HIDE_DELAY = 400;

// What each edge brings back.
const EDGE_PARTS = {
  top: "#header, #filter-panel, .workspace-mobile-toolbar",
  left: "#left-panel, #viewer-resizer .left-btn",
  right: "#right-panel, #viewer-resizer .right-btn, .slice-browser",
  bottom: "#operations-panel",
};
const EDGES = Object.keys(EDGE_PARTS);

// The parts of the page outside the panel dock that get an icon of their own.
// Side panels are named by their dock frame's data-panel.
export const PAGE_PARTS = {
  filters: "#filter-panel",
  actions: "#operations-panel",
  slices: ".slice-browser",
};

const union = (...lists) => [...new Set(lists.flat())];

// A safe screenshot keeps what's showing as it was when it opened.
const isPageFrozen = () =>
  document.documentElement.dataset.safeShot !== undefined;

function edgesNear(x, y) {
  const near = {
    top: y < EDGE,
    left: x < EDGE,
    right: x > window.innerWidth - EDGE,
    bottom: y > window.innerHeight - EDGE,
  };
  return EDGES.filter((edge) => near[edge]);
}

function edgesHolding(element) {
  if (!(element instanceof Element)) return [];
  return EDGES.filter((edge) => element.closest(EDGE_PARTS[edge]));
}

// The part an icon opens, or the part the element is in.
function partHolding(element) {
  if (!(element instanceof Element)) return [];
  const icon = element.closest("[data-focus-part]");
  if (icon) return [icon.dataset.focusPart];
  const frame = element.closest(".dock-frame[data-panel]");
  if (frame) return [frame.dataset.panel];
  const part = Object.keys(PAGE_PARTS).find((id) =>
    element.closest(PAGE_PARTS[id]),
  );
  return part ? [part] : [];
}

/**
 * The shared timing. `pointerKeys` and `focusKeys` say what the pointer and
 * focus want shown. With `single`, one part at a time, and a new one
 * replaces the last at once. Returns the function that stops tracking.
 */
function track(
  root,
  attribute,
  { pointerKeys, focusKeys, single, start, onChange = () => {} },
) {
  let fromPointer = start;
  let fromFocus = [];
  let shown = [];
  let keyboard = false;
  let hideTimer = 0;

  const show = (keys) => {
    shown = keys;
    root.dataset[attribute] = keys.join(" ");
    onChange(keys);
  };
  const wanted = () => {
    if (!single) return union(fromPointer, fromFocus);
    return fromPointer.length ? fromPointer : fromFocus;
  };

  // Show at once; hide after a pause, so brushing past doesn't flicker. The
  // pause isn't restarted by every move, or moving would keep things shown.
  const refresh = () => {
    if (isPageFrozen()) return;
    const keys = wanted();
    if (keys.some((key) => !shown.includes(key))) {
      show(single ? keys : union(shown, keys));
    }
    const leaving = shown.some((key) => !keys.includes(key));
    if (!leaving) {
      clearTimeout(hideTimer);
      hideTimer = 0;
    } else if (!hideTimer) {
      hideTimer = setTimeout(() => {
        hideTimer = 0;
        if (!isPageFrozen()) show(wanted());
      }, HIDE_DELAY);
    }
  };

  // Also on pointerover: when a part slides in under a still pointer, the
  // browser reports the new element under it without a move.
  const onPointerMove = (event) => {
    // A drag on the image or on a slider keeps whatever is showing.
    if (event.buttons) return;
    fromPointer = pointerKeys(event);
    refresh();
  };
  // Out of the window altogether (no element to go to).
  const onPointerOut = (event) => {
    if (event.relatedTarget) return;
    fromPointer = [];
    refresh();
  };
  // Tab moves focus; Enter and Space on an icon move it into its part. A
  // click leaves focus on its button, and the curator's next key presses
  // (the review hotkeys) shouldn't hold that part on screen.
  const onKeyDown = (event) => {
    keyboard = ["Tab", "Enter", " "].includes(event.key);
  };
  const onPointerDown = () => {
    keyboard = false;
  };
  const onFocusIn = (event) => {
    fromFocus = keyboard ? focusKeys(event.target) : [];
    refresh();
  };
  const onFocusOut = (event) => {
    if (event.relatedTarget) return;
    fromFocus = [];
    refresh();
  };

  // Capture, so imaging tools that stop events still let these through.
  const listeners = [
    ["pointermove", onPointerMove],
    ["pointerover", onPointerMove],
    ["pointerout", onPointerOut],
    ["pointerdown", onPointerDown],
    ["keydown", onKeyDown],
    ["focusin", onFocusIn],
    ["focusout", onFocusOut],
  ];
  for (const [type, handler] of listeners) {
    window.addEventListener(type, handler, { capture: true, passive: true });
  }
  show(start);

  return () => {
    clearTimeout(hideTimer);
    for (const [type, handler] of listeners) {
      window.removeEventListener(type, handler, { capture: true });
    }
    delete root.dataset[attribute];
  };
}

/** Auto-hide: each edge of the screen brings back its side's controls. */
export function revealEdges(root, start = []) {
  return track(root, "focusShow", {
    pointerKeys: (event) =>
      union(
        edgesNear(event.clientX, event.clientY),
        edgesHolding(event.target),
      ),
    focusKeys: edgesHolding,
    single: false,
    start,
  });
}

/** Icons: a part opens from its icon. `onChange` hears which one is open. */
export function revealParts(root, onChange) {
  return track(root, "focusOpen", {
    pointerKeys: (event) => partHolding(event.target),
    focusKeys: partHolding,
    single: true,
    start: [],
    onChange: (keys) => onChange(keys[0] ?? null),
  });
}

/**
 * Shows parts of the page on demand. The stylesheets show and hide from the
 * attribute each tracker writes on <html>.
 *
 * - Edges (revealEdges, Full screen's auto-hide style): a screen edge brings
 *   back that side's controls, as tokens in data-focus-show ("top left").
 * - Parts (holdPartReveal): a part's icon, or the part itself, keeps that one
 *   part open, named in data-open-part ("tools"). Side panels folded into a
 *   rail open this way on every review page (components/PanelRail), and so do
 *   the bars that Full screen folds into icons.
 *
 * - Floating bars (holdRailReveal, Settings > Panels > Floating bars): a
 *   side's edge, its bar or what that bar opened keeps the bar in reach
 *   (railAutoHide.js shows it).
 *
 * A part stays while the pointer is on it and hides HIDE_DELAY ms after the
 * pointer has gone. A click on its icon keeps it open until a click elsewhere,
 * which is also how touch screens open one. Keyboard focus that Tab (or Enter
 * and Space on an icon) puts in a part keeps it open too.
 */

// How close to an edge the pointer has to come, in CSS pixels. Small, so the
// viewports' own corner buttons stay reachable.
const EDGE = 12;
const HIDE_DELAY = 400;
// How long the pointer rests on an icon before the first part opens, so that
// crossing a rail on the way elsewhere opens nothing. With a part already
// open, the next icon opens its part at once.
const SHOW_DELAY = 110;

// What each edge brings back. The edge's own tab (FocusEdgeHandles) counts as
// part of it, so pointing at the tab shows the side and keeps it shown.
const EDGE_PARTS = {
  top: "#header, .workspace-mobile-toolbar, [data-focus-edge='top']",
  left: "#left-panel, [data-focus-edge='left']",
  right: "#right-panel, .slice-browser, [data-focus-edge='right']",
  bottom: "#operations-panel, [data-focus-edge='bottom']",
};
const EDGES = Object.keys(EDGE_PARTS);

// The parts of the page outside the panel dock that can fold into an icon.
// Side panels are named by their dock frame's data-panel. (The exam filters
// live in the header and fold into their own button there.)
export const PAGE_PARTS = {
  actions: "#operations-panel",
  slices: ".slice-browser",
};

// Which of them are folded now: both in Full screen's Icons style, and the
// slices wherever the right side is a dock (sideDocks.js). Anywhere else they
// are plain parts of the page, and pointing at one opens nothing.
function foldedParts() {
  const { focusMode, docks = "" } = document.documentElement.dataset;
  if (focusMode === "icons") return ["actions", "slices"];
  return docks.split(" ").includes("right") ? ["slices"] : [];
}

// A field a curator is working in holds its part open however it got focus.
const TEXT_ENTRY =
  "select, textarea, input:not([type='range'], [type='checkbox'], [type='radio'], [type='button'], [type='color'])";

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

// The part an icon opens, or the open part the element is in.
function partHolding(element) {
  if (!(element instanceof Element)) return [];
  const icon = element.closest("[data-part-icon]");
  if (icon) return [icon.dataset.partIcon];
  // A side panel counts only where it has flown out of a rail.
  const frame = element.closest(".is-rail .dock-frame[data-panel]");
  if (frame) return [frame.dataset.panel];
  const part = foldedParts().find((id) => element.closest(PAGE_PARTS[id]));
  return part ? [part] : [];
}

/**
 * The shared timing. `pointerKeys` and `focusKeys` say what the pointer and
 * focus want shown. With `single`, one part at a time: a new one replaces the
 * last at once, and a click on an icon pins its part. With `rest`, the first
 * thing shows only once the pointer has rested SHOW_DELAY ms (always so with
 * `single`). Returns the tracker's `stop` and `show`.
 */
function track(
  root,
  attribute,
  { pointerKeys, focusKeys, single, rest = single, start, onChange = () => {} },
) {
  let fromPointer = start;
  let fromFocus = [];
  let pinned = [];
  // A part closed from under the pointer stays closed until the pointer has
  // been somewhere else.
  let dismissed = null;
  let shown = [];
  let keyboard = false;
  let hideTimer = 0;
  let showTimer = 0;

  const show = (keys) => {
    shown = keys;
    root.dataset[attribute] = keys.join(" ");
    onChange(keys);
  };
  const wanted = () => {
    if (!single) return union(fromPointer, fromFocus);
    if (fromPointer.length) return fromPointer;
    return pinned.length ? pinned : fromFocus;
  };
  const cancelTimers = () => {
    clearTimeout(hideTimer);
    clearTimeout(showTimer);
    hideTimer = 0;
    showTimer = 0;
  };

  // Show at once (after a short rest for the first part), hide after a pause,
  // so brushing past doesn't flicker. The pause isn't restarted by every
  // move, or moving would keep things shown.
  const refresh = ({ atOnce = false } = {}) => {
    if (isPageFrozen()) return;
    const keys = wanted();
    const arriving = keys.some((key) => !shown.includes(key));
    if (arriving && rest && !atOnce && shown.length === 0) {
      // Moving about on the icon doesn't start the wait again.
      showTimer ||= setTimeout(() => {
        showTimer = 0;
        if (!isPageFrozen()) show(wanted());
      }, SHOW_DELAY);
      return;
    }
    clearTimeout(showTimer);
    showTimer = 0;
    if (arriving) show(single ? keys : union(shown, keys));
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

  const closeNow = (underPointer) => {
    pinned = [];
    fromFocus = [];
    fromPointer = [];
    dismissed = underPointer ?? null;
    cancelTimers();
    show([]);
  };

  // Also on pointerover: when a part slides in under a still pointer, the
  // browser reports the new element under it without a move.
  const onPointerMove = (event) => {
    // A drag on the image or on a slider keeps whatever is showing.
    if (event.buttons) return;
    const keys = pointerKeys(event);
    if (dismissed !== null) {
      if (keys.includes(dismissed)) return;
      dismissed = null;
    }
    fromPointer = keys;
    refresh();
  };
  // Out of the window altogether (no element to go to).
  const onPointerOut = (event) => {
    if (event.relatedTarget) return;
    fromPointer = [];
    refresh();
  };
  const onPointerDown = (event) => {
    keyboard = false;
    // A press anywhere else lets go of a pinned part, at once.
    if (pinned.length === 0) return;
    const keys = pointerKeys(event);
    if (keys.includes(pinned[0])) return;
    pinned = [];
    fromPointer = keys;
    cancelTimers();
    show(wanted());
  };
  // A mouse click or a tap on an icon pins its part open, and the next one
  // lets it go. Enter and Space on an icon move focus into the part instead
  // (PanelRail), and that focus holds it.
  const onClick = (event) => {
    if (!single || event.detail === 0) return;
    if (!(event.target instanceof Element)) return;
    const icon = event.target.closest("[data-part-icon]");
    if (!icon) return;
    const id = icon.dataset.partIcon;
    if (pinned.includes(id)) {
      closeNow(id);
      return;
    }
    pinned = [id];
    dismissed = null;
    refresh({ atOnce: true });
  };
  // Tab moves focus; Enter and Space on an icon move it into its part. A
  // click leaves focus on its button, and the curator's next key presses
  // (the review hotkeys) shouldn't hold that part on screen.
  const onKeyDown = (event) => {
    keyboard = ["Tab", "Enter", " "].includes(event.key);
    if (single && event.key === "Escape" && shown.length > 0) {
      closeNow(fromPointer[0]);
    }
  };
  const onFocusIn = (event) => {
    const holds = keyboard || event.target.matches?.(TEXT_ENTRY);
    fromFocus = holds ? focusKeys(event.target) : [];
    refresh({ atOnce: true });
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
    ["click", onClick],
    ["keydown", onKeyDown],
    ["focusin", onFocusIn],
    ["focusout", onFocusOut],
  ];
  for (const [type, handler] of listeners) {
    window.addEventListener(type, handler, { capture: true, passive: true });
  }
  show(start);

  return {
    show,
    pin(id) {
      pinned = [id];
      dismissed = null;
      refresh({ atOnce: true });
    },
    stop() {
      cancelTimers();
      for (const [type, handler] of listeners) {
        window.removeEventListener(type, handler, { capture: true });
      }
      delete root.dataset[attribute];
    },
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
  }).stop;
}

// ————— The floating bars in reach —————
// One tracker for the page too: the layout holds it while a bar can hide
// (railAutoHide.js). "Rail" is any of the four: the title bar, the two side
// rails and the review actions.

// What holds each one: the bar, what it opened inside itself, and its
// button in the middle of the edge (EdgeHandles).
const RAIL_PARTS = {
  top: "#header, [data-edge-handle='top']",
  left: "#left-panel.is-rail, [data-edge-handle='left']",
  right: "#right-panel.is-rail, [data-edge-handle='right']",
  bottom: "#operations-panel, [data-edge-handle='bottom']",
};
const RAIL_SIDES = Object.keys(RAIL_PARTS);
// A menu or card a bar's button opened lies outside the bar, so the bar
// stays for as long as one of its buttons says it has something open.
const RAIL_MENUS = {
  top: "#header [aria-expanded='true']",
  bottom: "#operations-panel [aria-expanded='true']",
};

function railsHolding(element) {
  if (!(element instanceof Element)) return [];
  return RAIL_SIDES.filter((side) => element.closest(RAIL_PARTS[side]));
}

const railsWithMenus = () =>
  Object.keys(RAIL_MENUS).filter((side) =>
    document.querySelector(RAIL_MENUS[side]),
  );

const railListeners = new Set();
let railsInReach = "";
let railTracker = null;
let railUsers = 0;

function setRailsInReach(sides) {
  const next = sides.join(" ");
  if (next === railsInReach) return;
  railsInReach = next;
  railListeners.forEach((listener) => listener());
}

/** The sides whose bar the pointer or focus is at, as "top left". */
export function getRailsInReach() {
  return railsInReach;
}

export function subscribeRailsInReach(listener) {
  railListeners.add(listener);
  return () => railListeners.delete(listener);
}

/**
 * Follows the pointer for bars that wait out of sight, for as long as the
 * layout asks. A rest at the edge, so that leaving the window across it
 * shows nothing. Returns the function that lets go.
 */
export function holdRailReveal() {
  railUsers += 1;
  if (railUsers === 1) {
    railTracker = track(document.documentElement, "railReach", {
      pointerKeys: (event) =>
        union(
          edgesNear(event.clientX, event.clientY),
          railsHolding(event.target),
          railsWithMenus(),
        ),
      focusKeys: railsHolding,
      single: false,
      rest: true,
      start: [],
      onChange: setRailsInReach,
    });
  }
  return () => {
    railUsers -= 1;
    if (railUsers > 0) return;
    railTracker.stop();
    railTracker = null;
    setRailsInReach([]);
  };
}

// ————— The open part —————
// One tracker for the page, shared by everything that shows icons: the rails
// (RouteLayout) and Full screen's own icons.

const partListeners = new Set();
let openPart = null;
let partTracker = null;
let partUsers = 0;

function setOpenPart(part) {
  if (part === openPart) return;
  openPart = part;
  partListeners.forEach((listener) => listener());
}

/** The part that is open now ("tools", "actions"…), or null. */
export function getOpenPart() {
  return openPart;
}

export function subscribeOpenPart(listener) {
  partListeners.add(listener);
  return () => partListeners.delete(listener);
}

/**
 * Follows the pointer for parts that open from an icon, for as long as
 * anything on the page needs it. Returns the function that lets go.
 */
export function holdPartReveal() {
  partUsers += 1;
  if (partUsers === 1) {
    partTracker = track(document.documentElement, "openPart", {
      pointerKeys: (event) => partHolding(event.target),
      focusKeys: partHolding,
      single: true,
      start: [],
      onChange: (keys) => setOpenPart(keys[0] ?? null),
    });
  }
  return () => {
    partUsers -= 1;
    if (partUsers > 0) return;
    partTracker.stop();
    partTracker = null;
    setOpenPart(null);
  };
}

/** Opens a part now, for a key press that is about to put focus in it. */
export function showPartNow(id) {
  partTracker?.show([id]);
}

/** Keeps a part open until a click elsewhere, as a click on its icon does. */
export function pinPart(id) {
  partTracker?.pin(id);
}

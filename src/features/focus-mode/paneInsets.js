/**
 * Keeps each image pane's own controls (its name, its expand button, its slice
 * bar and its notes) out from under what Full screen lays over the images.
 *
 * In the Floating and Icons styles the header, the side panels, the rails and
 * the bars sit on top of the panes, in Auto-hide the edge tabs do, and in Dock
 * the four docks do. This
 * measures how far each of them reaches into each pane, and writes that on the
 * pane as --pane-inset-top, -right, -bottom and -left. focusMode.css moves the
 * pane's controls in by as much.
 * The pane's name moves down only when a cover lies over its own corner
 * (--pane-label-inset-top): a bar over the rest of the pane's top leaves the
 * name where it is.
 * The pictures themselves are never moved.
 */

// What can sit over the panes in each style, by the side it comes in from.
const COVERS = {
  floating: {
    top: "#app > #header",
    left: "#left-panel:not(.is-rail), #left-panel.is-rail > .panel-rail",
    right:
      "#right-panel:not(.is-rail), #right-panel.is-rail > .panel-rail, #stack-view > .slice-browser",
    bottom: "#middle-panel > #operations-panel",
  },
  icons: {
    top: "#header #logo a, #header #filter-panel, #header .header-search, #header .header-status, #header .focus-mode-controls, #header .safe-shot-trigger, #header .appearance-control",
    left: "#left-panel > .panel-rail",
    right: "#right-panel > .panel-rail",
    bottom: ".focus-icons--bottom .rail-icon",
  },
  // One dock in the middle of each edge (focusDock.css).
  dock: {
    top: "#app > #header",
    left: "#left-panel > .panel-rail",
    right: "#right-panel > .panel-rail",
    bottom: "#middle-panel > #operations-panel",
  },
  // Only the edge tabs stay on screen; the controls they bring back come and
  // go over the panes.
  "auto-hide": {
    top: ".focus-edge-handle--top",
    left: ".focus-edge-handle--left",
    right: ".focus-edge-handle--right",
    bottom: ".focus-edge-handle--bottom",
  },
};
const SIDES = ["top", "right", "bottom", "left"];
const PANES = "#volume-view > .viewport, #stack-view .viewport";
// A pane's controls stay inside it, however much of it is covered.
const MOST_OF_A_PANE = 0.85;
// The name's place in its pane (ViewportLabel.css), and the room kept
// between it and a cover beside it.
const LABEL = ".viewport-label";
const LABEL_LEFT = 8;
const LABEL_ROOM = 8;
const LABEL_INSET = "--pane-label-inset-top";

function visibleElements(selector) {
  return [...document.querySelectorAll(selector)].filter((element) => {
    if (element.getClientRects().length === 0) return false;
    const { visibility, opacity } = getComputedStyle(element);
    return visibility !== "hidden" && opacity !== "0";
  });
}

const overlap = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);

/** How far the covers on one side reach into a pane. */
function insetOf(side, pane, covers) {
  const across = side === "top" || side === "bottom";
  const limit = (across ? pane.height : pane.width) * MOST_OF_A_PANE;
  let inset = 0;
  for (const cover of covers) {
    const shared = across
      ? overlap(cover.left, cover.right, pane.left, pane.right)
      : overlap(cover.top, cover.bottom, pane.top, pane.bottom);
    if (shared <= 0) continue;
    const reach = {
      top: cover.bottom - pane.top,
      left: cover.right - pane.left,
      right: pane.right - cover.left,
      bottom: pane.bottom - cover.top,
    }[side];
    if (reach > 0) inset = Math.max(inset, Math.min(reach, limit));
  }
  return Math.round(inset);
}

/** Writes a pane's property only when it changes, so a scroll restyles nothing. */
function setInset(pane, name, value) {
  if (pane.style.getPropertyValue(name) !== value) {
    pane.style.setProperty(name, value);
  }
}

/** The strip of a pane its name takes up, once moved in from the left. */
function labelCorner(pane, box, leftInset) {
  const label = pane.querySelector(LABEL);
  if (!label) return null;
  const left = box.left + leftInset;
  const right = left + LABEL_LEFT + label.offsetWidth + LABEL_ROOM;
  return { left, right, top: box.top, height: box.height };
}

/** How far the top covers reach down over the pane's name alone. */
function labelInsetTop(pane, box, leftInset, topCovers) {
  const corner = labelCorner(pane, box, leftInset);
  return corner ? insetOf("top", corner, topCovers) : 0;
}

/** Writes every pane's insets, and returns the elements they came from. */
function measure(style) {
  const covers = Object.fromEntries(
    SIDES.map((side) => [side, visibleElements(COVERS[style][side])]),
  );
  const boxes = Object.fromEntries(
    SIDES.map((side) => [
      side,
      covers[side].map((element) => element.getBoundingClientRect()),
    ]),
  );
  for (const pane of document.querySelectorAll(PANES)) {
    const box = pane.getBoundingClientRect();
    const insets = Object.fromEntries(
      SIDES.map((side) => [side, insetOf(side, box, boxes[side])]),
    );
    for (const side of SIDES) {
      setInset(pane, `--pane-inset-${side}`, `${insets[side]}px`);
    }
    const labelTop = labelInsetTop(pane, box, insets.left, boxes.top);
    setInset(pane, LABEL_INSET, `${labelTop}px`);
  }
  return Object.values(covers).flat();
}

function clear() {
  for (const pane of document.querySelectorAll(PANES)) {
    SIDES.forEach((side) => pane.style.removeProperty(`--pane-inset-${side}`));
    pane.style.removeProperty(LABEL_INSET);
  }
}

/**
 * Measures now and again whenever the page changes, for as long as a style
 * that covers the panes is on. Returns the function that stops.
 */
export function followPaneInsets(style) {
  if (!COVERS[style]) return () => {};
  const app = document.getElementById("app");
  let frame = 0;
  // A panel being dragged wider changes no class, only its size.
  const sizes = new ResizeObserver(() => schedule());
  function schedule() {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      measure(style).forEach((cover) => sizes.observe(cover));
    });
  }
  // Panes come and go with each exam, and panels open and close.
  const changes = new MutationObserver(schedule);
  changes.observe(app, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "hidden"],
  });
  sizes.observe(app);
  // An entrance slide ends with its part somewhere new.
  const events = ["resize", "animationend", "transitionend"];
  events.forEach((type) => window.addEventListener(type, schedule, true));
  schedule();

  return () => {
    cancelAnimationFrame(frame);
    changes.disconnect();
    sizes.disconnect();
    events.forEach((type) => window.removeEventListener(type, schedule, true));
    clear();
  };
}

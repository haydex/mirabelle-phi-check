/**
 * Which Full screen style is on, for the parts of the page that lay themselves
 * out differently in it (RouteLayout folds its columns into rails). Null
 * outside Full screen. FocusModeToggle writes it.
 */

/** The styles whose side columns are always icon rails. */
export const RAIL_STYLES = new Set(["clear", "icons", "dock"]);

/** The styles that fold the exam filters into their button, whatever the room. */
export const FILTER_FOLD_STYLES = new Set(["icons", "dock"]);

/**
 * The Dock style shows the header and the review actions as docks of icons,
 * so each of those bars starts at the fit level that leaves it icons
 * (hooks/useFitLevel; the bar's stylesheet says what its levels give up).
 */
export function dockFitLevel(style, level) {
  return style === "dock" ? level : 0;
}

const listeners = new Set();
let focusStyle = null;

export function getFocusStyle() {
  return focusStyle;
}

export function setFocusStyle(next) {
  if (next === focusStyle) return;
  focusStyle = next;
  listeners.forEach((listener) => listener());
}

export function subscribeFocusStyle(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

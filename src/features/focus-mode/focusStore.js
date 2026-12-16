/**
 * Which Full screen style is on, for the parts of the page that lay themselves
 * out differently in it (RouteLayout folds its columns into rails). Null
 * outside Full screen. FocusModeToggle writes it.
 */

/** The styles whose side columns are always icon rails. */
export const RAIL_STYLES = new Set(["clear", "icons", "dock"]);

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

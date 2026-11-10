/**
 * Lifting automatic black-outs off the page, so a curator can edit them as boxes of
 * their own.
 *
 * It marks the black-out's own element, which keeps its place when the browser's
 * sharing bar resizes the page. A mark the PHI check draws afresh has no attribute,
 * so it comes back covered.
 */

import { useEffect } from "react";

const BLACKOUTS = ".phi-mark, .phi-box3d";
const REMOVED = "data-safe-shot-removed";
// A black-out shows this far past its element: see .phi-mark in the masks.
const BLACKOUT_SPREAD_PX = 6;

function rectContains(rect, x, y, spread = 0) {
  return (
    x >= rect.left - spread &&
    x <= rect.right + spread &&
    y >= rect.top - spread &&
    y <= rect.bottom + spread
  );
}

// A box can run past its pane, and what's past it is clipped and can't be seen.
function isShownAt(element, x, y) {
  const rect = element.getBoundingClientRect();
  const pane = element.closest(".viewport")?.getBoundingClientRect();
  return (
    rect.width > 0 &&
    rectContains(rect, x, y, BLACKOUT_SPREAD_PX) &&
    (!pane || rectContains(pane, x, y))
  );
}

// Everything under the click. One piece of text gets several boxes, one inside the
// other and all black, so what looks like one box has to lift as one.
function blackoutsAt(x, y) {
  return [
    ...document.querySelectorAll(`:is(${BLACKOUTS}):not([${REMOVED}])`),
  ].filter((element) => isShownAt(element, x, y));
}

// What an element blacks out on screen. Half a pixel inside the pane, so the corner
// lands on the pane and not on whatever's beside it.
function shownRect(element) {
  const rect = element.getBoundingClientRect();
  const pane = element.closest(".viewport")?.getBoundingClientRect();
  return {
    left: Math.max(rect.left - BLACKOUT_SPREAD_PX, pane?.left ?? -Infinity),
    top: Math.max(rect.top - BLACKOUT_SPREAD_PX, pane?.top ?? -Infinity),
    right: Math.min(
      rect.right + BLACKOUT_SPREAD_PX,
      (pane?.right ?? Infinity) - 0.5,
    ),
    bottom: Math.min(
      rect.bottom + BLACKOUT_SPREAD_PX,
      (pane?.bottom ?? Infinity) - 0.5,
    ),
  };
}

function rectAround(rects) {
  return {
    left: Math.min(...rects.map(({ left }) => left)),
    top: Math.min(...rects.map(({ top }) => top)),
    right: Math.max(...rects.map(({ right }) => right)),
    bottom: Math.max(...rects.map(({ bottom }) => bottom)),
  };
}

function putBack(elements) {
  elements.forEach((element) => element.removeAttribute(REMOVED));
}

function lift(elements) {
  elements.forEach((element) => element.setAttribute(REMOVED, ""));
}

/**
 * @returns {(x: number, y: number) => (
 *   {rect: object, putBack: () => void, liftAgain: () => void} | null
 * )} hides the black-outs at a point, and says what area they covered
 */
export function useBlackoutRemoval() {
  useEffect(() => () => putBack(document.querySelectorAll(`[${REMOVED}]`)), []);

  return (x, y) => {
    const found = blackoutsAt(x, y);
    if (found.length === 0) return null;
    const rect = rectAround(found.map(shownRect));
    lift(found);
    return {
      rect,
      putBack: () => putBack(found),
      liftAgain: () => lift(found),
    };
  };
}

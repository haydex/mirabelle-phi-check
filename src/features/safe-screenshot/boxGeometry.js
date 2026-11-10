/**
 * Moving and resizing a box, for boxes on the page (in CSS pixels) and on the
 * captured picture (in its own pixels). A rect is { left, top, right, bottom }.
 */

/** Resize handles, by the compass point each sits at. */
export const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

function movedRect(start, dx, dy, bounds) {
  const width = start.right - start.left;
  const height = start.bottom - start.top;
  const left = clamp(start.left + dx, bounds.left, bounds.right - width);
  const top = clamp(start.top + dy, bounds.top, bounds.bottom - height);
  return { left, top, right: left + width, bottom: top + height };
}

function resizedRect(start, handle, dx, dy, bounds, minSize) {
  const rect = { ...start };
  if (handle.includes("w")) {
    rect.left = clamp(start.left + dx, bounds.left, start.right - minSize);
  }
  if (handle.includes("e")) {
    rect.right = clamp(start.right + dx, start.left + minSize, bounds.right);
  }
  if (handle.includes("n")) {
    rect.top = clamp(start.top + dy, bounds.top, start.bottom - minSize);
  }
  if (handle.includes("s")) {
    rect.bottom = clamp(start.bottom + dy, start.top + minSize, bounds.bottom);
  }
  return rect;
}

/**
 * @param {object} start the rect when the drag began
 * @param {string} grip "move", or one of HANDLES
 * @returns {object} the rect after dragging by (dx, dy), kept inside `bounds`
 */
export function editedRect(start, grip, dx, dy, bounds, minSize) {
  return grip === "move"
    ? movedRect(start, dx, dy, bounds)
    : resizedRect(start, grip, dx, dy, bounds, minSize);
}

/** @returns {{x: number, y: number}} where a handle sits on a rect */
export function handlePoint(rect, handle) {
  const middleX = (rect.left + rect.right) / 2;
  const middleY = (rect.top + rect.bottom) / 2;
  const sideX = handle.includes("w") ? rect.left : rect.right;
  const sideY = handle.includes("n") ? rect.top : rect.bottom;
  return {
    x: handle === "n" || handle === "s" ? middleX : sideX,
    y: handle === "e" || handle === "w" ? middleY : sideY,
  };
}

export const rectContainsPoint = (rect, { x, y }) =>
  x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

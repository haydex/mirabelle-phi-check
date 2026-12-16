// The gap between a popover and what it belongs to, and the least room it
// keeps from the window's edges, in px.
const GAP_PX = 8;
const EDGE_PX = 8;

/**
 * Puts an open popover under its anchor, or over it when there is no room
 * below, centred on it as far as the window allows.
 *
 * @param {HTMLElement} popover shown already, so it has a size
 * @param {{ centre: number, top: number, bottom: number }} anchor the middle
 *   and the edges of what it belongs to, in window px
 */
export function placePopover(popover, { centre, top, bottom }) {
  const { offsetWidth: width, offsetHeight: height } = popover;
  const below = bottom + GAP_PX;
  const fitsBelow = below + height <= window.innerHeight - EDGE_PX;
  const rightmost = window.innerWidth - EDGE_PX - width;
  const left = Math.max(EDGE_PX, Math.min(centre - width / 2, rightmost));
  popover.style.left = `${left}px`;
  popover.style.top = `${fitsBelow ? below : top - GAP_PX - height}px`;
}

/** An element as an anchor for placePopover. */
export function anchorOf(element) {
  const { left, width, top, bottom } = element.getBoundingClientRect();
  return { centre: left + width / 2, top, bottom };
}

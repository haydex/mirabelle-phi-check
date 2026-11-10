/**
 * Keeps every list and panel scrolled where the curator left it while the page is
 * frozen. The browser's sharing bar makes the page shorter, which clamps what's
 * scrolled far down, and lists like the slice browser jump to their current item
 * when they're resized.
 */

const NOT_SCROLLED = { top: 0, left: 0 };

function scrollPositionsIn(app) {
  const positions = new Map();
  for (const element of app.querySelectorAll("*")) {
    if (element.scrollTop || element.scrollLeft) {
      positions.set(element, {
        top: element.scrollTop,
        left: element.scrollLeft,
      });
    }
  }
  return positions;
}

function scrollBack(element, { top, left }) {
  if (element.scrollTop !== top) element.scrollTop = top;
  if (element.scrollLeft !== left) element.scrollLeft = left;
}

/**
 * @param {HTMLElement} app the page being frozen
 * @returns {() => void} lets go, and puts everything back once more
 */
export function holdScrollPositions(app) {
  const positions = scrollPositionsIn(app);
  // Scrolling doesn't bubble, so this listens on its way down.
  const undoScroll = ({ target }) => {
    if (target instanceof Element && app.contains(target)) {
      scrollBack(target, positions.get(target) ?? NOT_SCROLLED);
    }
  };
  document.addEventListener("scroll", undoScroll, true);
  return () => {
    document.removeEventListener("scroll", undoScroll, true);
    positions.forEach((position, element) => scrollBack(element, position));
  };
}

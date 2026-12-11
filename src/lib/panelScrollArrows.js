/*
 * The round up/down arrows at a side panel's scrolling edges
 * (RouteLayout.css, .side-panel::before / ::after) jump the list to its
 * top or bottom.
 *
 * The arrows are pseudo-elements, so they can't have their own handler: a
 * click on one reaches the panel itself as the target. The list sits under
 * the arrows, and a click on the list (or anything in it) has the list or
 * its child as the target. So a click whose target is the panel, at a point
 * inside the list's box, can only be on an arrow. The arrows take the
 * pointer only while they show (CSS visibility), so a hidden arrow never
 * blocks a click on the list.
 */

/**
 * The scrolling list the arrows sit on. CSS anchors them to the last
 * `.wrapper` in the panel (a repeated anchor-name resolves to the last one),
 * so this picks the same one.
 * @param {Element} panel
 * @returns {HTMLElement | null}
 */
function findAnchoredList(panel) {
  const lists = panel.querySelectorAll(".wrapper");
  return lists.length ? lists[lists.length - 1] : null;
}

/**
 * @param {DOMRect} rect
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
function rectContains(rect, x, y) {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

function prefersReducedMotion() {
  const motion = document.documentElement.dataset.motion;
  if (motion === "full") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * @param {HTMLElement} list
 * @param {"top" | "bottom"} end
 */
function scrollListTo(list, end) {
  list.scrollTo({
    top: end === "top" ? 0 : list.scrollHeight,
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
}

/**
 * The list an arrow belongs to: a side panel's anchored list, or the first
 * child of a `.scroll-arrows` wrapper (a list scrolling inside a panel).
 * @param {Element} target
 * @returns {HTMLElement | null}
 */
function findArrowList(target) {
  if (target.classList.contains("side-panel")) return findAnchoredList(target);
  if (target.classList.contains("scroll-arrows")) {
    return target.firstElementChild;
  }
  return null;
}

/** @param {MouseEvent} event */
function handlePanelClick(event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const list = findArrowList(target);
  if (!list) return;
  const rect = list.getBoundingClientRect();
  if (!rectContains(rect, event.clientX, event.clientY)) return;

  const isUpperHalf = event.clientY < rect.top + rect.height / 2;
  scrollListTo(list, isUpperHalf ? "top" : "bottom");
}

/** Listen once, for every side panel on every page. */
export function installPanelScrollArrows() {
  document.addEventListener("click", handlePanelClick);
  return () => document.removeEventListener("click", handlePanelClick);
}

export default installPanelScrollArrows;

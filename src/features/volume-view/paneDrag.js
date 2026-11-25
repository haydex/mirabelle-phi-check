/**
 * Dragging a volume pane by its name to another place in the viewer. Over
 * another pane, the middle swaps the two and an edge docks the dragged pane on
 * that side. The viewer's own edge docks it along the whole side. A mark shows
 * where the pane will land.
 *
 * The panes never move in the page: only the arrangement changes
 * (paneArrangement.js), so Cornerstone keeps every canvas.
 */
import {
  dockedPane,
  paneBoxes,
  panesIn,
  swappedPanes,
} from "./paneArrangement";

// How far a press travels before it becomes a drag, so a click stays a click.
const DRAG_THRESHOLD_PX = 5;
// The middle of a pane, as a share of its width and height, that swaps.
const SWAP_ZONE = 0.4;
// This close to the viewer's edge, a drop docks along the whole side.
const VIEWER_EDGE_PX = 14;

/**
 * Follows the pressed pointer on the element that got the press, until it
 * lifts or is cancelled, or Escape is pressed. `onEnd` gets the event that
 * ended it: only a "pointerup" is a drop.
 */
export function followPointer(event, { onMove, onEnd }) {
  const element = event.currentTarget;
  const { pointerId } = event;
  const onKeyDown = (keyEvent) => {
    if (keyEvent.key !== "Escape") return;
    keyEvent.preventDefault();
    keyEvent.stopPropagation();
    end(keyEvent);
  };
  function end(endEvent) {
    element.removeEventListener("pointermove", onMove);
    element.removeEventListener("pointerup", end);
    element.removeEventListener("pointercancel", end);
    window.removeEventListener("keydown", onKeyDown, true);
    if (element.hasPointerCapture(pointerId)) {
      element.releasePointerCapture(pointerId);
    }
    onEnd(endEvent);
  }
  element.setPointerCapture(pointerId);
  element.addEventListener("pointermove", onMove);
  element.addEventListener("pointerup", end);
  element.addEventListener("pointercancel", end);
  window.addEventListener("keydown", onKeyDown, true);
}

/** Panes can be arranged where the viewer shows them all in its own grid. */
function isArrangeable(viewer) {
  return (
    Boolean(viewer) &&
    viewer.hasAttribute("data-arranged") &&
    !viewer.classList.contains("expanded")
  );
}

const contains = (box, x, y) =>
  x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

/** The side of `box` the point is nearest, by its share of the way across. */
function nearestSide(box, x, y) {
  const across = (x - box.left) / box.width;
  const down = (y - box.top) / box.height;
  const distances = {
    left: across,
    right: 1 - across,
    top: down,
    bottom: 1 - down,
  };
  return Object.keys(distances).reduce((nearest, side) =>
    distances[side] < distances[nearest] ? side : nearest,
  );
}

function isInMiddle(box, x, y) {
  const offCentre = (position, start, size) =>
    Math.abs((position - start) / size - 0.5);
  return (
    offCentre(x, box.left, box.width) < SWAP_ZONE / 2 &&
    offCentre(y, box.top, box.height) < SWAP_ZONE / 2
  );
}

function isAtViewerEdge(box, x, y) {
  return (
    x - box.left < VIEWER_EDGE_PX ||
    box.right - x < VIEWER_EDGE_PX ||
    y - box.top < VIEWER_EDGE_PX ||
    box.bottom - y < VIEWER_EDGE_PX
  );
}

/**
 * What a drop at this point does with the dragged pane: `{ target, zone }`,
 * where `zone` is "swap" or a side and `target` the pane it is relative to
 * (null for the whole viewer). Null where a drop does nothing.
 */
function findLanding(viewer, others, x, y) {
  const viewerBox = viewer.getBoundingClientRect();
  if (others.length === 0 || !contains(viewerBox, x, y)) return null;
  if (isAtViewerEdge(viewerBox, x, y)) {
    return { target: null, zone: nearestSide(viewerBox, x, y) };
  }
  for (const target of others) {
    const box = document.getElementById(target)?.getBoundingClientRect();
    if (!box || !contains(box, x, y)) continue;
    const zone = isInMiddle(box, x, y) ? "swap" : nearestSide(box, x, y);
    return { target, zone };
  }
  return null;
}

/** The arrangement a drop on `landing` makes. */
function landedArrangement(arrangement, pane, { target, zone }) {
  return zone === "swap"
    ? swappedPanes(arrangement, pane, target)
    : dockedPane(arrangement, pane, target, zone);
}

/** The viewer's content box, measured from its padding box as `left`/`top` are. */
function contentBox(viewer) {
  const style = getComputedStyle(viewer);
  const left = parseFloat(style.paddingLeft) || 0;
  const top = parseFloat(style.paddingTop) || 0;
  return {
    left,
    top,
    width: viewer.clientWidth - left - (parseFloat(style.paddingRight) || 0),
    height: viewer.clientHeight - top - (parseFloat(style.paddingBottom) || 0),
  };
}

/** Puts the mark where `pane` sits in `arrangement`, or hides it for none. */
function placeDropMark(mark, viewer, arrangement, pane) {
  mark.hidden = !arrangement;
  if (!arrangement) return;
  const place = paneBoxes(arrangement)[pane];
  const content = contentBox(viewer);
  mark.style.left = `${content.left + place.left * content.width}px`;
  mark.style.top = `${content.top + place.top * content.height}px`;
  mark.style.width = `${(place.right - place.left) * content.width}px`;
  mark.style.height = `${(place.bottom - place.top) * content.height}px`;
}

function createDropMark(viewer) {
  const mark = document.createElement("div");
  mark.className = "pane-drop";
  mark.hidden = true;
  viewer.append(mark);
  return mark;
}

// While a drag lasts the page selects no text, and the dragged pane shows it
// is the one moving (PaneArranging.css).
function markDragging(paneElement, isDragging) {
  if (isDragging) {
    document.body.dataset.paneDrag = "";
    paneElement.dataset.paneMoving = "";
  } else {
    delete document.body.dataset.paneDrag;
    delete paneElement.dataset.paneMoving;
  }
}

/**
 * A press on the name of `pane`. Once it travels it is a drag, and a drop
 * hands `onDrop` the new arrangement.
 */
export function startPaneMove(event, { pane, arrangement, onDrop }) {
  const viewer = event.currentTarget.closest("#volume-view");
  if (event.button !== 0 || !isArrangeable(viewer)) return;
  const paneElement = document.getElementById(pane);
  const others = panesIn(arrangement).filter((id) => id !== pane);
  const startX = event.clientX;
  const startY = event.clientY;
  let mark = null; // Made when the press becomes a drag.
  let landed = null; // The arrangement a drop here would make.

  followPointer(event, {
    onMove({ clientX, clientY }) {
      if (!mark) {
        const travelled = Math.hypot(clientX - startX, clientY - startY);
        if (travelled < DRAG_THRESHOLD_PX) return;
        mark = createDropMark(viewer);
        markDragging(paneElement, true);
      }
      const landing = findLanding(viewer, others, clientX, clientY);
      landed = landing && landedArrangement(arrangement, pane, landing);
      placeDropMark(mark, viewer, landed, pane);
    },
    onEnd(endEvent) {
      if (!mark) return;
      mark.remove();
      markDragging(paneElement, false);
      if (endEvent.type === "pointerup" && landed) onDrop(landed);
    },
  });
}

import React, { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  PANEL_TITLES,
  SIDES,
  movePanel,
  resetColumnHeights,
  resetColumnWidth,
  savePanelLayout,
  setColumnWidth,
  setPanelHeights,
} from "@/lib/panelLayout";
import { usePanelTint } from "@/lib/panelTint";

import "./PanelDock.css";

/*
 * Lets curators arrange the side panels on wide screens. Drag a panel by its
 * title, or by the grip at its top, into either column. Drag the line under
 * a panel to change heights, and a column's inner edge to change its width.
 * From the keyboard, the arrow keys on a grip move its panel and Shift with
 * the arrows resizes. RouteLayout places the panels, and lib/panelLayout
 * keeps the layout.
 */

// How far a press on a title travels before it becomes a drag, so that a
// click stays a click.
const DRAG_THRESHOLD_PX = 5;
// How much Shift + an arrow key resizes by.
const KEY_STEP_PX = 24;

const KEY_DIRECTIONS = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

// A press on one of these works the control, even inside a title.
const CONTROLS =
  "button, a, input, select, textarea, label, summary, [role='button'], [tabindex]";

/**
 * One DOM node per panel, made once. Each panel renders into its node through
 * a portal, and DockSlot puts the node in the panel's column. Moving a panel
 * moves its node, so React never remounts the panel: a remount would reset
 * the mouse tools in Tools in the middle of an exam and empty the explorer.
 */
export function usePanelNodes() {
  const nodes = useRef(new Map());
  return (id) => {
    let node = nodes.current.get(id);
    if (!node) {
      node = document.createElement("div");
      node.className = "dock-node";
      nodes.current.set(id, node);
    }
    return node;
  };
}

/**
 * A panel's place in a column. RouteLayout renders the slots before the
 * panels' portals, so this effect has put the node in the page before any
 * panel's own effects run.
 */
export function DockSlot({ node }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    ref.current.append(node);
  }, [node]);
  return <div ref={ref} className="dock-slot" />;
}

/** Ends an entrance at once. Loops and scroll-driven animations go on. */
function skipEntrance(panel) {
  for (const animation of panel.getAnimations({ subtree: true })) {
    const { endTime } = animation.effect.getComputedTiming();
    if (animation.timeline !== document.timeline) continue;
    if (Number.isFinite(endTime)) animation.finish();
  }
}

/**
 * A panel that takes over from another in the same frame (an empty card that
 * gets its tools, or the mask page's Tools, made anew for every exam) is
 * there at once: motion.css would slide it in from the side each time.
 */
function useStillWhenReplaced(frameRef) {
  const panelRef = useRef(null);
  useLayoutEffect(() => {
    const panel = frameRef.current.querySelector(".side-panel");
    const isReplacement = panelRef.current && panel !== panelRef.current;
    if (panel && isReplacement) skipEntrance(panel);
    panelRef.current = panel;
  });
}

/**
 * Holds one panel inside its node, with the grip that moves it and the line
 * under it that resizes it. `height` is set once a curator has sized it.
 * `flownOut` is the panel a rail's icon has open (PanelRail.css shows it).
 */
export function DockFrame({
  id,
  fills,
  height,
  dragging,
  flownOut,
  dock,
  children,
}) {
  const title = PANEL_TITLES[id];
  const classes = ["dock-frame"];
  if (fills) classes.push("is-fill");
  if (height) classes.push("has-height");
  if (dragging) classes.push("is-dragging");
  if (flownOut) classes.push("is-open");
  const { style: tintStyle, ...tintAttributes } = usePanelTint(id) ?? {};
  const frameRef = useRef(null);
  useStillWhenReplaced(frameRef);
  return (
    <div
      ref={frameRef}
      className={classes.join(" ")}
      data-panel={id}
      {...tintAttributes}
      style={{
        ...(height && { "--dock-weight": height }),
        ...tintStyle,
      }}
      onPointerDown={(event) => {
        if (isTitlePress(event.target)) dock.startMove(event, id);
      }}
    >
      {children}
      <button
        type="button"
        className="dock-grip"
        aria-label={`Move the ${title} panel`}
        aria-describedby="dock-keys"
        title="Drag to move this panel"
        onPointerDown={(event) => {
          event.preventDefault();
          dock.startMove(event, id);
        }}
        onKeyDown={(event) => dock.handleGripKey(event, id)}
      />
      <div
        className="dock-height-handle"
        aria-hidden="true"
        title="Drag to resize. Double-click resets this column."
        onPointerDown={dock.startHeightResize}
        onDoubleClick={dock.resetHeights}
      />
    </div>
  );
}

/** The grab strip along a column's inner edge. */
export function ColumnResizer({ side, dock }) {
  return (
    <div
      className="dock-width-handle"
      aria-hidden="true"
      title="Drag to resize. Double-click to reset."
      onPointerDown={(event) => dock.startWidthResize(event, side)}
      onDoubleClick={() => resetColumnWidth(side)}
    />
  );
}

/** Shows where a dragged panel will land. */
export function DropIndicator({ indicator }) {
  if (!indicator) return null;
  const { kind, left, top, width, height } = indicator;
  return (
    <div
      className={`dock-drop dock-drop--${kind}`}
      style={{ left, top, width, height }}
      aria-hidden="true"
    />
  );
}

/** What the grips' keys do, read out by screen readers. */
export function DockKeysHelp() {
  return (
    <p id="dock-keys" hidden>
      Arrow keys move the panel, Left and Right to the other column. Shift with
      the arrow keys resizes it.
    </p>
  );
}

/**
 * The pointer and keyboard handlers for arranging panels. `columns` holds the
 * refs of the two column elements. Narrow screens (`compact`) keep their
 * drawers as they are.
 */
export function usePanelDock({ compact, columns }) {
  const [drag, setDrag] = useState(null);
  const [announcement, setAnnouncement] = useState("");

  const columnOf = (side) => columns[side].current;
  const sideOf = (frame) =>
    columnOf("left")?.contains(frame) ? "left" : "right";
  // Docked open: a column folded into a rail takes no panels.
  const isOpen = (column) =>
    Boolean(column) && !column.matches(".collapsed, .is-rail");

  // A press on a title doesn't stop text selection, so a double-click still
  // selects a word there (the IEC number in Navigation's title, say). Text a
  // press started selecting is let go once it becomes a drag.
  function startMove(event, id) {
    if (compact || event.button !== 0) return;
    // A panel flown out of a rail is arranged where it is docked.
    if (event.currentTarget.closest(".is-rail")) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let target; // Stays undefined until the press becomes a drag.
    followPointer(event, {
      onMove(moveEvent) {
        const travelled = Math.hypot(
          moveEvent.clientX - startX,
          moveEvent.clientY - startY,
        );
        if (target === undefined) {
          if (travelled < DRAG_THRESHOLD_PX) return;
          window.getSelection()?.removeAllRanges();
          markDragging("move");
        }
        target = findDropTarget(id, moveEvent.clientX, moveEvent.clientY);
        setDrag({ id, indicator: target?.indicator ?? null });
      },
      onEnd(endEvent) {
        markDragging(null);
        setDrag(null);
        if (endEvent.type === "pointerup" && target) {
          movePanel(id, target.side, target.beforeId);
        }
      },
    });
  }

  // The column nearest the pointer that is open, and the panel the dragged
  // one would land in front of there.
  function findDropTarget(id, x, y) {
    const open = SIDES.map((side) => ({ side, column: columnOf(side) })).filter(
      ({ column }) => isOpen(column),
    );
    if (open.length === 0) return null;
    const distance = ({ column }) => {
      const box = column.getBoundingClientRect();
      return Math.max(box.left - x, 0, x - box.right);
    };
    const { side, column } = open.reduce((nearest, entry) =>
      distance(entry) < distance(nearest) ? entry : nearest,
    );
    const others = visibleFrames(column).filter(
      (frame) => frame.dataset.panel !== id,
    );
    const before = others.find((frame) => {
      const box = frame.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    return {
      side,
      beforeId: before?.dataset.panel ?? null,
      indicator: dropIndicator(column, others, before),
    };
  }

  function handleGripKey(event, id) {
    const direction = KEY_DIRECTIONS[event.key];
    if (!direction || compact) return;
    event.preventDefault();
    // The arrow keys also move between exams. On a grip they are for the
    // panel.
    event.stopPropagation();
    const grip = event.currentTarget;
    const frame = grip.closest(".dock-frame");
    const resize = event.shiftKey;
    // Moving a panel moves its node, which takes focus from the grip.
    // flushSync puts the panel in its new place now, so focus can go back.
    flushSync(() => {
      if (resize) resizeByKey(frame, direction);
      else moveByKey(frame, id, direction);
    });
    grip.focus();
    setAnnouncement(
      resize ? describeSize(frame, direction) : describePlace(frame),
    );
  }

  function moveByKey(frame, id, direction) {
    const side = sideOf(frame);
    const frames = visibleFrames(columnOf(side));
    const index = frames.indexOf(frame);
    if (direction === "up" && index > 0) {
      movePanel(id, side, frames[index - 1].dataset.panel);
    } else if (direction === "down" && index < frames.length - 1) {
      movePanel(id, side, frames[index + 2]?.dataset.panel ?? null);
    } else if (direction === "left" || direction === "right") {
      const column = columnOf(direction);
      if (direction === side || !isOpen(column)) return;
      const landing = visibleFrames(column)[index];
      movePanel(id, direction, landing?.dataset.panel ?? null);
    }
  }

  function resizeByKey(frame, direction) {
    const side = sideOf(frame);
    const column = columnOf(side);
    if (direction === "left" || direction === "right") {
      // The arrow moves the column's inner edge.
      const wider = (direction === "right") === (side === "left");
      const width =
        column.getBoundingClientRect().width +
        (wider ? KEY_STEP_PX : -KEY_STEP_PX);
      setColumnWidth(side, width / uiScale(column));
      savePanelLayout();
      return;
    }
    // Up and Down move the panel's lower edge, or its upper edge when it is
    // the last panel in the column.
    const frames = resizableFrames(column);
    const index = frames.indexOf(frame);
    if (index === -1) return;
    const upper = frames[index + 1] ? frame : frames[index - 1];
    const lower = frames[index + 1] ?? frame;
    if (!upper) return;
    const delta = direction === "down" ? KEY_STEP_PX : -KEY_STEP_PX;
    const heights = measureHeights(column, upper, lower);
    setPanelHeights(splitHeights(heights, upper, lower, delta));
    savePanelLayout();
  }

  function describePlace(frame) {
    const side = sideOf(frame);
    const frames = visibleFrames(columnOf(side));
    const title = PANEL_TITLES[frame.dataset.panel];
    return `${title} panel: ${side} column, ${frames.indexOf(frame) + 1} of ${frames.length}`;
  }

  function describeSize(frame, direction) {
    if (direction === "left" || direction === "right") {
      const side = sideOf(frame);
      const width = columnOf(side).getBoundingClientRect().width;
      return `${side} column ${Math.round(width)} pixels wide`;
    }
    const title = PANEL_TITLES[frame.dataset.panel];
    const height = frame.getBoundingClientRect().height;
    return `${title} panel ${Math.round(height)} pixels tall`;
  }

  // The line under a panel moves its lower edge and the next panel's upper
  // edge together.
  function startHeightResize(event) {
    if (compact || event.button !== 0) return;
    const upper = event.currentTarget.closest(".dock-frame");
    const column = columnOf(sideOf(upper));
    const frames = resizableFrames(column);
    const index = frames.indexOf(upper);
    const lower = frames[index + 1];
    if (index === -1 || !lower) return;
    event.preventDefault();
    const startY = event.clientY;
    const heights = measureHeights(column, upper, lower);
    markDragging("rows");
    followPointer(event, {
      onMove: (moveEvent) =>
        setPanelHeights(
          splitHeights(heights, upper, lower, moveEvent.clientY - startY),
        ),
      onEnd() {
        markDragging(null);
        savePanelLayout();
      },
    });
  }

  function resetHeights(event) {
    resetColumnHeights(sideOf(event.currentTarget));
  }

  function startWidthResize(event, side) {
    if (compact || event.button !== 0) return;
    event.preventDefault();
    const column = columnOf(side);
    const startWidth = column.getBoundingClientRect().width;
    const startX = event.clientX;
    const scale = uiScale(column);
    markDragging("columns");
    followPointer(event, {
      onMove(moveEvent) {
        const dx = moveEvent.clientX - startX;
        const width = startWidth + (side === "left" ? dx : -dx);
        setColumnWidth(side, width / scale);
      },
      onEnd() {
        markDragging(null);
        savePanelLayout();
      },
    });
  }

  return {
    drag,
    announcement,
    startMove,
    handleGripKey,
    startHeightResize,
    resetHeights,
    startWidthResize,
  };
}

/** A press on a panel's title row, other than on one of its controls. */
function isTitlePress(target) {
  const title = target.closest(".side-panel > h2");
  const control = target.closest(CONTROLS);
  return Boolean(title) && !(control && title.contains(control));
}

/**
 * Follows the pressed pointer on the element that got the press, until it
 * lifts or is cancelled, or Escape is pressed (which ends a move without
 * moving).
 */
function followPointer(event, { onMove, onEnd }) {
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

// While a drag lasts, the whole page shows its cursor and selects no text
// (see PanelDock.css).
function markDragging(kind) {
  if (kind) document.body.dataset.panelDrag = kind;
  else delete document.body.dataset.panelDrag;
}

/** The column's panels that are showing, top to bottom. */
function visibleFrames(column) {
  return [...column.querySelectorAll(".dock-frame")].filter((frame) =>
    frame.querySelector(".side-panel"),
  );
}

/** Those whose height can change: a folded card stays the height of its title. */
function resizableFrames(column) {
  return visibleFrames(column).filter(
    (frame) => !frame.querySelector(".side-panel.is-folded"),
  );
}

// Panels that never grow past their rows, so no empty room opens under them.
const NO_TALLER_THAN_ROWS = new Set(["info"]);

/**
 * The heights of the two panels either side of a line, and of every panel in
 * their column that shares out spare height. Used as the panels' weights,
 * today's heights keep every other panel where it is while the line moves.
 */
function measureHeights(column, upper, lower) {
  const heights = {};
  for (const frame of visibleFrames(column)) {
    if (frame === upper || frame === lower || sharesSpareHeight(frame)) {
      heights[frame.dataset.panel] = frame.getBoundingClientRect().height;
    }
  }
  return heights;
}

/** Moves the line between two panels by `delta` px, within their limits. */
function splitHeights(heights, upper, lower, delta) {
  const upperId = upper.dataset.panel;
  const lowerId = lower.dataset.panel;
  const total = heights[upperId] + heights[lowerId];
  const lowest = Math.max(minHeight(upper), total - maxHeight(lower));
  const highest = Math.min(total - minHeight(lower), maxHeight(upper));
  const upperHeight = Math.min(
    highest,
    Math.max(lowest, heights[upperId] + delta),
  );
  return {
    ...heights,
    [upperId]: Math.round(upperHeight),
    [lowerId]: Math.round(total - upperHeight),
  };
}

/**
 * Where a dragged panel would land: a line between two panels, or the whole
 * column when it has no others. An empty column is 0 wide, so that mark
 * spills a little to either side.
 */
function dropIndicator(column, frames, before) {
  const box = column.getBoundingClientRect();
  if (frames.length === 0) {
    return {
      kind: "column",
      left: box.left - 3,
      top: box.top,
      width: box.width + 6,
      height: box.height,
    };
  }
  const gap = parseFloat(getComputedStyle(column).rowGap) || 0;
  const y = before
    ? before.getBoundingClientRect().top - gap / 2
    : frames.at(-1).getBoundingClientRect().bottom + gap / 2;
  return {
    kind: "line",
    left: box.left,
    top: y - 1.5,
    width: box.width,
    height: 3,
  };
}

function sharesSpareHeight(frame) {
  return parseFloat(getComputedStyle(frame).flexGrow) > 0;
}

// Only a length in px counts: a percentage or min() resolves in the browser,
// and CSS still keeps the panel above it.
function minHeight(frame) {
  const { minHeight: value } = getComputedStyle(frame);
  return value.endsWith("px") ? parseFloat(value) : 0;
}

// The height that shows all of a panel's rows: today's height plus what its
// scrolling body hides.
function maxHeight(frame) {
  if (!NO_TALLER_THAN_ROWS.has(frame.dataset.panel)) return Infinity;
  const body = frame.querySelector(".side-panel .wrapper");
  const hidden = body ? body.scrollHeight - body.clientHeight : 0;
  return frame.getBoundingClientRect().height + hidden;
}

function uiScale(element) {
  const scale = parseFloat(
    getComputedStyle(element).getPropertyValue("--ui-scale"),
  );
  return scale || 1;
}

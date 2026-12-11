import React, { useEffect, useLayoutEffect, useRef, useState } from "react";

// Status colours match the tiles' status dots. An exam whose details haven't
// loaded yet stays the bare track.
const STATUS_COLORS = {
  done: "var(--nav-done)",
  skipped: "var(--nav-skipped)",
  pending: "var(--nav-pending)",
};

const STATUS_WORDS = {
  done: "Done",
  skipped: "Skipped",
  pending: "Pending",
};

// Up to this many exams, thin gaps show where one ends and the next starts.
const MOST_WITH_GAPS = 60;

// Trackpads send many small wheel events: one step per this much scroll.
const WHEEL_STEP = 40;

// The gap between the bar and the picture of the exam under the pointer, and
// the least room the picture keeps from the window's edges, in px.
const PREVIEW_GAP_PX = 8;
const EDGE_PX = 8;

/** Neighbouring exams with the same status, as one run each. */
function statusRuns(ids, statusOf) {
  const runs = [];
  ids.forEach((id, index) => {
    const status = statusOf(id) ?? null;
    const last = runs[runs.length - 1];
    if (last && last.status === status) {
      last.end = index + 1;
    } else {
      runs.push({ status, start: index, end: index + 1 });
    }
  });
  return runs;
}

/** The runs as one gradient, so a long list is still a single element. */
function trackBackground(runs, total) {
  const percent = (index) => `${(index / total) * 100}%`;
  const stops = runs.map(({ status, start, end }) => {
    const color = STATUS_COLORS[status] ?? "transparent";
    return `${color} ${percent(start)} ${percent(end)}`;
  });
  return `linear-gradient(to right, ${stops.join(", ")})`;
}

function indexAtPointer(event, element, total) {
  const rect = element.getBoundingClientRect();
  const share = (event.clientX - rect.left) / rect.width;
  return Math.min(total - 1, Math.max(0, Math.floor(share * total)));
}

function centreOf(index, total) {
  return `${((index + 0.5) / total) * 100}%`;
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/**
 * Puts the picture under the exam's place on the bar, or over the bar when
 * there's no room below, and inside the window.
 */
function placePreview(preview, track, index, total) {
  const bar = track.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = preview;
  const centre = bar.left + ((index + 0.5) / total) * bar.width;
  const below = bar.bottom + PREVIEW_GAP_PX;
  const fitsBelow = below + height <= window.innerHeight - EDGE_PX;
  const top = fitsBelow ? below : bar.top - PREVIEW_GAP_PX - height;
  const left = clamp(
    centre - width / 2,
    EDGE_PX,
    window.innerWidth - EDGE_PX - width,
  );
  preview.style.left = `${left}px`;
  preview.style.top = `${top}px`;
}

/**
 * The picture of the exam under the pointer, while hovering or dragging. A
 * popover, so the side panel doesn't clip it; the pointer passes through it.
 */
function TrackPreview({ trackRef, index, total, children }) {
  const previewRef = useRef(null);
  const shown = index != null && children != null;

  useLayoutEffect(() => {
    const preview = previewRef.current;
    if (!preview) return;
    if (!shown) {
      if (preview.matches(":popover-open")) preview.hidePopover();
      return;
    }
    if (!preview.matches(":popover-open")) preview.showPopover();
    placePreview(preview, trackRef.current, index, total);
  }, [shown, index, total, trackRef]);

  return (
    <div
      ref={previewRef}
      className="exam-track__preview"
      popover="manual"
      aria-hidden="true"
    >
      {shown && children}
    </div>
  );
}

/**
 * The list as a bar, one segment per exam in list order, coloured by status,
 * with a thumb on the open exam. Hovering or dragging shows which exam is
 * under the pointer (`onPreview`), and its picture under the bar
 * (`renderPreview`, given the exam's id). While dragging, the exam under
 * the pointer opens in the viewer (`onDragOpen`) once the pointer has stayed
 * on it `dragOpenDelayMs` (at 0, every exam passed opens); letting go opens
 * the exam under it (`onPick`). The wheel and the arrow keys step one exam
 * at a time. Without `onPick` it only shows.
 */
export default function ExamListTrack({
  ids,
  current,
  statusOf,
  onPick,
  onPreview,
  renderPreview,
  onDragOpen,
  dragOpenDelayMs = 0,
}) {
  const total = ids.length;
  const at = ids.indexOf(current);
  const trackRef = useRef(null);
  const [hovered, setHovered] = useState(null);
  // While dragging, the thumb follows the pointer.
  const [dragging, setDragging] = useState(false);
  const draggingRef = useRef(false);
  // Whether this drag has opened an exam: letting go then always picks, so
  // what picking does besides opening (a narrow screen's drawer closes)
  // still happens.
  const openedWhileDraggingRef = useRef(false);

  // The exam under the pointer during a drag opens, after the pause if any.
  const dragTargetId = dragging && hovered != null ? ids[hovered] : undefined;
  useEffect(() => {
    if (!onDragOpen || dragTargetId === undefined) return undefined;
    if (dragTargetId === current) return undefined;
    const open = () => {
      openedWhileDraggingRef.current = true;
      onDragOpen(dragTargetId);
    };
    if (dragOpenDelayMs <= 0) {
      open();
      return undefined;
    }
    const timer = setTimeout(open, dragOpenDelayMs);
    return () => clearTimeout(timer);
  }, [dragTargetId, current, onDragOpen, dragOpenDelayMs]);

  const preview = (index) => {
    setHovered(index);
    onPreview?.(index);
  };

  const pick = (index) => {
    if (index == null || index < 0 || index >= total) return;
    if (ids[index] !== current) onPick?.(ids[index]);
  };

  // React's wheel listener is passive, so it can't stop the panel scrolling.
  const stepRef = useRef(null);
  // With the open exam not in this list (a search), any step goes to its first.
  stepRef.current = (delta) => pick(at < 0 ? 0 : at + delta);
  useEffect(() => {
    const element = trackRef.current;
    if (!element || !onPick) return undefined;
    let scrolled = 0;
    const onWheel = (event) => {
      event.preventDefault();
      scrolled += event.deltaY || event.deltaX;
      if (Math.abs(scrolled) < WHEEL_STEP) return;
      stepRef.current(Math.sign(scrolled));
      scrolled = 0;
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [onPick]);

  if (total === 0) return null;

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    // Not a panel drag (PanelDock) or a text selection.
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.focus();
    draggingRef.current = true;
    openedWhileDraggingRef.current = false;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    preview(indexAtPointer(event, event.currentTarget, total));
  };
  const onPointerMove = (event) => {
    preview(indexAtPointer(event, event.currentTarget, total));
  };
  const onPointerUp = (event) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    const index = indexAtPointer(event, event.currentTarget, total);
    if (openedWhileDraggingRef.current) {
      openedWhileDraggingRef.current = false;
      onPick?.(ids[index]);
    } else {
      pick(index);
    }
  };
  const onPointerLeave = () => {
    if (!draggingRef.current) preview(null);
  };
  const onLostPointerCapture = () => {
    draggingRef.current = false;
    setDragging(false);
    preview(null);
  };

  const keySteps = {
    ArrowLeft: -1,
    ArrowDown: -1,
    ArrowRight: 1,
    ArrowUp: 1,
  };
  const onKeyDown = (event) => {
    if (event.key in keySteps) {
      pick(at < 0 ? 0 : at + keySteps[event.key]);
    } else if (event.key === "Home") {
      pick(0);
    } else if (event.key === "End") {
      pick(total - 1);
    } else {
      return;
    }
    event.preventDefault();
  };

  const interactive = Boolean(onPick);
  const thumbAt = dragging && hovered != null ? hovered : at;
  const status = at >= 0 ? STATUS_WORDS[statusOf(current)] : null;
  const previewId = hovered != null ? ids[hovered] : undefined;
  return (
    <div
      ref={trackRef}
      className={`exam-track${interactive ? " is-interactive" : ""}${
        dragging ? " is-dragging" : ""
      }`}
      style={{ "--exam-count": total }}
      {...(interactive && {
        role: "slider",
        tabIndex: 0,
        "aria-label": "Exam in this list",
        "aria-valuemin": 1,
        "aria-valuemax": total,
        "aria-valuenow": at >= 0 ? at + 1 : undefined,
        "aria-valuetext":
          at >= 0
            ? `Exam ${at + 1} of ${total}${status ? `, ${status}` : ""}`
            : undefined,
        onPointerDown,
        onPointerMove,
        onPointerUp,
        onPointerLeave,
        onLostPointerCapture,
        onKeyDown,
      })}
    >
      <div
        className={`exam-track__bar${total <= MOST_WITH_GAPS ? " has-gaps" : ""}`}
        style={{
          backgroundImage: trackBackground(statusRuns(ids, statusOf), total),
        }}
      />
      {!dragging && hovered != null && hovered !== at && (
        <span
          className="exam-track__hover"
          style={{ left: centreOf(hovered, total) }}
        />
      )}
      {thumbAt >= 0 && (
        <span
          className="exam-track__thumb"
          style={{ left: centreOf(thumbAt, total) }}
        />
      )}
      {interactive && renderPreview && (
        <TrackPreview trackRef={trackRef} index={hovered} total={total}>
          {previewId !== undefined ? renderPreview(previewId) : null}
        </TrackPreview>
      )}
    </div>
  );
}

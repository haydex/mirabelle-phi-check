import React, { useEffect, useRef, useState } from "react";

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

/**
 * The list as a bar, one segment per exam in list order, coloured by status,
 * with a thumb on the open exam. Hovering or dragging shows which exam is
 * under the pointer (`onPreview`); letting go opens it. The wheel and the
 * arrow keys step one exam at a time. Without `onPick` it only shows.
 */
export default function ExamListTrack({
  ids,
  current,
  statusOf,
  onPick,
  onPreview,
}) {
  const total = ids.length;
  const at = ids.indexOf(current);
  const trackRef = useRef(null);
  const [hovered, setHovered] = useState(null);
  // While dragging, the thumb follows the pointer; the exam opens on release.
  const [dragging, setDragging] = useState(false);
  const draggingRef = useRef(false);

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
    pick(indexAtPointer(event, event.currentTarget, total));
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
    </div>
  );
}

/**
 * A slice-position scrollbar for a 2D (orthographic) viewport.
 *
 * Draws a thin vertical track down the right edge of the pane with a thumb that
 * shows how far through the stack the current slice is — the "where did we
 * scroll to" indicator. The thumb tracks every scroll (it repositions on each
 * IMAGE_RENDERED, the same signal the box overlays use, so wheel-scroll, MPR
 * crosshair jumps, and programmatic scrolls all move it), and it's draggable so
 * the user can scrub through slices directly.
 *
 * Top of the track is slice 0, bottom is the last slice — index order, matching
 * viewport.getSliceIndex().
 *
 * Also an always-visible "N / total" slice counter for the pane's corner
 * (attachSliceCounter); the scrollbar's own label only shows on hover.
 */

import { Enums } from "@cornerstonejs/core";

import { attachSliceHoverStrip } from "@/lib/sliceHoverStrip";

const SCROLLBAR_CLASS = "viewport-slice-scrollbar";
const THUMB_CLASS = "viewport-slice-scrollbar-thumb";
const LABEL_CLASS = "viewport-slice-scrollbar-label";
const COUNTER_CLASS = "viewport-slice-counter";

// Smallest the thumb is allowed to get on a deep stack, so it stays grabbable.
const MIN_THUMB_PX = 24;

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

// Current slice index and total, or null while the volume isn't ready (the
// helpers read the camera's slice range, which is undefined before load).
function readSlicePosition(viewport) {
  const total = viewport.getNumberOfSlices?.();
  const index = viewport.getSliceIndex?.();
  if (!Number.isFinite(total) || total < 2 || !Number.isFinite(index)) {
    return null;
  }
  return { index, total };
}

/**
 * Attach a slice scrollbar to a 2D viewport's element. Returns a detach
 * function; call it before re-attaching (volume change) and on unmount.
 */
export function attachSliceScrollbar(viewport, element) {
  const track = document.createElement("div");
  track.className = SCROLLBAR_CLASS;
  // Authored navigation target only; no slice or exam values enter the guide.
  track.dataset.curatorTarget = "slices";
  track.tabIndex = 0;
  track.setAttribute("role", "slider");
  track.setAttribute("aria-label", "Slice");
  track.setAttribute("aria-orientation", "vertical");
  track.setAttribute("aria-valuemin", "1");

  const thumb = document.createElement("div");
  thumb.className = THUMB_CLASS;
  track.appendChild(thumb);

  const label = document.createElement("div");
  label.className = LABEL_CLASS;
  thumb.appendChild(label);

  element.appendChild(track);

  const update = () => {
    const position = readSlicePosition(viewport);
    if (!position) {
      track.style.display = "none";
      return;
    }
    track.style.display = "block";

    const { index, total } = position;
    track.setAttribute("aria-valuemax", String(total));
    track.setAttribute("aria-valuenow", String(index + 1));
    // Thumb height is one slice's share of the track, floored at MIN_THUMB_PX
    // so it stays grabbable; expressed as a % of the track's own height.
    const trackHeight = track.clientHeight || 1;
    const thumbPct = clamp(
      Math.max(100 / total, (MIN_THUMB_PX / trackHeight) * 100),
      0,
      100,
    );
    // index / (total - 1) maps the first slice to the top and the last to the
    // bottom; scaled by the leftover travel so the thumb never overflows.
    const fraction = index / (total - 1);
    const topPct = fraction * (100 - thumbPct);
    thumb.style.height = `${thumbPct}%`;
    thumb.style.top = `${topPct}%`;
    label.textContent = `${index + 1} / ${total}`;
  };

  // Scrub: map the pointer's Y within the track to a target slice, keeping the
  // grab offset so grabbing the thumb doesn't jump it. Scroll by the index
  // delta — getSliceIndex is the source of truth, so update() re-syncs after.
  let grabOffsetPx = 0;
  let activePointerId = null;

  const scrubToPointer = (clientY) => {
    const position = readSlicePosition(viewport);
    if (!position) {
      return;
    }
    const rect = track.getBoundingClientRect();
    const thumbHeightPx = thumb.getBoundingClientRect().height;
    const travel = Math.max(rect.height - thumbHeightPx, 1);
    // Convert the pointer (minus where it grabbed the thumb) to the thumb's top,
    // then to a 0..1 fraction of the available travel.
    const top = clientY - grabOffsetPx - rect.top;
    const fraction = clamp(top / travel, 0, 1);
    const target = Math.round(fraction * (position.total - 1));
    // A stack's scroll is still on its way when the next pointer move comes: measure
    // from where it's heading, or a fast drag overshoots.
    const delta =
      target - (viewport.getTargetImageIdIndex?.() ?? position.index);
    if (delta !== 0) {
      viewport.scroll(delta);
    }
  };

  const onPointerMove = (event) => {
    if (event.pointerId !== activePointerId) return;
    event.preventDefault();
    scrubToPointer(event.clientY);
  };

  const endDrag = () => {
    const pointerId = activePointerId;
    activePointerId = null;
    track.classList.remove("dragging");
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    if (pointerId !== null && track.hasPointerCapture?.(pointerId)) {
      track.releasePointerCapture(pointerId);
    }
  };

  const onPointerUp = (event) => {
    if (event.pointerId !== activePointerId) return;
    endDrag();
  };

  const onPointerDown = (event) => {
    // Left button only; leave right/middle for the viewport's pan/zoom tools.
    if (event.button !== 0 || activePointerId !== null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    activePointerId = event.pointerId;
    track.setPointerCapture?.(event.pointerId);
    // If the grab landed on the thumb, keep the offset so it doesn't jump;
    // clicking the bare track jumps the thumb centre to the pointer.
    const thumbRect = thumb.getBoundingClientRect();
    const onThumb =
      event.clientY >= thumbRect.top && event.clientY <= thumbRect.bottom;
    grabOffsetPx = onThumb
      ? event.clientY - thumbRect.top
      : thumbRect.height / 2;
    track.classList.add("dragging");
    scrubToPointer(event.clientY);
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  const onKeyDown = (event) => {
    const position = readSlicePosition(viewport);
    if (!position) return;
    const current = viewport.getTargetImageIdIndex?.() ?? position.index;
    const target = {
      ArrowUp: current - 1,
      ArrowDown: current + 1,
      PageUp: current - 10,
      PageDown: current + 10,
      Home: 0,
      End: position.total - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    viewport.scroll(clamp(target, 0, position.total - 1) - current);
  };

  // Cornerstone listens for mouse/touch starts on the containing viewport.
  // Scrubbing the rail must not also start its drawing or window/level tool.
  const stopViewportGesture = (event) => {
    if (event.type === "mousedown" && event.button !== 0) return;
    event.stopPropagation();
  };
  track.addEventListener("pointerdown", onPointerDown);
  track.addEventListener("lostpointercapture", onPointerUp);
  track.addEventListener("mousedown", stopViewportGesture);
  track.addEventListener("touchstart", stopViewportGesture, { passive: true });
  track.addEventListener("keydown", onKeyDown);
  element.addEventListener(Enums.Events.IMAGE_RENDERED, update);
  update();
  // Hovering the track opens a column of every slice's thumbnail beside it.
  const detachStrip = attachSliceHoverStrip(
    viewport,
    element,
    track,
    () => activePointerId !== null,
  );

  return () => {
    detachStrip();
    element.removeEventListener(Enums.Events.IMAGE_RENDERED, update);
    endDrag();
    track.removeEventListener("pointerdown", onPointerDown);
    track.removeEventListener("lostpointercapture", onPointerUp);
    track.removeEventListener("mousedown", stopViewportGesture);
    track.removeEventListener("touchstart", stopViewportGesture);
    track.removeEventListener("keydown", onKeyDown);
    track.remove();
  };
}

/**
 * Attach an always-visible "N / total" slice counter to a 2D viewport's
 * element. Like the scrollbar, it's hidden while there's a single slice and
 * kept in step on every IMAGE_RENDERED, so it follows the wheel, the keys,
 * scrubbing and cine alike. Returns a detach function.
 */
export function attachSliceCounter(viewport, element) {
  const counter = document.createElement("div");
  counter.className = COUNTER_CLASS;
  element.appendChild(counter);

  const update = () => {
    const position = readSlicePosition(viewport);
    if (!position) {
      counter.style.display = "none";
      return;
    }
    counter.style.display = "block";
    counter.textContent = `${position.index + 1} / ${position.total}`;
  };

  element.addEventListener(Enums.Events.IMAGE_RENDERED, update);
  update();

  return () => {
    element.removeEventListener(Enums.Events.IMAGE_RENDERED, update);
    counter.remove();
  };
}

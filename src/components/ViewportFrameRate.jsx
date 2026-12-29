/**
 * How fast the 3D pane draws while its view moves, under its turning speed:
 * frames a second, and what moves it. By hand that is Rotate, Pan or Zoom,
 * and Turning is the pane turning by itself. Once the view stops, the last
 * speed by hand stays, dimmed, until the view moves again.
 *
 * Only frames drawn because the view moved count, so a pane that draws again
 * for something else, a slice arriving or a mask box, doesn't pass for
 * moving. Nor is a pause of the hand slowness: a long gap with screen frames
 * in it that had nothing to draw is left out. A long gap without, a frame
 * the page took long over, counts, as that is a stumble. It counts what the
 * pane really drew, so it says the same for both viewers. A pane draws at
 * most once each time the screen refreshes: 60 times a second on most
 * screens, 120 on a MacBook's.
 *
 * Where the Native pane draws its moving view with fewer pixels to keep up
 * (the engine's movingSize.js), the size follows the speed: "33% size" is a
 * third of the pane along each side. A view drawn in full says nothing more.
 *
 * Settings > 3D > Frame rate on 3D pictures hides it, with the label of
 * every other 3D picture (FrameRateTag); hidden, nothing is followed.
 */
import React, { useEffect, useRef, useState } from "react";

import { Enums } from "@/engine/enums";
import { useFrameRateShown } from "@/features/settings/settingsStore";

import "./ViewportFrameRate.css";

// What moves the view, the strongest first: a frame that zooms and pans is
// a zoom.
const MOTIONS = ["Zoom", "Rotate", "Pan", "Turning"];
const BY_HAND = new Set(["Zoom", "Rotate", "Pan"]);
// The speed is that of the last second of moving frames, shown four times a
// second.
const COUNTED_MS = 1000;
const UPDATE_MS = 250;
// A motion by hand keeps its name this long, before Turning comes back.
const HAND_HOLD_MS = 1000;
// With no moving frame for this long, the view has stopped.
const STOPPED_MS = 1000;
// A move of a few frames (a corner button, a jump to a PHI mark) has no
// speed to speak of.
const FEWEST_GAPS = 3;
// A gap between two moving frames longer than this, with screen frames in it
// that had nothing to draw, is the hand pausing. A shorter one is what the
// view looks like as it moves: a few frames a second, for a wheel that
// moves the view a step a click.
const PAUSE_MS = 100;
// Cameras closer than this are the same: directions, and places and sizes
// in millimetres. Cornerstone sends camera events with rounding's
// differences, a few millionths of a millimetre, when nothing moved.
const SAME_DIRECTION = 1e-6;
const SAME_PLACE_MM = 1e-3;

const HINT =
  "Frames drawn a second while the view moves. Your screen's refresh rate is the most it can show.";
const SIZE_HINT =
  "The size is how much of the pane's pixels, along each side, the view is drawn with while it moves, to keep up. It is in full again when it stops. Settings > 3D > 3D view while it moves.";

const isSame = (one, other, within) =>
  one.every((value, axis) => Math.abs(value - other[axis]) < within);

// What moved the view from one camera to the next, or null for nothing.
function motionOf(before, after, isTurning) {
  if (!before || !after) return null;
  const scaled = Math.abs(after.parallelScale - before.parallelScale);
  if (scaled >= SAME_PLACE_MM) return "Zoom";
  const turned =
    !isSame(before.viewPlaneNormal, after.viewPlaneNormal, SAME_DIRECTION) ||
    !isSame(before.viewUp, after.viewUp, SAME_DIRECTION);
  if (turned) return isTurning ? "Turning" : "Rotate";
  if (!isSame(before.focalPoint, after.focalPoint, SAME_PLACE_MM)) {
    return "Pan";
  }
  // Nearer along the line of sight: how a camera with depth zooms.
  if (!isSame(before.position, after.position, SAME_PLACE_MM)) return "Zoom";
  return null;
}

function stronger(motion, other) {
  if (!motion || !other) return motion ?? other;
  return MOTIONS.indexOf(other) < MOTIONS.indexOf(motion) ? other : motion;
}

// The screen frame it is, by when it started: the same for all done in it.
const thisScreenFrame = () => document.timeline.currentTime;

/**
 * Follows the pane's moving frames, and tells `onShown` what to show: four
 * times a second while the view moves, and once more when it stops. Nothing
 * runs while it is still.
 *
 * @param {HTMLElement} element The pane, which its events fire on.
 * @param {() => boolean} isTurning Whether the pane is turning by itself.
 * @param {(shown: object) => void} onShown Given { motion, fps, isMoving,
 *   speeds, size }: `speeds` holds the last speed of each motion, and `size`
 *   is the share of each side the last moving frame was drawn with.
 * @returns {() => void} Stops following.
 */
function watchSpeed(element, isTurning, onShown) {
  // What moved the view since the last frame drawn.
  let moved = null;
  // The screen frame the last moving frame was drawn in.
  let lastDrawn = null;
  // The gaps between moving frames, of the last second: { at, ms }.
  let gaps = [];
  // The last two screen frames, while the view moves.
  let screenFrames = [];
  let motion = null;
  let handMotion = null;
  let handMotionAt = 0;
  // The share of each side the last moving frame was drawn with.
  let size = 1;
  const speeds = {};
  let ticker = 0;
  let timer = null;

  const tick = (time) => {
    screenFrames = [screenFrames[screenFrames.length - 1], time];
    ticker = requestAnimationFrame(tick);
  };
  // Whether the hand paused between two moving frames (see PAUSE_MS).
  const pausedBetween = (from, to) =>
    to - from > PAUSE_MS &&
    screenFrames.some((time) => time > from && time < to);

  function stop() {
    cancelAnimationFrame(ticker);
    clearInterval(timer);
    ticker = 0;
    timer = null;
    lastDrawn = null;
    gaps = [];
    screenFrames = [];
  }

  function update() {
    const now = performance.now();
    gaps = gaps.filter(({ at }) => at >= now - COUNTED_MS);
    if (lastDrawn === null || now - lastDrawn > STOPPED_MS) {
      stop();
      const rested = BY_HAND.has(motion) ? motion : handMotion;
      onShown({ motion: rested, fps: speeds[rested], isMoving: false, speeds });
      return;
    }
    if (gaps.length < FEWEST_GAPS) return;
    const tookMs = gaps.reduce((sum, { ms }) => sum + ms, 0);
    const fps = Math.round((gaps.length * 1000) / tookMs);
    const isHandHeld = handMotion && now - handMotionAt < HAND_HOLD_MS;
    const shown = isHandHeld ? handMotion : motion;
    speeds[shown] = fps;
    onShown({
      motion: shown,
      fps,
      isMoving: true,
      speeds: { ...speeds },
      size,
    });
  }

  const onCamera = ({ detail }) => {
    const motionNow = motionOf(
      detail?.previousCamera,
      detail?.camera,
      isTurning(),
    );
    moved = stronger(moved, motionNow);
  };

  const onDrawn = ({ detail }) => {
    if (!moved) return;
    // Only the Native pane says: Cornerstone's always draws in full.
    size = detail?.sideShare ?? 1;
    const now = thisScreenFrame();
    const isNext =
      lastDrawn !== null && now > lastDrawn && !pausedBetween(lastDrawn, now);
    if (isNext) gaps.push({ at: now, ms: now - lastDrawn });
    lastDrawn = now;
    motion = moved;
    if (BY_HAND.has(moved)) {
      handMotion = moved;
      handMotionAt = now;
    }
    moved = null;
    ticker ||= requestAnimationFrame(tick);
    timer ??= setInterval(update, UPDATE_MS);
  };

  element.addEventListener(Enums.Events.CAMERA_MODIFIED, onCamera);
  element.addEventListener(Enums.Events.IMAGE_RENDERED, onDrawn);
  return () => {
    element.removeEventListener(Enums.Events.CAMERA_MODIFIED, onCamera);
    element.removeEventListener(Enums.Events.IMAGE_RENDERED, onDrawn);
    stop();
  };
}

// The hint: the last speed of each motion, then what the numbers mean.
function hintOf(speeds = {}, isSmaller = false) {
  const known = MOTIONS.filter((motion) => speeds[motion] !== undefined).map(
    (motion) => `${motion} ${speeds[motion]} fps`,
  );
  const meaning = isSmaller ? `${HINT}\n${SIZE_HINT}` : HINT;
  return known.length > 0 ? `${known.join(" · ")}\n${meaning}` : meaning;
}

// " · 33% size" while the view moves with fewer pixels, and nothing in full.
const sizeNoteOf = (shown) =>
  shown.isMoving && shown.size < 1
    ? ` · ${Math.round(shown.size * 100)}% size`
    : "";

function FrameRateLabel({ elementRef, turning }) {
  const [shown, setShown] = useState(null);
  const turningRef = useRef(turning);
  useEffect(() => {
    turningRef.current = turning;
  }, [turning]);
  useEffect(() => {
    const element = elementRef.current;
    if (!element) return undefined;
    return watchSpeed(element, () => turningRef.current, setShown);
  }, [elementRef]);

  const hasSpeed = Boolean(shown?.motion) && shown.fps !== undefined;
  const className = [
    "viewport-frame-rate",
    hasSpeed && !shown.isMoving ? "is-resting" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const sizeNote = hasSpeed ? sizeNoteOf(shown) : "";
  return (
    <div className={className} title={hintOf(shown?.speeds, sizeNote !== "")}>
      {hasSpeed ? `${shown.motion} ${shown.fps} fps${sizeNote}` : "Still"}
    </div>
  );
}

/**
 * @param {object} props
 * @param {{ current: HTMLElement | null }} props.elementRef The pane.
 * @param {boolean} props.turning Whether the pane is turning by itself.
 */
function ViewportFrameRate({ elementRef, turning }) {
  const isShown = useFrameRateShown();
  if (!isShown) return null;
  return <FrameRateLabel elementRef={elementRef} turning={turning} />;
}

export default ViewportFrameRate;

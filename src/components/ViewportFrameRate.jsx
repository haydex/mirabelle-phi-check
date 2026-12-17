/**
 * How many frames a second the 3D pane is drawing, under its turning speed.
 *
 * It counts the pictures the pane really drew, so it says the same for both
 * viewers. A pane draws at most once for each time the screen refreshes: 60 a
 * second on most screens, 120 on a MacBook's own. With nothing moving, no
 * frames are drawn and it says so.
 */
import React, { useEffect, useState } from "react";

import { Enums } from "@/engine/enums";

import "./ViewportFrameRate.css";

// The frames counted are those of this long, so a view drawn as slowly as once
// a second still has a rate.
const COUNTED_MS = 2000;
const UPDATE_MS = 500;

const HINT =
  "Frames drawn a second. Your screen's refresh rate is the most it can show.";

/** Frames a second from the times they were drawn at, or null for too few. */
function rateOf(drawnAt) {
  if (drawnAt.length < 2) return null;
  const tookMs = drawnAt[drawnAt.length - 1] - drawnAt[0];
  return Math.round(((drawnAt.length - 1) * 1000) / tookMs);
}

// Tells `onRate` the rate twice a second while the pane draws, and null once
// it has stopped. Nothing runs while the pane is still.
function watchFrameRate(element, onRate) {
  let drawnAt = [];
  let timer = null;
  const update = () => {
    const oldest = performance.now() - COUNTED_MS;
    drawnAt = drawnAt.filter((time) => time >= oldest);
    const rate = rateOf(drawnAt);
    onRate(rate);
    if (rate !== null) return;
    clearInterval(timer);
    timer = null;
  };
  const onDrawn = () => {
    drawnAt.push(performance.now());
    timer ??= setInterval(update, UPDATE_MS);
  };
  element.addEventListener(Enums.Events.IMAGE_RENDERED, onDrawn);
  return () => {
    element.removeEventListener(Enums.Events.IMAGE_RENDERED, onDrawn);
    clearInterval(timer);
  };
}

/** @param {{ elementRef: { current: HTMLElement | null } }} props the pane */
function ViewportFrameRate({ elementRef }) {
  const [rate, setRate] = useState(null);
  useEffect(() => {
    const element = elementRef.current;
    if (!element) return undefined;
    return watchFrameRate(element, setRate);
  }, [elementRef]);
  return (
    <div className="viewport-frame-rate" title={HINT}>
      {rate === null ? "Still" : `${rate} fps`}
    </div>
  );
}

export default ViewportFrameRate;

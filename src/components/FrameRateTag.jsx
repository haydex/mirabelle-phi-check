/**
 * How fast a 3D picture is drawn, as a small label on it: the frames it drew
 * in the last second, or "Still" when it drew none. Settings > 3D > Frame
 * rate on 3D pictures hides every one of them, with the 3D pane's own label
 * (ViewportFrameRate, which also names what moves the view).
 *
 * Every one of these pictures draws only when something changes, so a
 * picture at rest has no speed, and one that turns by itself keeps to the
 * pace its own setting gives it (the Graphics quality's, for the home page's
 * figure and the Explorer's pictures).
 */
import React, { useEffect, useState } from "react";

import { useFrameRateShown } from "@/features/settings/settingsStore";
import { countDrawnIn, createDrawnCounter } from "@/lib/frameCounter";

import "./FrameRateTag.css";

// The label shows the last second's speed, twice a second.
const UPDATE_MS = 500;

/** The frames a second `counter` counted lately, or null for none. */
function useFramesASecond(counter) {
  const [fps, setFps] = useState(null);
  useEffect(() => {
    const read = () =>
      setFps(counter.read(document.timeline.currentTime)?.fps ?? null);
    const timer = setInterval(read, UPDATE_MS);
    return () => clearInterval(timer);
  }, [counter]);
  return fps;
}

function Tag({ counter, className }) {
  const fps = useFramesASecond(counter);
  const classes = ["frame-rate-tag", fps === null && "is-resting", className]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={classes} aria-hidden="true">
      {fps === null ? "Still" : `${fps} fps`}
    </span>
  );
}

/** Counts the frames drawn in the element while it is on the page. */
function DrawnTag({ elementRef, className }) {
  const [counter] = useState(createDrawnCounter);
  useEffect(() => {
    const element = elementRef.current;
    return element ? countDrawnIn(element, counter) : undefined;
  }, [elementRef, counter]);
  return <Tag counter={counter} className={className} />;
}

/**
 * The label of a picture that counts its own frames.
 *
 * @param {object} props
 * @param {{ read: (now: number) => { fps: number } | null }} props.counter -
 *   The picture's frames (lib/frameCounter).
 * @param {string} [props.className] - Where the picture puts it.
 */
export default function FrameRateTag({ counter, className }) {
  const shown = useFrameRateShown();
  return shown ? <Tag counter={counter} className={className} /> : null;
}

/**
 * The label of a picture drawn by one of the two renderers, which tell of
 * each frame on the element they draw in.
 *
 * @param {object} props
 * @param {{ current: HTMLElement | null }} props.elementRef - That element,
 *   on the page before this label is.
 * @param {string} [props.className] - Where the picture puts it.
 */
export function DrawnFrameRate({ elementRef, className }) {
  const shown = useFrameRateShown();
  return shown ? (
    <DrawnTag elementRef={elementRef} className={className} />
  ) : null;
}

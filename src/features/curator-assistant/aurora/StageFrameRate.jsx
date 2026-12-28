/**
 * How fast the Studio's stage draws the fruit: frames a second, and the time
 * she takes to work out and paint one. A screen shows at most its own refresh
 * rate (60 on most, 120 on some), so the time says how much room is left: at
 * 60 frames a second a frame may take 16 ms, the page's other work included.
 *
 * The time is the script's alone. The browser then lays her strokes down on
 * the graphics card, which is not timed here: few frames with a short time
 * mean it is that laying down that is slow on this computer.
 */
import React, { useEffect, useState } from "react";

// The speed is that of the last second of frames, shown twice a second.
const COUNTED_MS = 1000;
const UPDATE_MS = 500;
// Fewer frames than this in the last second have no speed to speak of.
const FEWEST_FRAMES = 3;

const HINT =
  "Frames drawn a second on this stage, and the time she takes to draw one. Your screen's refresh rate is the most it can show.";

/**
 * Counts the stage's frames. `note` takes each moving frame as it is drawn;
 * `read` gives the last second's `{ fps, work }`, or null when it stood still.
 */
export function createFrameCounter() {
  let frames = [];
  return {
    /** @param {number} time - The frame's own time, in milliseconds. */
    note(time, work) {
      frames.push({ time, work });
      const oldest = time - COUNTED_MS;
      if (frames[0].time < oldest) {
        frames = frames.filter((frame) => frame.time >= oldest);
      }
    },
    read(now) {
      const counted = frames.filter((frame) => frame.time >= now - COUNTED_MS);
      if (counted.length < FEWEST_FRAMES) return null;
      const span = counted[counted.length - 1].time - counted[0].time;
      const work = counted.reduce((sum, frame) => sum + frame.work, 0);
      return {
        fps: Math.round(((counted.length - 1) * 1000) / span),
        work: work / counted.length,
      };
    },
  };
}

const wholeOrTenth = (milliseconds) =>
  milliseconds < 10
    ? milliseconds.toFixed(1)
    : String(Math.round(milliseconds));

/**
 * @param {object} props
 * @param {ReturnType<typeof createFrameCounter>} props.counter
 * @param {boolean} props.still - The stage is paused, or motion is reduced.
 */
export default function StageFrameRate({ counter, still }) {
  const [speed, setSpeed] = useState(null);

  useEffect(() => {
    if (still) {
      setSpeed(null);
      return undefined;
    }
    const timer = setInterval(
      () => setSpeed(counter.read(document.timeline.currentTime)),
      UPDATE_MS,
    );
    return () => clearInterval(timer);
  }, [counter, still]);

  return (
    <p
      className={`aurora-studio-frame-rate${speed ? "" : " is-resting"}`}
      title={HINT}
    >
      {speed
        ? `${speed.fps} fps · ${wholeOrTenth(speed.work)} ms`
        : still
          ? "Paused"
          : "… fps"}
    </p>
  );
}

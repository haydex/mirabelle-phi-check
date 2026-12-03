/**
 * The Memory panel's "3D speed" section: how quickly the Native renderer's 3D
 * pane showed the exams opened last and what it had to do for each, how long
 * the graphics card takes over one frame, and which graphics card the browser
 * gives the pane (engine/volume3d/paneSpeed).
 *
 * It is there to be read out. A curator who finds the 3D pane slow can say
 * what these lines show on their own computer and exams, which tells a slow
 * graphics card from a 3D texture that wasn't kept, and both from an exam
 * that was still downloading.
 *
 * Numbers only: no exam is named here.
 */
import React, { useState } from "react";

import {
  graphicsCard,
  measureFrame,
  recentShowings,
} from "@/engine/volume3d/paneSpeed";

const ONE_SECOND_MS = 1000;
const ONE_MINUTE_MS = 60_000;
const ONE_HOUR_MS = 60 * ONE_MINUTE_MS;
// Past this many frames a second the number says nothing more.
const MOST_FRAMES_SAID = 500;
// What Measure gives with no 3D picture on screen.
const NO_PICTURE = Object.freeze({ frameMs: null });

/** A length of time for reading: "18 ms", "1.2 s". */
function formatDuration(ms) {
  if (ms >= ONE_SECOND_MS) return `${(ms / ONE_SECOND_MS).toFixed(1)} s`;
  if (ms < 1) return "under 1 ms";
  return `${Math.round(ms)} ms`;
}

function formatWhen(at, now) {
  const ago = Math.max(now - at, 0);
  if (ago < 5 * ONE_SECOND_MS) return "just now";
  if (ago < ONE_MINUTE_MS) return `${Math.floor(ago / ONE_SECOND_MS)} s ago`;
  if (ago < ONE_HOUR_MS) return `${Math.floor(ago / ONE_MINUTE_MS)} min ago`;
  return `${Math.floor(ago / ONE_HOUR_MS)} h ago`;
}

const formatCount = (count) => count.toLocaleString("en-US");

// What the 3D pane had to do before the picture showed.
function describeShowing({ slices, sentSlices, missingSlices }) {
  if (missingSlices > 0) {
    const here = formatCount(slices - missingSlices);
    return `Still downloading: ${here} of ${formatCount(slices)} slices were here`;
  }
  if (sentSlices === 0) return "Kept on the graphics card, nothing to send";
  return `${formatCount(sentSlices)} slices sent to the graphics card`;
}

function describeFrame(frame) {
  if (frame === null) return "One frame of the 3D view: not measured yet.";
  if (frame === NO_PICTURE) {
    return "There is no Native renderer 3D picture on screen to measure.";
  }
  const rate = Math.round(ONE_SECOND_MS / frame.frameMs);
  const rateText = rate > MOST_FRAMES_SAID ? `over ${MOST_FRAMES_SAID}` : rate;
  return `One frame of the 3D view: ${formatDuration(frame.frameMs)}, so the graphics card could draw ${rateText} a second.`;
}

function Showing({ showing, now }) {
  return (
    <li className="cache-speed-showing">
      <span className="cache-speed-time">
        {formatDuration(showing.readyMs)}
      </span>
      <span className="cache-speed-how">{describeShowing(showing)}</span>
      <span className="cache-speed-when">{formatWhen(showing.at, now)}</span>
    </li>
  );
}

/**
 * @param {object} props
 * @param {number} props.now the time the panel last read its numbers, which
 *   it does every second
 */
export default function CacheSpeed({ now }) {
  // Null until measured, NO_PICTURE when there was nothing to measure.
  const [frame, setFrame] = useState(null);
  const showings = recentShowings();
  const card = graphicsCard();

  return (
    <section className="cache-speed" aria-label="3D speed">
      <div className="cache-exams-heading">
        <h3>3D speed</h3>
      </div>
      <p className="cache-speed-intro">
        How long the 3D picture took once the 3D pane had the exam, newest
        first. Native renderer only.
      </p>
      {showings.length === 0 ? (
        <p className="cache-empty">
          Nothing yet. Open an exam with the Native renderer, and how long its
          3D picture took shows here.
        </p>
      ) : (
        <ul className="cache-speed-list">
          {showings.map((showing, index) => (
            <Showing
              key={`${showing.at}-${index}`}
              showing={showing}
              now={now}
            />
          ))}
        </ul>
      )}
      <div className="cache-speed-frame">
        <p aria-live="polite">{describeFrame(frame)}</p>
        <button
          type="button"
          className="cache-speed-measure"
          title="Draw the 3D view a few times and time it. The page stands still for a moment."
          onClick={() => setFrame(measureFrame() ?? NO_PICTURE)}
        >
          Measure
        </button>
      </div>
      <p className="cache-speed-card">
        Graphics card:{" "}
        {card ?? "known once the Native renderer has shown a 3D view"}
      </p>
    </section>
  );
}

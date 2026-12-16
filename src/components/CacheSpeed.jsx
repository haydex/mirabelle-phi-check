/**
 * The Memory panel's Graphics tab: how fast the Native renderer's 3D pane
 * draws on this computer. One frame's time on the graphics card with what it
 * means for turning the view, what the graphics card holds, how quickly the
 * exams opened last showed their 3D picture and what each took, and which
 * graphics card the browser gives the pane (engine/volume3d/paneSpeed).
 *
 * It is there to be read out. A curator who finds the 3D pane slow can say
 * what it shows on their own computer and exams, which tells a slow graphics
 * card from a 3D texture that wasn't kept, and both from an exam that was
 * still downloading.
 *
 * Numbers only: no exam is named here.
 */
import React, { useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import {
  frameSpeed,
  graphicsCard,
  measureFrame,
  recentShowings,
} from "@/engine/volume3d/paneSpeed";

import { RingGauge, splitReading } from "./PerfCharts";

const ONE_SECOND_MS = 1000;
const ONE_MINUTE_MS = 60_000;
const ONE_HOUR_MS = 60 * ONE_MINUTE_MS;
// Past this many frames a second the number says nothing more.
const MOST_FRAMES_SAID = 500;
// A frame at 60 a second, the rate of most screens, and at 30, the rate the
// 3D view turns at unless the curator lets it run faster (Memory > Turn the
// 3D view at 30 frames a second).
const SCREEN_FRAME_MS = ONE_SECOND_MS / 60;
const TURNING_FRAME_MS = ONE_SECOND_MS / 30;
// Under ten frames a second, turning the view is a struggle.
const SLOW_FRAME_MS = 100;
// The frame time that fills the meter. The two rates above sit a third and
// two thirds of the way along it.
const METER_FULL_MS = 50;
// A timed frame's bar is never shorter than this share of the tallest.
const SHORTEST_BAR_SHARE = 0.08;
// A frame this many times slower than the typical one reaches the top of the
// bars, and a slower one goes no higher: one stall doesn't flatten the rest.
const TALLEST_BAR_IN_TYPICAL = 4;
// What Measure gives with no 3D picture on screen.
const NO_PICTURE = Object.freeze({ frameMs: null });
// What a browser calls its drawing when it uses no graphics card and the
// processor draws instead: by far the slowest way to draw a 3D view.
const SOFTWARE_DRAWING = /swiftshader|llvmpipe|softpipe|software|basic render/i;

// What a frame's time means for a view that turns, from the quickest.
const RATINGS = Object.freeze([
  { id: "smooth", upTo: SCREEN_FRAME_MS, label: "Smooth", icon: "bolt" },
  { id: "good", upTo: TURNING_FRAME_MS, label: "Good", icon: "check_circle" },
  { id: "slow", upTo: SLOW_FRAME_MS, label: "Slow", icon: "warning" },
  { id: "heavy", upTo: Infinity, label: "Very slow", icon: "error" },
]);

// How a length of time is said, by how long it is: the first that fits. Each
// stops just short of where its rounding would reach the next ("1000 ms").
const DURATION_FORMS = Object.freeze([
  { under: 1, say: () => "under 1 ms" },
  { under: 999.5, say: (ms) => `${Math.round(ms)} ms` },
  { under: 9950, say: (ms) => `${(ms / ONE_SECOND_MS).toFixed(1)} s` },
  { under: 99_500, say: (ms) => `${Math.round(ms / ONE_SECOND_MS)} s` },
  {
    under: 9.95 * ONE_MINUTE_MS,
    say: (ms) => `${(ms / ONE_MINUTE_MS).toFixed(1)} min`,
  },
  { under: Infinity, say: (ms) => `${Math.round(ms / ONE_MINUTE_MS)} min` },
]);

/** A length of time for reading: "18 ms", "1.2 s", "41 s", "2.5 min". */
export function formatDuration(ms) {
  return DURATION_FORMS.find((form) => ms < form.under).say(ms);
}

/** How long ago something was: "just now", "23 s ago", "4 min ago". */
export function formatWhen(at, now) {
  const ago = Math.max(now - at, 0);
  if (ago < 5 * ONE_SECOND_MS) return "just now";
  if (ago < ONE_MINUTE_MS) return `${Math.floor(ago / ONE_SECOND_MS)} s ago`;
  if (ago < ONE_HOUR_MS) return `${Math.floor(ago / ONE_MINUTE_MS)} min ago`;
  return `${Math.floor(ago / ONE_HOUR_MS)} h ago`;
}

const formatCount = (count) => count.toLocaleString("en-US");

/**
 * What a frame's time means for a view that turns.
 *
 * @param {number} frameMs
 * @returns {{ id: string, label: string, icon: string }}
 */
export function rateFrame(frameMs) {
  return RATINGS.find((rating) => frameMs <= rating.upTo);
}

/** How many such frames fit in a second, for reading: "110", "500+". */
export function formatFrameRate(frameMs) {
  const rate = Math.round(ONE_SECOND_MS / frameMs);
  return rate > MOST_FRAMES_SAID ? `${MOST_FRAMES_SAID}+` : `${rate}`;
}

/** How far round its ring a frame's time reaches, 0 to 1. */
export function frameMeterShare(frameMs) {
  return Math.min(frameMs / METER_FULL_MS, 1);
}

// What the 3D pane had to do before an exam's picture showed, and how far
// along an exam is that was still downloading then.
function kindOfShowing({ sentSlices, missingSlices, waitingSlices, left }) {
  if (missingSlices === 0) return sentSlices === 0 ? "kept" : "sent";
  if (waitingSlices === 0) return "downloaded";
  return left ? "left" : "downloading";
}

const SHOWING_KINDS = Object.freeze({
  kept: {
    icon: "bolt",
    title: "Kept on the graphics card",
    time: ({ readyMs }) => formatDuration(readyMs),
    detail: () => "Nothing had to be sent",
  },
  sent: {
    icon: "upload",
    title: "Sent to the graphics card",
    time: ({ readyMs }) => formatDuration(readyMs),
    detail: ({ sentSlices }) =>
      `${formatCount(sentSlices)} slices, already in memory`,
  },
  downloaded: {
    icon: "download_done",
    title: "Downloaded",
    time: ({ loadedMs }) => formatDuration(loadedMs),
    detail: ({ slices, readyMs }) =>
      `All ${formatCount(slices)} slices · first picture after ${formatDuration(readyMs)}`,
  },
  downloading: {
    icon: "downloading",
    title: "Downloading",
    // So far: the note was made `readyMs` after the pane was given the exam.
    time: ({ readyMs, at }, now) =>
      formatDuration(readyMs + Math.max(now - at, 0)),
    detail: ({ slices, waitingSlices }) =>
      `${formatCount(slices - waitingSlices)} of ${formatCount(slices)} slices here`,
  },
  left: {
    icon: "skip_next",
    title: "Left while downloading",
    time: () => "–",
    detail: ({ slices, waitingSlices }) =>
      `${formatCount(slices - waitingSlices)} of ${formatCount(slices)} slices had arrived`,
  },
});

/**
 * An exam's 3D showing in words, for a row here and for the card under the
 * Memory button.
 *
 * @param {object} showing As paneSpeed's recentShowings gives it.
 * @param {number} now
 * @returns {{ kind: string, icon: string, title: string, time: string, detail: string }}
 */
export function describeShowing(showing, now) {
  const kind = kindOfShowing(showing);
  const { icon, title, time, detail } = SHOWING_KINDS[kind];
  return {
    kind,
    icon,
    title,
    time: time(showing, now),
    detail: detail(showing),
  };
}

/** The word for a frame's time with its mark: "Smooth", "Slow". */
export function FrameRating({ frameMs }) {
  const rating = rateFrame(frameMs);
  return (
    <span className="cache-rating" data-rating={rating.id}>
      <MaterialIcon icon={rating.icon} />
      {rating.label}
    </span>
  );
}

// The colour pair of a frame's ring and bars: the graphics pair while quick
// enough, else the rating's own.
function toneOfFrame(frameMs) {
  const { id } = rateFrame(frameMs);
  return id === "slow" || id === "heavy" ? id : "graphics";
}

/**
 * A frame's time as a ring: the fuller, the longer the graphics card takes.
 * Its two notches are a frame at 60 a second and at 30.
 */
function FrameRing({ frameMs }) {
  const [number, unit] = splitReading(formatDuration(frameMs));
  return (
    <RingGauge
      className="cache-speed-ring"
      share={frameMeterShare(frameMs)}
      tone={toneOfFrame(frameMs)}
      thickness={9}
      ticks={[
        frameMeterShare(SCREEN_FRAME_MS),
        frameMeterShare(TURNING_FRAME_MS),
      ]}
      label={`${formatDuration(frameMs)} a frame`}
    >
      <strong>{number}</strong>
      <small>{unit} a frame</small>
    </RingGauge>
  );
}

// The frames timed last as bars, oldest first, the latest one marked: whether
// the speed holds or jumps. A bar's own time is in its tooltip. The row is
// never scaled to less than a frame at 60 a second, so quick frames stay
// short and their small differences don't read as jumps.
function FrameHistory({ frames, typicalMs, now }) {
  const times = frames.map((frame) => frame.frameMs);
  const slowest = Math.max(...times);
  const tallest = Math.max(
    SCREEN_FRAME_MS,
    Math.min(slowest, typicalMs * TALLEST_BAR_IN_TYPICAL),
  );
  const barShare = (frameMs) =>
    Math.min(Math.max(frameMs / tallest, SHORTEST_BAR_SHARE), 1);
  const summary = `The last ${frames.length} timed frames took from ${formatDuration(
    Math.min(...times),
  )} to ${formatDuration(slowest)}`;

  return (
    <div
      className="cache-speed-history"
      data-tone={toneOfFrame(typicalMs)}
      role="img"
      aria-label={summary}
    >
      {frames.map((frame, index) => (
        <span
          key={`${frame.at}-${index}`}
          className="cache-speed-bar"
          data-latest={index === frames.length - 1 ? "" : undefined}
          title={`${formatDuration(frame.frameMs)}, ${formatWhen(frame.at, now)}`}
        >
          <span style={{ height: `${barShare(frame.frameMs) * 100}%` }} />
        </span>
      ))}
    </div>
  );
}

// Where the latest frame time is from: the press of Measure, until the pane
// has timed a newer frame by itself.
function describeSource({ speed, measured, now }) {
  if (measured === NO_PICTURE) {
    return "There is no Native renderer 3D view on screen to measure.";
  }
  if (!speed) {
    return "A frame is timed every couple of seconds while the Native renderer's 3D view draws.";
  }
  if (measured && speed.at <= measured.at) {
    return `Measured ${formatWhen(measured.at, now)}, over ${measured.frames} frames.`;
  }
  return `Latest frame timed ${formatWhen(speed.at, now)}, as the 3D view drew.`;
}

// One frame's time on the graphics card: the number the tab leads with.
function FrameTime({ now }) {
  // Null until Measure is pressed, NO_PICTURE when there was nothing to
  // measure.
  const [measured, setMeasured] = useState(null);
  // Read here, so a press of Measure shows its own time at once.
  const speed = frameSpeed();
  const measure = () => {
    const result = measureFrame();
    setMeasured(result ? { ...result, at: Date.now() } : NO_PICTURE);
  };

  return (
    <section className="cache-speed-frame" aria-label="Frame time">
      <div className="cache-speed-frame-head">
        <h3>Frame time</h3>
        {speed && <FrameRating frameMs={speed.frameMs} />}
      </div>
      {speed ? (
        <div className="cache-speed-dial">
          <FrameRing frameMs={speed.frameMs} />
          <div className="cache-speed-dial-side">
            <p className="cache-speed-rate">
              The graphics card could draw{" "}
              <strong>{formatFrameRate(speed.frameMs)}</strong> frames a second.
            </p>
            <FrameHistory
              frames={speed.frames}
              typicalMs={speed.frameMs}
              now={now}
            />
            <p className="cache-frame-key">
              The ring fills as frames slow; its marks are 60 and 30 frames a
              second.
            </p>
          </div>
        </div>
      ) : (
        <p className="cache-speed-value is-empty">
          <strong>Not timed yet</strong>
        </p>
      )}
      <div className="cache-speed-measure-row">
        <p aria-live="polite">{describeSource({ speed, measured, now })}</p>
        <button
          type="button"
          className="cache-speed-measure"
          title="Draw the 3D view a few times and time it. The page stands still for a moment."
          onClick={measure}
        >
          <MaterialIcon icon="speed" />
          Measure now
        </button>
      </div>
    </section>
  );
}

function Showing({ showing, now }) {
  const { kind, icon, title, time, detail } = describeShowing(showing, now);
  const isDownloading = kind === "downloading";
  const arrivedShare = 1 - showing.waitingSlices / showing.slices;

  return (
    <li className="cache-speed-showing" data-kind={kind}>
      <span className="cache-speed-showing-icon">
        <MaterialIcon icon={icon} />
      </span>
      <span className="cache-speed-time">{time}</span>
      <span className="cache-speed-how">
        <span className="cache-speed-how-title">{title}</span>
        <span className="cache-speed-how-detail">{detail}</span>
        {isDownloading && (
          <span className="cache-speed-progress" aria-hidden="true">
            <span style={{ width: `${arrivedShare * 100}%` }} />
          </span>
        )}
      </span>
      <span className="cache-speed-when">{formatWhen(showing.at, now)}</span>
    </li>
  );
}

function Showings({ showings, now }) {
  return (
    <section className="cache-speed-showings" aria-label="3D pictures">
      <div className="cache-exams-heading">
        <h3>3D pictures</h3>
        <span className="cache-exams-count">{showings.length}</span>
      </div>
      <p className="cache-speed-intro">
        How long each exam took to show in the 3D pane, newest first.
      </p>
      {showings.length === 0 ? (
        <p className="cache-empty">
          Nothing yet. Open an exam with the Native renderer, and how long its
          3D picture took shows here.
        </p>
      ) : (
        <ul className="cache-speed-list">
          {showings.map((showing) => (
            <Showing key={showing.id} showing={showing} now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

// What the graphics card holds for the exams, and which card it is.
function GraphicsFacts({ textures, readyExams }) {
  const card = graphicsCard();
  const isSoftware = card !== null && SOFTWARE_DRAWING.test(card);
  const exams = readyExams === 1 ? "1 exam" : `${readyExams} exams`;

  return (
    <ul className="cache-speed-facts">
      <li>
        <MaterialIcon icon="deployed_code" />
        <span className="cache-speed-fact-text">
          <span className="cache-speed-fact-name">3D textures</span>
          <span className="cache-speed-fact-detail">
            {readyExams > 0
              ? `On the graphics card, for ${exams}`
              : "On the graphics card"}
          </span>
        </span>
        <span className="cache-speed-fact-value">{textures}</span>
      </li>
      <li>
        <MaterialIcon icon="developer_board" />
        <span className="cache-speed-fact-text">
          <span className="cache-speed-fact-name">Graphics card</span>
          <span className="cache-speed-fact-detail cache-speed-card">
            {card ?? "Known once the Native renderer has shown a 3D view"}
          </span>
          {isSoftware && (
            <span className="cache-speed-software" role="status">
              <MaterialIcon icon="warning" />
              <span>
                The browser is drawing without a graphics card, which is slow.
                Turning on graphics acceleration in the browser&apos;s settings
                usually fixes it.
              </span>
            </span>
          )}
        </span>
      </li>
    </ul>
  );
}

/**
 * @param {object} props
 * @param {number} props.now the time the panel last read its numbers, which
 *   it does every second
 * @param {string} props.textures what the exams' 3D textures take on the
 *   graphics card, for reading ("450 MB")
 * @param {number} props.readyExams how many exams have a 3D texture there
 */
export default function CacheSpeed({ now, textures, readyExams }) {
  return (
    <div className="cache-speed">
      <FrameTime now={now} />
      <GraphicsFacts textures={textures} readyExams={readyExams} />
      <Showings showings={recentShowings()} now={now} />
      <p className="cache-speed-foot">
        Read from the Native renderer&apos;s 3D view. Cornerstone&apos;s
        isn&apos;t timed.
      </p>
    </div>
  );
}

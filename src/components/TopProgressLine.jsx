import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useSelector } from "react-redux";
import {
  getLoadingDetail,
  subscribeLoadingDetail,
} from "@/lib/loadingProgress";
import { getPendingRequests, subscribeRequests } from "@/lib/requestActivity";
import {
  areDownloadsPaused,
  setDownloadsPaused,
  subscribeDownloadsPaused,
} from "@/lib/examDownloads";

import "./TopProgressLine.css";

// A load that ends sooner than this never shows the line, so quick requests
// don't flash it.
const SHOW_AFTER_MS = 200;
// How long the full line stays before it is taken away (it fades meanwhile).
const FINISH_MS = 450;
// The speed is measured over this much of the latest progress.
const SPEED_WINDOW_MS = 4000;
// The card's timers count up this often while it is open.
const CARD_TICK_MS = 500;
const CARD_WIDTH = 260;
const CARD_EDGE_GAP = 8;
// Leaving the line or the card closes the card this much later, so the
// pointer can cross the gap between them to reach the Pause button.
const CARD_CLOSE_MS = 220;

/**
 * "hidden" → "running" once loading has lasted SHOW_AFTER_MS, then
 * "finishing" (filled and fading) for FINISH_MS once it ends.
 *
 * @param {boolean} active
 * @returns {"hidden" | "running" | "finishing"}
 */
function useLinePhase(active) {
  const [phase, setPhase] = useState("hidden");

  useEffect(() => {
    if (active) {
      if (phase === "running") return undefined;
      const delay = phase === "finishing" ? 0 : SHOW_AFTER_MS;
      const timer = setTimeout(() => setPhase("running"), delay);
      return () => clearTimeout(timer);
    }
    if (phase === "running") setPhase("finishing");
    if (phase !== "finishing") return undefined;
    const timer = setTimeout(() => setPhase("hidden"), FINISH_MS);
    return () => clearTimeout(timer);
  }, [active, phase]);

  return phase;
}

/**
 * When the line came up, for the card's "so far".
 *
 * @param {"hidden" | "running" | "finishing"} phase
 * @returns {number | null}
 */
function useRunningSince(phase) {
  const since = useRef(null);
  if (phase === "hidden") since.current = null;
  else if (since.current === null) since.current = performance.now();
  return since.current;
}

/**
 * Units per second over the last few seconds of `detail`, or null until
 * there is enough to tell.
 *
 * @param {import("@/lib/loadingProgress").LoadingDetail | null} detail
 * @returns {number | null}
 */
function useSpeed(detail) {
  const samples = useRef([]);
  const loadKey = useRef(null);
  const key = detail ? `${detail.what}|${detail.total}` : null;

  if (key !== loadKey.current) {
    loadKey.current = key;
    samples.current = [];
  }
  if (detail?.done != null) {
    const now = performance.now();
    const latest = samples.current.at(-1);
    if (latest?.done !== detail.done) {
      samples.current.push({ at: now, done: detail.done });
    }
    samples.current = samples.current.filter(
      ({ at }) => now - at <= SPEED_WINDOW_MS,
    );
  }

  const first = samples.current[0];
  const last = samples.current.at(-1);
  if (!first || last === first || last.at - first.at < 500) return null;
  return (last.done - first.done) / ((last.at - first.at) / 1000);
}

/** Re-renders every CARD_TICK_MS while `on`, so timers count up. */
function useTicking(on) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const timer = setInterval(() => setTick((tick) => tick + 1), CARD_TICK_MS);
    return () => clearInterval(timer);
  }, [on]);
}

function formatBytes(bytes) {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.round(bytes / 1e3)} KB`;
}

function formatSeconds(seconds) {
  if (seconds < 10) return `${seconds.toFixed(1)} s`;
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min ${Math.round(seconds % 60)} s`;
}

function formatAmount(amount, unit) {
  if (unit === "bytes") return formatBytes(amount);
  return `${amount.toLocaleString()} ${unit ?? ""}`.trim();
}

/** "126 of 300 slices", "48.2 MB of 120.0 MB", or null with no counts. */
function amountLoaded(detail) {
  if (detail?.done == null || !detail.total) return null;
  if (detail.unit === "bytes") {
    return `${formatBytes(detail.done)} of ${formatBytes(detail.total)}`;
  }
  const done = detail.done.toLocaleString();
  const total = detail.total.toLocaleString();
  return `${done} of ${total} ${detail.unit ?? ""}`.trim();
}

/** Seconds until the load is in at this speed, or null when it can't be told. */
function secondsLeft(detail, speed) {
  if (speed === null || speed <= 0 || !detail?.total) return null;
  return (detail.total - detail.done) / speed;
}

/** "18 slices/s · about 9 s left", or what of it can be told yet. */
function speedAndTimeLeft(detail, speed) {
  const left = secondsLeft(detail, speed);
  if (left === null) return null;
  const rate = `${formatAmount(speed, detail.unit)}/s`;
  return `${rate} · about ${formatSeconds(left)} left`;
}

/**
 * The card in small, riding the end of the filled line: the percentage and,
 * once the speed is known, the time left. It slides from the window's left
 * edge to its right one with the fill, so it never hangs off either. Hovering
 * it opens the card, like the line itself.
 */
function ProgressReadout({ fill, percent, detail, speed }) {
  const left = secondsLeft(detail, speed);
  return (
    <div
      className="top-progress-readout"
      style={{ left: `${fill}%`, transform: `translateX(-${fill}%)` }}
    >
      <span className="top-progress-readout__percent">{percent}%</span>
      {left !== null && <span>{formatSeconds(left)} left</span>}
    </div>
  );
}

/**
 * The card's x position while open, or null when closed. Closing waits
 * CARD_CLOSE_MS, and moving onto the line or the card again cancels it.
 */
function useCardHover() {
  const [pointerX, setPointerX] = useState(null);
  const closeTimer = useRef(null);

  const cancelClose = () => clearTimeout(closeTimer.current);
  const closeSoon = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setPointerX(null), CARD_CLOSE_MS);
  };
  const followPointer = (event) => {
    cancelClose();
    setPointerX(event.clientX);
  };

  useEffect(() => cancelClose, []);
  return { pointerX, followPointer, cancelClose, closeSoon };
}

function PauseButton({ paused }) {
  return (
    <button
      type="button"
      className="top-progress-card__pause"
      onClick={() => setDownloadsPaused(!paused)}
    >
      <span className="material-symbols-rounded" aria-hidden="true">
        {paused ? "play_arrow" : "pause"}
      </span>
      {paused ? "Resume" : "Pause"}
    </button>
  );
}

function cardTitle({ finishing, detail, loading, requests, paused }) {
  if (finishing) return "Loaded";
  if (paused) return "This exam is paused";
  if (detail?.what) return detail.what;
  if (loading) return "Preparing";
  return requests.length > 1 ? "Waiting on the server" : requests[0]?.label;
}

/**
 * What is loading, how much is in, how fast, and the requests still out.
 */
function ProgressCard({
  phase,
  pointerX,
  detail,
  hasPercent,
  percent,
  speed,
  runningSince,
  requests,
  paused,
  onPointerEnter,
  onPointerLeave,
}) {
  useTicking(true);
  const loading = useSelector((state) => state.options.loading);
  const now = performance.now();
  const finishing = phase === "finishing";
  const left = Math.min(
    Math.max(pointerX - CARD_WIDTH / 2, CARD_EDGE_GAP),
    window.innerWidth - CARD_WIDTH - CARD_EDGE_GAP,
  );
  const amount = amountLoaded(detail);
  const pace = finishing || paused ? null : speedAndTimeLeft(detail, speed);
  const soFar = runningSince === null ? null : (now - runningSince) / 1000;

  return (
    <div
      className="top-progress-card"
      data-paused={paused || undefined}
      style={{ left, width: CARD_WIDTH }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <div className="top-progress-card__head">
        <span className="top-progress-card__title">
          {cardTitle({ finishing, detail, loading, requests, paused })}
        </span>
        <span className="top-progress-card__percent">
          {finishing ? "100%" : hasPercent ? `${percent}%` : "…"}
        </span>
      </div>
      {hasPercent && !finishing && (
        <div className="top-progress-card__meter">
          <div style={{ width: `${percent}%` }} />
        </div>
      )}
      {amount && <div className="top-progress-card__line">{amount}</div>}
      {pace && <div className="top-progress-card__line">{pace}</div>}
      {soFar !== null && (
        <div className="top-progress-card__line top-progress-card__muted">
          {finishing ? "Took" : "Running for"} {formatSeconds(soFar)}
        </div>
      )}
      {!finishing && (
        <div className="top-progress-card__actions">
          {paused && (
            <span className="top-progress-card__muted">
              Files on their way still finish
            </span>
          )}
          <PauseButton paused={paused} />
        </div>
      )}
      {requests.length > 0 && !finishing && (
        <ul className="top-progress-card__requests">
          <li className="top-progress-card__muted">
            Waiting on the server ({requests.length})
          </li>
          {requests.map(({ id, label, startedAt }) => (
            <li key={id}>
              <span>{label}</span>
              <span className="top-progress-card__muted">
                {formatSeconds((now - startedAt) / 1000)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A thin line along the very top of the window, over the title bar, while
 * anything loads: it fills with the load's percentage when the load reports
 * one (loadingProgress.js), otherwise a short stretch sweeps across. Hovering
 * it opens a card with what is loading, how much is in, and how fast, and a
 * button that pauses or resumes this exam's downloads (lib/examDownloads). While
 * paused the line stays up, still, in the warning colour, with a chip under
 * it to resume, so a paused load is never mistaken for a slow one.
 */
export default function TopProgressLine() {
  const loading = useSelector((state) => state.options.loading);
  const progress = useSelector((state) => state.options.loadingProgress);
  const requests = useSyncExternalStore(subscribeRequests, getPendingRequests);
  const detail = useSyncExternalStore(subscribeLoadingDetail, getLoadingDetail);
  const paused = useSyncExternalStore(
    subscribeDownloadsPaused,
    areDownloadsPaused,
  );
  const phase = useLinePhase(loading || requests.length > 0 || paused);
  const runningSince = useRunningSince(phase);
  const speed = useSpeed(detail);
  const { pointerX, followPointer, cancelClose, closeSoon } = useCardHover();

  if (phase === "hidden") return null;

  const hasPercent = loading && progress != null;
  const finishing = phase === "finishing";
  const fill = finishing ? 100 : Math.max(progress ?? 0, 1);

  return (
    <>
      <div
        className="top-progress-line"
        data-phase={phase}
        data-hovered={pointerX !== null || undefined}
        data-paused={paused || undefined}
        role="progressbar"
        aria-label="Loading"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={hasPercent ? progress : undefined}
        onPointerMove={followPointer}
        onPointerLeave={closeSoon}
      >
        <div className="top-progress-line__track">
          {hasPercent || finishing ? (
            <div
              className="top-progress-line__fill"
              style={{ width: `${fill}%` }}
            />
          ) : (
            <div className="top-progress-line__sweep" />
          )}
        </div>
        {hasPercent && !finishing && !paused && (
          <ProgressReadout
            fill={fill}
            percent={progress}
            detail={detail}
            speed={speed}
          />
        )}
      </div>
      {pointerX !== null && (
        <ProgressCard
          phase={phase}
          pointerX={pointerX}
          detail={detail}
          hasPercent={hasPercent}
          percent={progress}
          speed={speed}
          runningSince={runningSince}
          requests={requests}
          paused={paused}
          onPointerEnter={cancelClose}
          onPointerLeave={closeSoon}
        />
      )}
      {paused && pointerX === null && (
        <button
          type="button"
          className="top-progress-paused-chip"
          onClick={() => setDownloadsPaused(false)}
        >
          <span className="material-symbols-rounded" aria-hidden="true">
            play_arrow
          </span>
          This exam is paused · Resume
        </button>
      )}
    </>
  );
}

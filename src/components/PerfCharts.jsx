/**
 * The charts of the Memory button's card and the Memory panel: a ring that
 * fills round as a measure grows (RingGauge), a ring cut into parts (RingParts)
 * and a line of the last few minutes that reads out the point under the
 * pointer (HistoryLine).
 *
 * Each measure has its own pair of colours, which a ring and its line run
 * between: memory blue, graphics violet, network green, and amber or red for
 * a measure that is slow or over (PerfCharts.css, `data-tone`). They sweep
 * into place, scaled by the motion layer (src/motion.css), so with motion
 * off they simply stand.
 *
 * Drawn on a 100 × 100 box, so their size is set in CSS alone.
 */
import React, { useId, useState } from "react";

import "./PerfCharts.css";

const BOX = 100;
const CENTRE = BOX / 2;
// Room around the ring for its glow.
const MARGIN = 4;
// A part of a ring this short or shorter is drawn without a gap after it.
const SMALLEST_GAPPED_SHARE = 0.03;
const GAP_SHARE = 0.012;
// The arc a busy ring with no reading yet spins.
const BUSY_SHARE = 0.25;

const radiusFor = (thickness) => CENTRE - MARGIN - thickness / 2;
const clampShare = (share) => Math.min(Math.max(share, 0), 1);

function GradientStops({ id }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" className="perf-stop-a" />
      <stop offset="100%" className="perf-stop-b" />
    </linearGradient>
  );
}

/**
 * A ring that fills round from the top, clockwise, by `share`.
 *
 * @param {object} props
 * @param {number | null} props.share 0 to 1, or null for an empty ring
 * @param {boolean} [props.busy] its measure is being taken: an empty ring
 *   turns a short arc round and round, a filled one pulses
 * @param {string} props.tone the colour pair: memory, graphics, network,
 *   slow, heavy or none
 * @param {number} [props.thickness] the ring's width, in a 100-wide box
 * @param {number[]} [props.ticks] shares round the ring to mark
 * @param {string} [props.label] what the ring shows, for a screen reader
 * @param {string} [props.className]
 * @param {React.ReactNode} [props.children] what sits in the middle
 */
export function RingGauge({
  share,
  tone,
  busy = false,
  thickness = 10,
  ticks = [],
  label,
  className = "",
  children,
}) {
  const gradientId = useId();
  const radius = radiusFor(thickness);
  // Busy with nothing to show yet: a quarter of the ring, which spins.
  const shown = share === null && busy ? BUSY_SHARE : share;
  const filled = shown === null ? 0 : clampShare(shown) * 100;
  let busyLook;
  if (busy) busyLook = share === null ? "spin" : "pulse";

  return (
    <span
      className={`perf-ring ${className}`}
      data-tone={tone}
      data-busy={busyLook}
      role={label ? "img" : undefined}
      aria-label={label}
    >
      <svg viewBox={`0 0 ${BOX} ${BOX}`} aria-hidden="true">
        <defs>
          <GradientStops id={gradientId} />
        </defs>
        <circle
          className="perf-ring-track"
          cx={CENTRE}
          cy={CENTRE}
          r={radius}
          strokeWidth={thickness}
        />
        {ticks.map((tick) => (
          <line
            key={tick}
            className="perf-ring-tick"
            x1={CENTRE}
            y1={MARGIN - 1}
            x2={CENTRE}
            y2={MARGIN + thickness + 1}
            transform={`rotate(${tick * 360} ${CENTRE} ${CENTRE})`}
          />
        ))}
        {shown !== null && (
          <circle
            className="perf-ring-arc"
            cx={CENTRE}
            cy={CENTRE}
            r={radius}
            strokeWidth={thickness}
            pathLength={100}
            stroke={`url(#${CSS.escape(gradientId)})`}
            style={{ "--perf-filled": filled }}
          />
        )}
      </svg>
      {children && <span className="perf-ring-centre">{children}</span>}
    </span>
  );
}

// Where each part starts and how long it is, round the ring, with a small gap
// after every part long enough to take one.
function laidOutParts(parts) {
  let start = 0;
  return parts
    .filter((part) => part.share > 0)
    .map((part) => {
      const share = clampShare(part.share);
      const gap = share > SMALLEST_GAPPED_SHARE ? GAP_SHARE : 0;
      const laid = { ...part, start, length: Math.max(share - gap, 0.004) };
      start += share;
      return laid;
    });
}

/**
 * A ring cut into parts, each in its own colour (`tone`, a class the
 * stylesheet colours). Pointing at a part lights it and dims the others;
 * so does `activeId`, from a legend beside the ring.
 *
 * @param {object} props
 * @param {{ id: string, share: number, label: string }[]} props.parts
 * @param {string | null} props.activeId
 * @param {(id: string | null) => void} props.onActivate
 * @param {number} [props.thickness]
 * @param {string} [props.label]
 * @param {React.ReactNode} [props.children]
 */
export function RingParts({
  parts,
  activeId,
  onActivate,
  thickness = 12,
  label,
  children,
}) {
  const radius = radiusFor(thickness);

  return (
    <span
      className="perf-ring perf-ring-parts"
      data-active={activeId ? "" : undefined}
      role={label ? "img" : undefined}
      aria-label={label}
    >
      <svg viewBox={`0 0 ${BOX} ${BOX}`} aria-hidden="true">
        <circle
          className="perf-ring-track"
          cx={CENTRE}
          cy={CENTRE}
          r={radius}
          strokeWidth={thickness}
        />
        {laidOutParts(parts).map((part) => (
          <circle
            key={part.id}
            className={`perf-ring-part perf-part-${part.id}`}
            data-on={part.id === activeId ? "" : undefined}
            cx={CENTRE}
            cy={CENTRE}
            r={radius}
            strokeWidth={thickness}
            pathLength={100}
            style={{
              "--perf-filled": part.length * 100,
              "--perf-turn": `${part.start * 360}deg`,
            }}
            onPointerEnter={() => onActivate(part.id)}
            onPointerLeave={() => onActivate(null)}
          >
            <title>{part.label}</title>
          </circle>
        ))}
      </svg>
      {children && <span className="perf-ring-centre">{children}</span>}
    </span>
  );
}

const WIDTH = 300;
const HEIGHT = 64;
const TOP_ROOM = 6;

// Each point's place on the box, or null where nothing was measured.
function placePoints(points, highest) {
  const step = points.length > 1 ? WIDTH / (points.length - 1) : 0;
  return points.map((point, index) =>
    point.value === null
      ? null
      : {
          x: index * step,
          y: HEIGHT - (point.value / highest) * (HEIGHT - TOP_ROOM),
        },
  );
}

// The runs of measured points, each its own stretch of line: a gap where
// nothing was measured is left as a gap.
function runsOf(placed) {
  const runs = [];
  let run = [];
  placed.forEach((point) => {
    if (point) {
      run.push(point);
      return;
    }
    if (run.length) runs.push(run);
    run = [];
  });
  if (run.length) runs.push(run);
  return runs;
}

const lineThrough = (run) =>
  run
    .map(
      ({ x, y }, index) =>
        `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`,
    )
    .join(" ");

const areaUnder = (run) =>
  `${lineThrough(run)} L${run.at(-1).x.toFixed(1)} ${HEIGHT} L${run[0].x.toFixed(1)} ${HEIGHT} Z`;

/**
 * The last few minutes of a measure as a line with a filled area under it.
 * Pointing along it marks the nearest reading and says it.
 *
 * @param {object} props
 * @param {{ at: number, value: number | null }[]} props.points oldest first
 * @param {(value: number) => string} props.format a reading for reading
 * @param {string} props.tone the colour pair, as for RingGauge
 * @param {number} props.now
 * @param {number} [props.floor] the least the top of the box stands for
 * @param {string} props.label what the line shows, for a screen reader
 * @param {string} [props.empty] what shows with nothing measured yet
 */
export function HistoryLine({
  points,
  format,
  tone,
  now,
  floor = 0,
  label,
  empty = "Nothing measured yet",
}) {
  const gradientId = useId();
  const fillId = useId();
  const [pointed, setPointed] = useState(null);
  const values = points.map((point) => point.value).filter((v) => v !== null);
  if (values.length === 0) {
    return (
      <div className="perf-history is-empty" data-tone={tone}>
        <span>{empty}</span>
      </div>
    );
  }

  const highest = Math.max(...values, floor) * 1.1 || 1;
  const placed = placePoints(points, highest);
  const runs = runsOf(placed);
  const pointedAt = pointed === null ? null : placed[pointed];
  const pointedReading = pointed === null ? null : points[pointed];

  const onPointerMove = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const along = (event.clientX - box.left) / box.width;
    const index = Math.round(along * (points.length - 1));
    const clamped = Math.min(Math.max(index, 0), points.length - 1);
    setPointed(placed[clamped] ? clamped : null);
  };

  return (
    <div
      className="perf-history"
      data-tone={tone}
      role="img"
      aria-label={label}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setPointed(null)}
    >
      <span className="perf-history-plot">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            {/* Along the box, not the line's own bounds: a flat line has no
              height, and a gradient on its bounds would draw nothing. */}
            <linearGradient
              id={gradientId}
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1="0"
              x2={WIDTH}
              y2="0"
            >
              <stop offset="0%" className="perf-stop-a" />
              <stop offset="100%" className="perf-stop-b" />
            </linearGradient>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" className="perf-fill-top" />
              <stop offset="100%" className="perf-fill-bottom" />
            </linearGradient>
          </defs>
          {runs.map((run) => (
            <g key={`${run[0].x}`}>
              <path
                className="perf-history-area"
                d={areaUnder(run)}
                fill={`url(#${CSS.escape(fillId)})`}
              />
              <path
                className="perf-history-line"
                d={lineThrough(run)}
                stroke={`url(#${CSS.escape(gradientId)})`}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ))}
        </svg>
        {pointedAt && (
          <>
            <span
              className="perf-history-cursor"
              style={{ left: `${(pointedAt.x / WIDTH) * 100}%` }}
            />
            <span
              className="perf-history-dot"
              style={{
                left: `${(pointedAt.x / WIDTH) * 100}%`,
                top: `${(pointedAt.y / HEIGHT) * 100}%`,
              }}
            />
          </>
        )}
      </span>
      {pointedAt && (
        <span
          className="perf-history-readout"
          data-side={pointedAt.x > WIDTH / 2 ? "left" : "right"}
          style={{ left: `${(pointedAt.x / WIDTH) * 100}%` }}
        >
          <strong>{format(pointedReading.value)}</strong>{" "}
          {formatAgo(pointedReading.at, now)}
        </span>
      )}
    </div>
  );
}

function formatAgo(at, now) {
  const seconds = Math.max(Math.round((now - at) / 1000), 0);
  if (seconds < 3) return "now";
  if (seconds < 60) return `${seconds} s ago`;
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s ago`;
}

/**
 * A reading split into its number and its unit, for a ring's middle: "1.1
 * GB" → ["1.1", "GB"]. A reading without a unit keeps it all as the number.
 *
 * @param {string} reading
 * @returns {[string, string]}
 */
export function splitReading(reading) {
  const at = reading.lastIndexOf(" ");
  if (at < 0) return [reading, ""];
  return [reading.slice(0, at), reading.slice(at + 1)];
}

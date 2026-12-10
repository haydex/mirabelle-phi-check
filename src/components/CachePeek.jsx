/**
 * The card under the header's Memory button while the pointer rests on it, or
 * the keyboard's focus is on it (CacheStatus.jsx): the three measures at a
 * glance, without opening the panel. Memory, against the curator's limit;
 * graphics, the time the graphics card takes over a frame of the 3D view;
 * and network, how fast exams come down from Posda and how healthy the
 * connection is (lib/networkSpeed).
 *
 * Each is a ring. Pointing at one shows its details under the rings with a
 * line of its last few minutes; pressing one opens the panel on its tab. The
 * pointer can cross from the button onto the card for that (CacheStatus
 * keeps it up meanwhile). Until a ring is pointed at, the details are those
 * of the measure that most needs a look.
 *
 * It only shows what the panel shows too, so nothing is out of reach for a
 * finger, which has no hover, or for the keyboard, whose Tab only brings the
 * card up beside the button.
 *
 * Numbers only: no exam is named here. A safe screenshot hides it
 * (CachePanel.css), as its numbers come from the exams' sizes.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import MaterialIcon from "@/components/MaterialIcon";
import { frameSpeed, recentShowings } from "@/engine/volume3d/paneSpeed";
import { isWholeAppCounted } from "@/lib/appMemory";
import { useConnectionNotice } from "@/lib/connectionProblems";
import {
  TYPICAL_CT_BYTES,
  formatSpeed,
  rateResponse,
  speedShare,
  timeToDownload,
  useNetwork,
} from "@/lib/networkSpeed";
import { listCachedExams } from "@/utilities";

import { RatingChip, describeHealth, toneOfRating } from "./CacheNetwork";
import { formatMemory } from "./CachePanel";
import {
  describeShowing,
  formatDuration,
  formatFrameRate,
  frameMeterShare,
  rateFrame,
} from "./CacheSpeed";
import { HistoryLine, RingGauge, splitReading } from "./PerfCharts";

const POLL_MS = 1000;
// The gap between the button and the card, and the least between the card
// and the window's edge.
const GAP_PX = 8;
const EDGE_PX = 6;
// The frame times at 60 and 30 a second, round the graphics ring.
const FRAME_TICKS = [frameMeterShare(1000 / 60), frameMeterShare(1000 / 30)];
const SPEED_TICKS = [1 / 3, 2 / 3];
// A measure that needs a look comes first in the details.
const NEEDS_A_LOOK = new Set(["slow", "heavy"]);

function readNumbers() {
  return {
    keptExams: listCachedExams().filter((exam) => !exam.inUse).length,
    speed: frameSpeed(),
    lastShowing: recentShowings()[0] ?? null,
    now: Date.now(),
  };
}

// What the card shows besides the header's own memory count, read again
// every second while it is up.
function useNumbers() {
  const [numbers, setNumbers] = useState(readNumbers);
  useEffect(() => {
    const timer = setInterval(() => setNumbers(readNumbers()), POLL_MS);
    return () => clearInterval(timer);
  }, []);
  return numbers;
}

// Under the button with its right edge on the button's, or above it where
// there is no room below (a title bar docked at the foot of the window), and
// always inside the window.
function placeBy(card, button) {
  const box = button.getBoundingClientRect();
  const { width, height } = card.getBoundingClientRect();
  const fitsBelow =
    box.bottom + GAP_PX + height + EDGE_PX <= window.innerHeight;
  const fitsAbove = box.top - GAP_PX - height - EDGE_PX >= 0;
  const top =
    fitsBelow || !fitsAbove ? box.bottom + GAP_PX : box.top - GAP_PX - height;
  const furthestLeft = window.innerWidth - width - EDGE_PX;
  const left = Math.max(EDGE_PX, Math.min(box.right - width, furthestLeft));
  card.style.top = `${Math.round(top)}px`;
  card.style.left = `${Math.round(left)}px`;
}

function describeKept(keptExams) {
  if (keptExams === 0) return "No other exam kept ready";
  return keptExams === 1
    ? "1 exam kept ready"
    : `${keptExams} exams kept ready`;
}

// The exam shown last in the 3D pane, in a line.
function describeLastPicture(showing, now) {
  const { kind, time, title, detail } = describeShowing(showing, now);
  if (kind === "downloading") return `Downloading: ${detail}`;
  if (kind === "left") return `Last exam: left while downloading`;
  if (kind === "downloaded") return `Last exam: downloaded in ${time}`;
  return `Last 3D picture: ${time}, ${title.toLowerCase()}`;
}

// ---------------------------------------------------------------------------
// The three measures, each as its ring, the word under it, and its details.

function memoryMeasure({ usedBytes, limit, keptExams, memoryHistory, now }) {
  const { limitBytes, limitGb } = limit;
  const isOver = usedBytes > limitBytes;
  const [number, unit] = splitReading(formatMemory(usedBytes));
  return {
    id: "memory",
    tab: "memory",
    name: "Memory",
    icon: "memory",
    tone: isOver ? "slow" : "memory",
    needsLook: isOver,
    share: Math.min(usedBytes / limitBytes, 1),
    centre: { number, unit },
    caption: <span className="cache-peek-of">of {limitGb} GB</span>,
    label: `Memory: ${formatMemory(usedBytes)} of ${limitGb} GB`,
    qualifier: isWholeAppCounted() ? "whole tab" : "exams",
    lines: [
      describeKept(keptExams),
      isOver
        ? "Over the limit"
        : `${formatMemory(limitBytes - usedBytes)} free`,
    ],
    history: {
      points: memoryHistory,
      format: formatMemory,
      floor: limitBytes,
      label: "Memory used over the last two minutes",
    },
    now,
  };
}

// The header button (CacheStatus) shows this and networkMeasure too, so the
// button and the card always agree.
export function graphicsMeasure({ speed, lastShowing, now }) {
  const rating = speed ? rateFrame(speed.frameMs) : null;
  const [number, unit] = speed
    ? splitReading(formatDuration(speed.frameMs))
    : ["–", "ms"];
  return {
    id: "graphics",
    tab: "graphics",
    name: "Graphics",
    icon: "speed",
    tone: rating ? toneOfRating(rating.id, "graphics") : "none",
    needsLook: rating ? NEEDS_A_LOOK.has(rating.id) : false,
    share: speed ? frameMeterShare(speed.frameMs) : null,
    ticks: FRAME_TICKS,
    centre: { number, unit },
    caption: rating ? (
      <RatingChip rating={rating.id} label={rating.label} icon={rating.icon} />
    ) : (
      <span className="cache-peek-of">Not timed</span>
    ),
    label: speed
      ? `Graphics: ${formatDuration(speed.frameMs)} a frame, ${rating.label}`
      : "Graphics: not timed yet",
    qualifier: "a frame",
    lines: [
      speed
        ? `Could draw ${formatFrameRate(speed.frameMs)} frames a second`
        : "Timed while the Native renderer's 3D view draws",
      lastShowing && describeLastPicture(lastShowing, now),
    ].filter(Boolean),
    history: {
      points: (speed?.frames ?? []).map((frame) => ({
        at: frame.at,
        value: frame.frameMs,
      })),
      format: formatDuration,
      floor: 1000 / 60,
      label: "The last timed frames",
    },
    now,
  };
}

function networkLines(network) {
  const { mbps, responseMs, failedLastMinute } = network;
  return [
    responseMs !== null &&
      `Posda answers in ${formatDuration(responseMs)} (${rateResponse(
        responseMs,
      ).label.toLowerCase()})`,
    mbps !== null &&
      `A review CT in about ${formatDuration(timeToDownload(TYPICAL_CT_BYTES, mbps))}`,
    failedLastMinute > 0 &&
      `${failedLastMinute} failed request${failedLastMinute > 1 ? "s" : ""} in the last minute`,
  ].filter(Boolean);
}

// What the Network ring shows in its middle, never an empty "–": the speed;
// while the first one is being taken, "Measuring…"; before any download,
// how quickly Posda answers (its own measure, from the app's requests).
function networkCentre({ health, isCut, mbps, measuring, responseMs }) {
  if (isCut) return { icon: health.icon };
  if (mbps !== null) {
    const [number, unit] = splitReading(formatSpeed(mbps));
    return { number, unit };
  }
  if (measuring) return { icon: "network_check", text: "Measuring…" };
  if (responseMs !== null) {
    const [number, unit] = splitReading(formatDuration(responseMs));
    return { number, unit, isResponse: true };
  }
  return { icon: "network_check", text: "Not yet" };
}

function networkLabel(health, centre, mbps) {
  if (mbps !== null) return `Network: ${health.label}, ${formatSpeed(mbps)}`;
  if (centre.isResponse) {
    return `Network: ${health.label}, Posda answers in ${centre.number} ${centre.unit}`;
  }
  return centre.text ? `Network: ${centre.text}` : `Network: ${health.label}`;
}

export function networkMeasure({ network, notice, now }) {
  const health = describeHealth(network, notice);
  // While Posda can't be reached, the speed it last came at says nothing.
  const isCut = Boolean(health.isProblem) && health.rating === "heavy";
  const mbps = isCut ? null : network.mbps;
  const measuring = !isCut && network.measuring;
  const centre = networkCentre({
    health,
    isCut,
    mbps,
    measuring,
    responseMs: network.responseMs,
  });
  const lines = health.isProblem ? [health.note] : networkLines(network);
  const tone = toneOfRating(health.rating, "network");
  return {
    id: "network",
    tab: "network",
    name: "Network",
    icon: "network_check",
    // A ring being measured takes the network's colours, even unrated.
    tone: measuring && tone === "none" ? "network" : tone,
    busy: measuring,
    needsLook: NEEDS_A_LOOK.has(health.rating),
    share: mbps === null ? null : speedShare(mbps),
    ticks: SPEED_TICKS,
    centre,
    caption: centre.text ? (
      <span className="cache-peek-of">{centre.text}</span>
    ) : (
      <RatingChip
        rating={health.rating}
        label={health.short ?? health.label}
        icon={health.icon}
      />
    ),
    label: networkLabel(health, centre, mbps),
    qualifier: centre.isResponse ? "response time" : "download",
    lines: lines.length ? lines : [health.note],
    history: {
      points: network.history.map((sample) => ({
        at: sample.at,
        value: sample.mbps,
      })),
      format: formatSpeed,
      floor: 10,
      label: "Download speed over the last two minutes",
      empty: "Nothing downloaded in the last two minutes",
    },
    now,
  };
}

function RingCentre({ centre }) {
  if (centre.icon) return <MaterialIcon icon={centre.icon} />;
  return (
    <>
      <strong>{centre.number}</strong>
      <small>{centre.unit}</small>
    </>
  );
}

function MeasureRing({ measure, isActive, onPoint, onOpen }) {
  return (
    <div
      className="cache-peek-ring"
      data-active={isActive ? "" : undefined}
      onPointerEnter={() => onPoint(measure.id)}
      onClick={() => onOpen(measure.tab)}
    >
      <RingGauge
        share={measure.share}
        tone={measure.tone}
        busy={measure.busy}
        ticks={measure.ticks}
        thickness={9}
        label={measure.label}
      >
        <RingCentre centre={measure.centre} />
      </RingGauge>
      <span className="cache-peek-ring-name">{measure.name}</span>
      {measure.caption}
    </div>
  );
}

function MeasureDetails({ measure, onOpen }) {
  const { history } = measure;
  return (
    <div
      className="cache-peek-details"
      data-tone={measure.tone}
      onClick={() => onOpen(measure.tab)}
    >
      <div className="cache-peek-details-head">
        <MaterialIcon icon={measure.icon} />
        <span className="cache-peek-name">
          {measure.name}
          <small> {measure.qualifier}</small>
        </span>
        <span className="cache-peek-open">
          Details
          <MaterialIcon icon="chevron_right" />
        </span>
      </div>
      <HistoryLine
        key={measure.id}
        points={history.points}
        format={history.format}
        tone={measure.tone}
        now={measure.now}
        floor={history.floor}
        label={history.label}
        empty={history.empty}
      />
      <div className="cache-peek-notes">
        {measure.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </div>
  );
}

// The ring whose details show until one is pointed at: the first that needs
// a look, else memory.
function firstToShow(measures) {
  return (measures.find((measure) => measure.needsLook) ?? measures[0]).id;
}

/**
 * @param {object} props
 * @param {string} props.id the card's element id, which describes the button
 * @param {{ current: HTMLElement | null }} props.buttonRef the Memory button
 * @param {number} props.usedBytes the memory counted against the limit
 * @param {{ limitBytes: number, limitGb: number }} props.limit
 * @param {{ at: number, value: number }[]} props.memoryHistory the memory
 *   counted, every second, oldest first
 * @param {(tabId: string) => void} props.onOpenTab opens the panel on a tab
 * @param {object} props.hoverHandlers keep the card up while the pointer is
 *   on it (CacheStatus)
 */
export default function CachePeek({
  id,
  buttonRef,
  usedBytes,
  limit,
  memoryHistory,
  onOpenTab,
  hoverHandlers,
}) {
  const cardRef = useRef(null);
  const { keptExams, speed, lastShowing, now } = useNumbers();
  const network = useNetwork();
  const notice = useConnectionNotice();
  const [pointedId, setPointedId] = useState(null);

  // Its numbers can change its height, so it is placed after every drawing.
  useLayoutEffect(() => {
    if (cardRef.current && buttonRef.current) {
      placeBy(cardRef.current, buttonRef.current);
    }
  });

  const measures = [
    memoryMeasure({ usedBytes, limit, keptExams, memoryHistory, now }),
    graphicsMeasure({ speed, lastShowing, now }),
    networkMeasure({ network, notice, now }),
  ];
  const activeId = pointedId ?? firstToShow(measures);
  const active = measures.find((measure) => measure.id === activeId);

  return createPortal(
    <div
      className="cache-peek"
      id={id}
      role="tooltip"
      ref={cardRef}
      {...hoverHandlers}
    >
      <div className="cache-peek-rings">
        {measures.map((measure) => (
          <MeasureRing
            key={measure.id}
            measure={measure}
            isActive={measure.id === activeId}
            onPoint={setPointedId}
            onOpen={onOpenTab}
          />
        ))}
      </div>
      <MeasureDetails measure={active} onOpen={onOpenTab} />
    </div>,
    document.body,
  );
}

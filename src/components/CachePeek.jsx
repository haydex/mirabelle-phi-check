/**
 * The card under the header's Memory button while the pointer rests on it, or
 * the keyboard's focus is on it (CacheStatus.jsx): the two measures at a
 * glance, without opening the panel. Memory, against the curator's limit, and
 * graphics, the time the graphics card takes over a frame of the 3D view.
 *
 * It only shows what the panel shows too, so nothing is out of reach for a
 * finger, which has no hover. It is drawn on the page itself, over
 * everything, and never takes the pointer: there is nothing in it to press.
 *
 * Numbers only: no exam is named here. A safe screenshot hides it
 * (CachePanel.css), as its numbers come from the exams' sizes.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import MaterialIcon from "@/components/MaterialIcon";
import { frameSpeed, recentShowings } from "@/engine/volume3d/paneSpeed";
import { isWholeAppCounted } from "@/lib/appMemory";
import { listCachedExams } from "@/utilities";

import { formatMemory } from "./CachePanel";
import {
  FrameMeter,
  FrameRating,
  describeShowing,
  formatDuration,
  formatFrameRate,
} from "./CacheSpeed";

const POLL_MS = 1000;
// The gap between the button and the card, and the least between the card
// and the window's edge.
const GAP_PX = 8;
const EDGE_PX = 6;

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

function Measure({ icon, name, qualifier, value, meter, children }) {
  return (
    <div className="cache-peek-measure">
      <span className="cache-peek-badge">
        <MaterialIcon icon={icon} />
      </span>
      <div className="cache-peek-head">
        <span className="cache-peek-name">
          {name}
          {qualifier && <small> {qualifier}</small>}
        </span>
        <span className="cache-peek-value">{value}</span>
      </div>
      {meter}
      <div className="cache-peek-notes">{children}</div>
    </div>
  );
}

function MemoryMeasure({ usedBytes, limit, keptExams }) {
  const { limitBytes, limitGb } = limit;
  const isOver = usedBytes > limitBytes;
  const share = Math.min(usedBytes / limitBytes, 1);

  return (
    <Measure
      icon="memory"
      name="Memory"
      qualifier={isWholeAppCounted() ? "whole tab" : "exams"}
      value={
        <>
          <strong>{formatMemory(usedBytes)}</strong> of {limitGb} GB
        </>
      }
      meter={
        <span className={`cache-peek-meter${isOver ? " is-over" : ""}`}>
          <span style={{ width: `${share * 100}%` }} />
        </span>
      }
    >
      <p>
        {describeKept(keptExams)}
        {" · "}
        {isOver
          ? "over the limit"
          : `${formatMemory(limitBytes - usedBytes)} free`}
      </p>
    </Measure>
  );
}

function GraphicsMeasure({ speed, lastShowing, now }) {
  return (
    <Measure
      icon="speed"
      name="Graphics"
      value={
        speed ? (
          <>
            <strong>{formatDuration(speed.frameMs)}</strong> a frame
          </>
        ) : (
          "Not timed yet"
        )
      }
      meter={<FrameMeter frameMs={speed?.frameMs ?? null} />}
    >
      {speed ? (
        <p className="cache-peek-rated">
          <FrameRating frameMs={speed.frameMs} />
          <span>could draw {formatFrameRate(speed.frameMs)} a second</span>
        </p>
      ) : (
        <p>Timed while the Native renderer&apos;s 3D view draws</p>
      )}
      {lastShowing && <p>{describeLastPicture(lastShowing, now)}</p>}
    </Measure>
  );
}

/**
 * @param {object} props
 * @param {string} props.id the card's element id, which describes the button
 * @param {{ current: HTMLElement | null }} props.buttonRef the Memory button
 * @param {number} props.usedBytes the memory counted against the limit
 * @param {{ limitBytes: number, limitGb: number }} props.limit
 */
export default function CachePeek({ id, buttonRef, usedBytes, limit }) {
  const cardRef = useRef(null);
  const { keptExams, speed, lastShowing, now } = useNumbers();

  // Its numbers can change its height, so it is placed after every drawing.
  useLayoutEffect(() => {
    if (cardRef.current && buttonRef.current) {
      placeBy(cardRef.current, buttonRef.current);
    }
  });

  return createPortal(
    <div className="cache-peek" id={id} role="tooltip" ref={cardRef}>
      <MemoryMeasure
        usedBytes={usedBytes}
        limit={limit}
        keptExams={keptExams}
      />
      <GraphicsMeasure speed={speed} lastShowing={lastShowing} now={now} />
      <p className="cache-peek-hint">Click for the limit and the details</p>
    </div>,
    document.body,
  );
}

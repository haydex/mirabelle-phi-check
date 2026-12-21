import { useEffect, useState } from "react";
import { useSelector } from "react-redux";

import { EVENTS, getViewport, getViewports } from "@/engine";
import { watchNativePanes } from "@/engine/panes";
import { rangeAsWindow } from "@/engine/window";
import { MARGIN_ZOOM } from "@/lib/viewportView";

import { formatCount, shareOf } from "./readoutShape";

// A flat pane, of either engine: the 3D pane has no window or zoom to read.
const FLAT_TYPES = new Set(["orthographic", "stack"]);

// What a pane announces on its element when what these read changes.
const PANE_EVENTS = [
  EVENTS.VOI_MODIFIED,
  EVENTS.CAMERA_MODIFIED,
  EVENTS.STACK_NEW_IMAGE,
  EVENTS.VOLUME_NEW_IMAGE,
];

// Panes come and go (a new exam, a layout, the Viewer switch), not always with
// an event heard here, so the pane read is looked for again this often.
const LOOK_AGAIN_MS = 1000;

// Nothing to read yet (between exams, before the first picture): a dash, so
// the icons keep their rings and the rail doesn't change height.
const DASH = Object.freeze({
  value: "–",
  share: null,
  tone: "none",
  tip: "no picture yet",
});
const NO_READOUTS = Object.freeze({ window: DASH, zoom: DASH, slices: DASH });

const isShown = (pane) =>
  Boolean(pane?.element?.isConnected && pane.element.getClientRects().length);

const isFlat = (pane) => FLAT_TYPES.has(pane?.type) && isShown(pane);

// The pane the curator last worked in, else the first flat one on show.
function paneToRead(activeId) {
  const active = activeId ? getViewport(activeId) : null;
  if (isFlat(active)) return active;
  return getViewports().find(isFlat) ?? null;
}

function hasPicture(pane) {
  if (pane.type === "stack") return pane.getImageIds().length > 0;
  return (pane.getNumberOfSlices?.() ?? 0) > 0;
}

function windowReadout(pane) {
  const range = pane.getProperties()?.voiRange;
  if (!range || !(range.upper > range.lower)) return DASH;
  const { windowWidth, windowCenter } = rangeAsWindow(range.lower, range.upper);
  const width = Math.round(windowWidth);
  const level = Math.round(windowCenter);
  // Width over level: the pair on one line is wider than a rail.
  return {
    value: `${width}`,
    unit: "W",
    below: { value: `${level}`, unit: "L" },
    share: null,
    tone: "graphics",
    tip: `width ${formatCount(width)}, level ${formatCount(level)}`,
  };
}

// 100% is the pane's own fit, which leaves a margin round the picture.
function zoomReadout(pane) {
  const zoom = pane.getZoom?.();
  if (!(zoom > 0)) return DASH;
  const percent = Math.round((zoom / MARGIN_ZOOM) * 100);
  return {
    value: formatCount(percent),
    unit: "%",
    share: null,
    tone: "memory",
    tip: `${formatCount(percent)}% (100% fits the pane)`,
  };
}

function sliceReadout(pane) {
  const count =
    pane.type === "stack"
      ? pane.getImageIds().length
      : pane.getNumberOfSlices();
  const index =
    pane.type === "stack"
      ? pane.getCurrentImageIdIndex()
      : pane.getSliceIndex();
  if (!(count > 0) || !(index >= 0)) return DASH;
  const number = index + 1;
  return {
    value: formatCount(number),
    unit: `/${formatCount(count)}`,
    share: shareOf(number, count),
    tone: "memory",
    tip: `slice ${formatCount(number)} of ${formatCount(count)}`,
  };
}

function readPane(pane) {
  if (!pane || !hasPicture(pane)) return NO_READOUTS;
  return {
    window: windowReadout(pane),
    zoom: zoomReadout(pane),
    slices: sliceReadout(pane),
  };
}

const sameReadout = (a, b) =>
  a.value === b.value && a.unit === b.unit && a.below?.value === b.below?.value;

const sameReadouts = (a, b) =>
  sameReadout(a.window, b.window) &&
  sameReadout(a.zoom, b.zoom) &&
  sameReadout(a.slices, b.slices);

/**
 * The window, zoom and slice of the pane the curator works in (the active
 * pane, else the first flat pane on show), for the rail's mouse tools and
 * Slices icon. Read from whichever engine draws it, and again whenever the
 * pane says it changed, at most once a frame.
 *
 * @returns {{ window: import("./readoutShape").Readout,
 *   zoom: import("./readoutShape").Readout,
 *   slices: import("./readoutShape").Readout }}
 */
export default function usePaneReadouts() {
  const activeId = useSelector((state) => state.options.viewport);
  const [readouts, setReadouts] = useState(NO_READOUTS);

  useEffect(() => {
    let pane = null;
    let frame = 0;

    const read = () => {
      frame = 0;
      const next = readPane(pane);
      setReadouts((shown) => (sameReadouts(shown, next) ? shown : next));
    };
    const readSoon = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    const listen = (target, on) =>
      PANE_EVENTS.forEach((type) =>
        on
          ? target.addEventListener(type, readSoon)
          : target.removeEventListener(type, readSoon),
      );
    const follow = () => {
      const next = paneToRead(activeId);
      if (next !== pane) {
        if (pane) listen(pane.element, false);
        pane = next;
        if (pane) listen(pane.element, true);
      }
      readSoon();
    };

    follow();
    const stopWatching = watchNativePanes(follow);
    const timer = setInterval(follow, LOOK_AGAIN_MS);
    return () => {
      stopWatching();
      clearInterval(timer);
      cancelAnimationFrame(frame);
      if (pane) listen(pane.element, false);
    };
  }, [activeId]);

  return readouts;
}

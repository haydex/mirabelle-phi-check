/**
 * The header's memory, graphics and network readouts: three buttons side by
 * side, each with a card and a panel of its own.
 *
 * Each button is a small ring like its card's (same fill, same colours) with
 * its number and name beside it: memory against the curator's limit, the 3D
 * view's time over a frame, and the download speed (the card's own
 * graphicsMeasure and networkMeasure, so the two agree). On narrow headers
 * the ring and a short number show.
 *
 * The memory is what is counted against the curator's limit (see makeRoom
 * in utilities.js, the limit in lib/cacheSizing, and what is counted in lib/examMemory). With the
 * whole app counted (lib/appMemory), that's everything the app holds in its
 * tab; otherwise the cached exams alone. A full cache is normal: the oldest
 * exams make way for new ones. Only an exam larger than the limit by itself
 * shows as over.
 *
 * Polling (rather than cache events) keeps it simple and cheap: reading the
 * counters is trivial, and per-image cache events fire thousands of times
 * while a volume streams in.
 *
 * With the pointer resting on a button, a card under it gives that measure
 * at a glance (CachePeek). It stands in for the button's tooltip, so the
 * button carries no `title`. The pointer can move onto the card, and a press
 * there opens the measure's panel, as a press on the button does
 * (CachePanel, with that measure alone). One panel is open at a time, under
 * the button that opened it.
 */
import React, {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { frameSpeed } from "@/engine/volume3d/paneSpeed";
import useHeaderPanel from "@/hooks/useHeaderPanel";
import useHoverCard from "@/hooks/useHoverCard";
import { appBytesCounted, isWholeAppCounted } from "@/lib/appMemory";
import { getMemoryLimit, subscribeMemoryLimit } from "@/lib/cacheSizing";
import { useConnectionNotice } from "@/lib/connectionProblems";
import { examMemoryInUse } from "@/lib/examMemory";
import { useNetwork, watchNetwork } from "@/lib/networkSpeed";

import ButtonMeasure from "./ButtonMeasure";
import CachePanel, { formatMemory } from "./CachePanel";
import CachePeek, { graphicsMeasure, networkMeasure } from "./CachePeek";
import { splitReading } from "./PerfCharts";

const POLL_MS = 1000;
const ONE_GB = 1024 ** 3;
// The memory counted, once a second for the last two minutes, for the line
// on the card. Kept while the card is down, so it has a past when it comes up.
const MEMORY_HISTORY_LENGTH = 120;
const memoryHistory = [];

function rememberMemory(bytes) {
  memoryHistory.push({ at: Date.now(), value: bytes });
  if (memoryHistory.length > MEMORY_HISTORY_LENGTH) memoryHistory.shift();
}

function useMemoryInUse() {
  const [usedBytes, setUsedBytes] = useState(0);
  useEffect(() => {
    // The same number leaves the state as it was, so the poll doesn't
    // re-render the header every second.
    const readUsage = () => {
      const bytes = appBytesCounted() + examMemoryInUse().total;
      rememberMemory(bytes);
      setUsedBytes(bytes);
    };
    readUsage();
    const timer = setInterval(readUsage, POLL_MS);
    return () => clearInterval(timer);
  }, []);
  return usedBytes;
}

// The 3D view's typical time over a frame, null until it has drawn. A number,
// so an unchanged reading doesn't re-render the button.
function useFrameMs() {
  const [frameMs, setFrameMs] = useState(null);
  useEffect(() => {
    const readFrame = () => setFrameMs(frameSpeed()?.frameMs ?? null);
    readFrame();
    const timer = setInterval(readFrame, POLL_MS);
    return () => clearInterval(timer);
  }, []);
  return frameMs;
}

// A card measure's centre as the button's value: "5 ms", "145 kbps",
// "Measuring…", "–".
function valueOf({ centre }) {
  if (centre.text) return centre.text;
  return centre.number === undefined
    ? "–"
    : `${centre.number} ${centre.unit}`.trim();
}

// The memory in use as the small number: "820 MB", "1.2 GB" ("under 1 MB"
// reads "0 MB", which fits).
function memoryShort(usedBytes) {
  if (usedBytes < ONE_GB / 2048) return { number: "0", unit: "MB" };
  const [number, unit] = splitReading(formatMemory(usedBytes));
  return { number, unit };
}

// Speed units cut to fit under a 26 px ring: "12 Mbps" reads "12Mb".
const SHORT_UNITS = { kbps: "kb", Mbps: "Mb", Gbps: "Gb" };

// A card measure's centre as the small number under the button's ring.
function shortOf({ centre }) {
  if (centre.text) return { number: "…", unit: "" };
  if (centre.number === undefined || centre.number === "–") {
    return { number: "–", unit: "" };
  }
  return {
    number: centre.number,
    unit: SHORT_UNITS[centre.unit] ?? centre.unit,
  };
}

// A card measure as its button shows it (ButtonMeasure's props).
function buttonMeasureOf(measure) {
  return {
    icon: measure.icon,
    name: measure.name,
    value: valueOf(measure),
    short: shortOf(measure),
    share: measure.share,
    tone: measure.tone,
    busy: measure.busy,
  };
}

/**
 * One measure's button, and its card while the pointer rests on it.
 *
 * @param {object} props
 * @param {"memory" | "graphics" | "network"} props.id
 * @param {string} props.label the button's name for a screen reader
 * @param {object} props.measure ButtonMeasure's props
 * @param {object} props.memory what the Memory card shows (CachePeek)
 * @param {boolean} props.isOpen whether this measure's panel is open
 * @param {boolean} props.quiet no card: one of the three panels is open
 * @param {string} props.panelId the open panel's element id
 * @param {(id: string, button: HTMLElement) => void} props.onToggle
 */
function MeasureButton({
  id,
  label,
  measure,
  memory,
  isOpen,
  quiet,
  panelId,
  onToggle,
}) {
  const buttonRef = useRef(null);
  const peekId = useId();
  const [peekAsked, peekHandlers, cardHandlers] = useHoverCard();
  // Never beside an open panel, which says it all.
  const peekShown = peekAsked && !quiet;
  const toggle = () => onToggle(id, buttonRef.current);

  return (
    <>
      <button
        type="button"
        ref={buttonRef}
        data-measure={id}
        // The card stands in for the tooltip.
        data-tip=""
        aria-label={label}
        aria-describedby={peekShown ? peekId : undefined}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={toggle}
        {...peekHandlers}
      >
        <ButtonMeasure {...measure} />
      </button>
      {peekShown && (
        <CachePeek
          id={peekId}
          buttonRef={buttonRef}
          measureId={id}
          memory={memory}
          onOpen={toggle}
          hoverHandlers={cardHandlers}
        />
      )}
    </>
  );
}

function CacheStatus() {
  const { limitBytes, limitGb } = useSyncExternalStore(
    subscribeMemoryLimit,
    getMemoryLimit,
  );
  const usedBytes = useMemoryInUse();
  const frameMs = useFrameMs();
  const network = useNetwork();
  const notice = useConnectionNotice();
  // The measure whose panel is open, or null. One panel serves the three
  // buttons: it goes under the one pressed, and a press on another closes it
  // first (useHeaderPanel).
  const [openId, setOpenId] = useState(null);
  const panel = useHeaderPanel({ onClose: () => setOpenId(null) });
  const panelId = useId();
  useEffect(watchNetwork, []);

  const toggle = (id, button) => {
    panel.buttonRef.current = button;
    if (!panel.open) setOpenId(id);
    panel.toggle();
  };

  const fraction = Math.min(usedBytes / limitBytes, 1);
  const isOver = usedBytes > limitBytes;
  const summary = `${formatMemory(usedBytes)} of ${limitGb} GB`;
  const counted = isWholeAppCounted() ? "by the whole tab" : "by the exams";
  const now = Date.now();
  const graphics = graphicsMeasure({
    speed: frameMs === null ? null : { frameMs },
    lastShowing: null,
    now,
  });
  const net = networkMeasure({ network, notice, now });
  const buttons = [
    {
      id: "memory",
      label: `Memory: ${summary} used ${counted}`,
      measure: {
        icon: "memory",
        name: "Memory",
        value: `${(usedBytes / ONE_GB).toFixed(1)} / ${limitGb} GB`,
        short: memoryShort(usedBytes),
        share: fraction,
        tone: isOver ? "slow" : "memory",
      },
    },
    {
      id: "graphics",
      label: graphics.label,
      measure: buttonMeasureOf(graphics),
    },
    { id: "network", label: net.label, measure: buttonMeasureOf(net) },
  ];

  return (
    <>
      {/* The id stays on the group: layouts hide the three as one (Simple,
          Full screen, narrow headers), and a safe screenshot covers them. */}
      <div
        id="cache-status"
        className={isOver ? "is-over" : undefined}
        role="group"
        aria-label="Memory, graphics and network"
      >
        {buttons.map((button) => (
          <MeasureButton
            key={button.id}
            {...button}
            memory={{
              usedBytes,
              limit: { limitBytes, limitGb },
              history: memoryHistory,
            }}
            isOpen={openId === button.id}
            quiet={openId !== null}
            panelId={panelId}
            onToggle={toggle}
          />
        ))}
      </div>
      {openId !== null && (
        <CachePanel
          key={openId}
          id={panelId}
          panelRef={panel.panelRef}
          only={openId}
          placement={panel.placement}
          scrollName="memoryPanel"
          onClose={panel.toggle}
        />
      )}
    </>
  );
}

export default CacheStatus;

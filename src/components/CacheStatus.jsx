/**
 * The header's memory, graphics and network readout, and the button that
 * opens the Memory panel.
 *
 * Shows the three measures side by side, each a small ring like the card's
 * (same fill, same colours) with its number and name beside it: memory
 * against the curator's limit, the 3D view's time over a frame, and the
 * download speed (the card's own graphicsMeasure and networkMeasure, so the
 * two agree). On narrow headers only the rings show.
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
 * With the pointer resting on the button, a card under it gives the three
 * measures at a glance, memory, graphics and network (CachePeek). It stands
 * in for the button's tooltip, so the button carries no `title`. The pointer
 * can move onto the card, whose rings open the panel on their own tab.
 */
import React, {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { frameSpeed } from "@/engine/volume3d/paneSpeed";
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

// Closes on a press outside the button and the panel, and on Escape, which
// also hands the focus back to the button.
function useDismiss({ open, setOpen, buttonRef, panelRef }) {
  useEffect(() => {
    if (!open) return undefined;
    const isInside = (target) =>
      buttonRef.current?.contains(target) || panelRef.current?.contains(target);
    const onPointerDown = (event) => {
      if (!isInside(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, setOpen, buttonRef, panelRef]);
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
  // The panel's tab when the card opened it; null for the one it had last.
  const [open, setOpen] = useState(false);
  const [openedTab, setOpenedTab] = useState(null);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const panelId = useId();
  const peekId = useId();
  useDismiss({ open, setOpen, buttonRef, panelRef });
  const [peekAsked, peekHandlers, cardHandlers] = useHoverCard();
  useEffect(watchNetwork, []);
  // Never over the open panel, which says it all.
  const peekShown = peekAsked && !open;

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

  return (
    <>
      <button
        type="button"
        id="cache-status"
        className={isOver ? "is-over" : undefined}
        ref={buttonRef}
        aria-label={`Memory: ${summary} used ${counted}. ${graphics.label}. ${net.label}`}
        aria-describedby={peekShown ? peekId : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          setOpenedTab(null);
          setOpen((wasOpen) => !wasOpen);
        }}
        {...peekHandlers}
      >
        <span className="cache-usage-readout">
          <ButtonMeasure
            icon="memory"
            name="Memory"
            value={`${(usedBytes / ONE_GB).toFixed(1)} / ${limitGb} GB`}
            short={memoryShort(usedBytes)}
            share={fraction}
            tone={isOver ? "slow" : "memory"}
          />
          <ButtonMeasure
            icon={graphics.icon}
            name={graphics.name}
            value={valueOf(graphics)}
            short={shortOf(graphics)}
            share={graphics.share}
            tone={graphics.tone}
          />
          <ButtonMeasure
            icon={net.icon}
            name={net.name}
            value={valueOf(net)}
            short={shortOf(net)}
            share={net.share}
            tone={net.tone}
            busy={net.busy}
          />
        </span>
        {/* Marks it as a menu, like the Viewports and Appearance buttons. */}
        <MaterialIcon
          icon={open ? "expand_less" : "expand_more"}
          className="cache-usage-chevron"
        />
      </button>
      {peekShown && (
        <CachePeek
          id={peekId}
          buttonRef={buttonRef}
          usedBytes={usedBytes}
          limit={{ limitBytes, limitGb }}
          memoryHistory={memoryHistory}
          onOpenTab={(tabId) => {
            setOpenedTab(tabId);
            setOpen(true);
          }}
          hoverHandlers={cardHandlers}
        />
      )}
      {open && (
        <CachePanel
          id={panelId}
          panelRef={panelRef}
          tabId={openedTab}
          scrollName="memoryPanel"
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export default CacheStatus;

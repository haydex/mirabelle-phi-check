/**
 * The header's memory readout, and the button that opens the Memory panel.
 *
 * Shows the memory counted against the curator's limit, with a small bar, so
 * it's visible at a glance how full it is (see makeRoom in utilities.js, the
 * limit in lib/cacheSizing, and what is counted in lib/examMemory). With the
 * whole app counted (lib/appMemory), that's everything the app holds in its
 * tab; otherwise the cached exams alone. A full cache is normal: the oldest
 * exams make way for new ones. Only an exam larger than the limit by itself
 * shows as over.
 *
 * Polling (rather than cache events) keeps it simple and cheap: reading the
 * counters is trivial, and per-image cache events fire thousands of times
 * while a volume streams in.
 *
 * With the pointer resting on the button, a card under it gives the two
 * measures at a glance, memory and graphics (CachePeek). It stands in for
 * the button's tooltip, so the button carries no `title`.
 */
import React, {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { appBytesCounted, isWholeAppCounted } from "@/lib/appMemory";
import { getMemoryLimit, subscribeMemoryLimit } from "@/lib/cacheSizing";
import { examMemoryInUse } from "@/lib/examMemory";

import CachePanel, { formatMemory } from "./CachePanel";
import CachePeek from "./CachePeek";

const POLL_MS = 1000;
const ONE_GB = 1024 ** 3;
// How long the pointer rests on the button before its card shows: long
// enough that crossing the title bar doesn't flash it.
const PEEK_DELAY_MS = 250;

function useMemoryInUse() {
  const [usedBytes, setUsedBytes] = useState(0);
  useEffect(() => {
    // The same number leaves the state as it was, so the poll doesn't
    // re-render the header every second.
    const readUsage = () =>
      setUsedBytes(appBytesCounted() + examMemoryInUse().total);
    readUsage();
    const timer = setInterval(readUsage, POLL_MS);
    return () => clearInterval(timer);
  }, []);
  return usedBytes;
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

// Whether the card under the button shows, and the button's handlers that
// decide it: up once the pointer has rested on the button, or the Tab key
// has brought the focus to it, and down when either leaves, at a press (the
// panel opens then) and at Escape. A finger has no hover, and its tap opens
// the panel, which shows the same and more.
function usePeek() {
  const [shown, setShown] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const hide = () => {
    clearTimeout(timer.current);
    setShown(false);
  };
  const showSoon = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(true), PEEK_DELAY_MS);
  };
  const handlers = {
    onPointerEnter: (event) => {
      if (event.pointerType !== "touch") showSoon();
    },
    onPointerLeave: hide,
    onPointerDown: hide,
    onBlur: hide,
    onKeyDown: hide,
    // The Tab key is let go on the button it has moved the focus to.
    onKeyUp: (event) => {
      if (event.key === "Tab") setShown(true);
    },
  };
  return [shown, handlers];
}

function CacheStatus() {
  const { limitBytes, limitGb } = useSyncExternalStore(
    subscribeMemoryLimit,
    getMemoryLimit,
  );
  const usedBytes = useMemoryInUse();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const panelId = useId();
  const peekId = useId();
  useDismiss({ open, setOpen, buttonRef, panelRef });
  const [peekAsked, peekHandlers] = usePeek();
  // Never over the open panel, which says it all.
  const peekShown = peekAsked && !open;

  const fraction = Math.min(usedBytes / limitBytes, 1);
  const isOver = usedBytes > limitBytes;
  const summary = `${formatMemory(usedBytes)} of ${limitGb} GB`;
  const counted = isWholeAppCounted() ? "by the whole tab" : "by the exams";

  return (
    <>
      <button
        type="button"
        id="cache-status"
        className={isOver ? "is-over" : undefined}
        ref={buttonRef}
        aria-label={`Memory: ${summary} used ${counted}`}
        aria-describedby={peekShown ? peekId : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        {...peekHandlers}
      >
        <span className="cache-usage-readout">
          <MaterialIcon icon="memory" className="cache-usage-icon" />
          <span className="cache-usage-label">
            <span>Memory</span>
            <span className="cache-usage-value">
              {(usedBytes / ONE_GB).toFixed(1)} / {limitGb} GB
            </span>
          </span>
          <span className="cache-usage-track">
            <span
              className="cache-usage-fill"
              style={{ width: `${fraction * 100}%` }}
            />
          </span>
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
        />
      )}
      {open && (
        <CachePanel
          id={panelId}
          panelRef={panelRef}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export default CacheStatus;

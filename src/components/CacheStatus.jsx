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
import { appBytesCounted, isWholeAppCounted } from "@/lib/appMemory";
import { getMemoryLimit, subscribeMemoryLimit } from "@/lib/cacheSizing";
import { examMemoryInUse } from "@/lib/examMemory";
import { watchNetwork } from "@/lib/networkSpeed";

import CachePanel, { formatMemory } from "./CachePanel";
import CachePeek from "./CachePeek";

const POLL_MS = 1000;
const ONE_GB = 1024 ** 3;
// How long the pointer rests on the button before its card shows: long
// enough that crossing the title bar doesn't flash it.
const PEEK_DELAY_MS = 250;
// How long the card stays once the pointer has left the button or the card:
// long enough to cross the gap between them.
const PEEK_LINGER_MS = 220;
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

// Whether the card under the button shows, the button's handlers that decide
// it, and the card's: up once the pointer has rested on the button, or the
// Tab key has brought the focus to it, and down a moment after the pointer
// leaves both (so it can cross onto the card), when the focus leaves, at a
// press (the panel opens then) and at Escape. A finger has no hover, and its
// tap opens the panel, which shows the same and more.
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
  const hideSoon = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(false), PEEK_LINGER_MS);
  };
  const stay = () => clearTimeout(timer.current);
  const handlers = {
    onPointerEnter: (event) => {
      if (event.pointerType !== "touch") showSoon();
    },
    onPointerLeave: hideSoon,
    onPointerDown: hide,
    onBlur: hide,
    onKeyDown: hide,
    // The Tab key is let go on the button it has moved the focus to.
    onKeyUp: (event) => {
      if (event.key === "Tab") setShown(true);
    },
  };
  // A press on the card opens the panel (its rings' own handlers run first).
  const cardHandlers = {
    onPointerEnter: stay,
    onPointerLeave: hideSoon,
    onClick: hide,
  };
  return [shown, handlers, cardHandlers];
}

function CacheStatus() {
  const { limitBytes, limitGb } = useSyncExternalStore(
    subscribeMemoryLimit,
    getMemoryLimit,
  );
  const usedBytes = useMemoryInUse();
  // The panel's tab when the card opened it; null for the one it had last.
  const [open, setOpen] = useState(false);
  const [openedTab, setOpenedTab] = useState(null);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const panelId = useId();
  const peekId = useId();
  useDismiss({ open, setOpen, buttonRef, panelRef });
  const [peekAsked, peekHandlers, cardHandlers] = usePeek();
  useEffect(watchNetwork, []);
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
        onClick={() => {
          setOpenedTab(null);
          setOpen((wasOpen) => !wasOpen);
        }}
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
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export default CacheStatus;

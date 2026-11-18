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

const POLL_MS = 1000;
const ONE_GB = 1024 ** 3;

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
  useDismiss({ open, setOpen, buttonRef, panelRef });

  const fraction = Math.min(usedBytes / limitBytes, 1);
  const isOver = usedBytes > limitBytes;
  const summary = `${formatMemory(usedBytes)} of ${limitGb} GB`;
  const counted = isWholeAppCounted()
    ? "Memory Mirabelle's tab uses, as Chrome counts it (the browser's own share is estimated)"
    : "Memory used by the exams kept ready";

  return (
    <>
      <button
        type="button"
        id="cache-status"
        className={isOver ? "is-over" : undefined}
        ref={buttonRef}
        title={counted}
        aria-label={`Memory: ${summary} used`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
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

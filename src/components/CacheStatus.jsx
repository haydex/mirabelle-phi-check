/**
 * Live Cornerstone image-cache usage indicator for the header.
 *
 * Shows used / max cache size with a small utilization bar, so it's visible
 * at a glance how close the exam cache is to evicting older exams (see
 * makeRoomForExam in utilities.js and the sizing policy in lib/cacheSizing).
 * Polling (rather than cache events) keeps it simple and cheap: reading the
 * two counters is trivial, and per-image cache events fire thousands of
 * times while a volume streams in.
 */
import React, { useEffect, useState } from "react";

import * as cornerstone from "@cornerstonejs/core";

const POLL_MS = 1000;
const ONE_GB = 1024 ** 3;

function formatGb(bytes) {
  return (bytes / ONE_GB).toFixed(1);
}

function utilizationBarColor(fraction) {
  if (fraction > 0.9) return "var(--ui-danger)";
  if (fraction > 0.75) return "var(--ui-warning)";
  return "var(--ui-success)";
}

function CacheStatus() {
  const [usage, setUsage] = useState({ used: 0, max: 0 });

  useEffect(() => {
    const readUsage = () => {
      const used = cornerstone.cache.getCacheSize();
      const max = cornerstone.cache.getMaxCacheSize();
      // Keep the previous state object when nothing changed so the poll
      // doesn't re-render the header every second.
      setUsage((prev) =>
        prev.used === used && prev.max === max ? prev : { used, max },
      );
    };
    readUsage();
    const timer = setInterval(readUsage, POLL_MS);
    return () => clearInterval(timer);
  }, []);

  if (!usage.max) return null;

  const fraction = Math.min(usage.used / usage.max, 1);

  return (
    <div
      id="cache-status"
      title={`Cornerstone image cache: ${Math.round(fraction * 100)}% used`}
    >
      <div className="cache-usage-label">
        <span>Cache</span>
        <span>
          {formatGb(usage.used)} / {formatGb(usage.max)} GB
        </span>
      </div>
      <div
        className="cache-usage-track"
        role="progressbar"
        aria-label="Image cache usage"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(fraction * 100)}
      >
        <div
          className="h-full rounded"
          style={{
            width: `${fraction * 100}%`,
            backgroundColor: utilizationBarColor(fraction),
          }}
        />
      </div>
    </div>
  );
}

export default CacheStatus;

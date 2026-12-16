/**
 * The last half hour of checks of Posda, a bar each, newest on the right:
 * the taller the bar, the longer Posda took, and a full red one is no answer.
 * Pointing along it says what a check found. On the server status card and in
 * its panel.
 */
import React, { useState } from "react";

import { formatDuration, formatWhen } from "@/components/CacheSpeed";
import { messages } from "@/lib/messages";

import { checkTone, quickness } from "./describeStatus";
import { CHECKS_KEPT } from "./serverStatus";

const copy = messages.serverStatus.checks;

// The shortest bar, so that a quick answer still shows.
const LEAST_HEIGHT = 0.22;

function barHeight({ ok, ms }) {
  if (!ok) return 1;
  return LEAST_HEIGHT + (1 - LEAST_HEIGHT) * (1 - quickness(ms));
}

function describeCheck({ ok, ms, status }) {
  if (ok) return copy.answered(formatDuration(ms));
  if (status === 401) return copy.signedOut;
  return status ? copy.error(status) : copy.noAnswer;
}

/**
 * @param {object} props
 * @param {import("./serverStatus").PosdaCheck[]} props.checks oldest first
 * @param {number} props.now
 */
export default function CheckStrip({ checks, now }) {
  // By its time, so it stays on its check as new ones push the bars along.
  const [pointedAt, setPointedAt] = useState(null);
  const pointed = checks.find(({ at }) => at === pointedAt);
  const emptySlots = Math.max(CHECKS_KEPT - checks.length, 0);

  return (
    <div
      className="server-checks"
      role="img"
      aria-label={copy.label(checks.length)}
      onPointerLeave={() => setPointedAt(null)}
    >
      <span className="server-checks-bars">
        {Array.from({ length: emptySlots }, (_, slot) => (
          <span
            key={`empty-${slot}`}
            className="server-check"
            onPointerEnter={() => setPointedAt(null)}
          />
        ))}
        {checks.map((check) => (
          <span
            key={check.at}
            className="server-check"
            data-tone={checkTone(check)}
            data-on={check === pointed ? "" : undefined}
            style={{ "--check-height": barHeight(check) }}
            onPointerEnter={() => setPointedAt(check.at)}
          />
        ))}
      </span>
      <span className="server-checks-says">
        <span>
          {pointed ? describeCheck(pointed) : copy.count(checks.length)}
        </span>
        <span>{pointed ? formatWhen(pointed.at, now) : copy.now}</span>
      </span>
    </div>
  );
}

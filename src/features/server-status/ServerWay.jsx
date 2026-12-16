/**
 * The way from this computer to Posda and on to the Masker, as rings joined by
 * lines, on the server status card and at the top of its panel. Light runs
 * along a line while something moves over it, and the line breaks where the
 * way is cut.
 *
 * Posda's ring is fuller the quicker it answers. The Masker's is the review's
 * exams in line, the ones being masked against the ones waiting.
 *
 * The rings' names and states are the Memory button's card's (CachePanel.css).
 */
import React from "react";

import { RatingChip } from "@/components/CacheNetwork";
import MaterialIcon from "@/components/MaterialIcon";
import { RingGauge, RingParts } from "@/components/PerfCharts";
import { messages } from "@/lib/messages";

import { TROUBLE_TONES, posdaMeasure } from "./measures";

const copy = messages.serverStatus;

const RING_THICKNESS = 9;

// A status's tone as the chip's rating, and the chip's icon.
const CHIPS = {
  ok: { rating: "good", icon: "check_circle" },
  none: { rating: "none", icon: "remove" },
  warning: { rating: "slow", icon: "warning" },
  danger: { rating: "heavy", icon: "error" },
};

// What each line between two rings does (serverStatus.css, `data-flow`).
const POSDA_FLOWS = {
  working: "live",
  errors: "live",
  sluggish: "slow",
  slow: "slow",
  signedOut: "held",
  serverDown: "cut",
  unreachable: "cut",
  offline: "cut",
};
const MASKER_FLOWS = {
  working: "live",
  waiting: "ready",
  stalled: "held",
  failing: "held",
};

function Link({ flow = "idle" }) {
  return (
    <span className="server-link" data-flow={flow} aria-hidden="true">
      {flow === "cut" && <MaterialIcon icon="close" />}
    </span>
  );
}

function YouNode({ isOffline }) {
  return (
    <div className="server-you" data-offline={isOffline ? "" : undefined}>
      <span className="server-you-icon">
        <MaterialIcon icon="computer" />
      </span>
      <span className="cache-peek-ring-name">{copy.card.you}</span>
      <span className="cache-peek-of">
        {isOffline ? copy.card.offline : copy.card.online}
      </span>
    </div>
  );
}

/** A ring's place on the way, with its name and state under it. */
function Stop({ name, described, isActive, onPoint, children }) {
  const { rating, icon } = CHIPS[described.tone];
  return (
    <div
      className="cache-peek-ring"
      data-active={isActive ? "" : undefined}
      onPointerEnter={onPoint}
    >
      {children}
      <span className="cache-peek-ring-name">{name}</span>
      <RatingChip rating={rating} label={described.state} icon={icon} />
    </div>
  );
}

function PosdaRing({ posda, check, checking }) {
  const { share, tone, icon, number, unit } = posdaMeasure(posda, check);
  return (
    <RingGauge
      share={share}
      tone={tone}
      busy={checking}
      thickness={RING_THICKNESS}
      label={`${copy.posda.name}: ${posda.state}`}
    >
      {icon ? (
        <MaterialIcon icon={icon} />
      ) : (
        <>
          <strong>{number}</strong>
          <small>{unit}</small>
        </>
      )}
    </RingGauge>
  );
}

function MaskerRing({ masker, reading, checking, partId, onPart }) {
  const label = `${copy.masker.name}: ${masker.state}`;
  const inLine = masker.isCurrent ? reading.waiting + reading.inProcess : 0;
  if (inLine === 0) {
    const trouble = TROUBLE_TONES[masker.tone];
    return (
      <RingGauge
        share={trouble ? 1 : null}
        tone={trouble ?? "masker"}
        busy={checking && masker.kind === "unread"}
        thickness={RING_THICKNESS}
        label={label}
      >
        <MaterialIcon icon="ink_eraser" />
      </RingGauge>
    );
  }
  const parts = ["inProcess", "waiting"].map((id) => ({
    id,
    share: reading[id] / inLine,
    label: copy.card.part(copy.masker.counts[id], reading[id]),
  }));
  // "failed" has no part here: only the exams in line go round the ring.
  const litId = parts.some(({ id }) => id === partId) ? partId : null;
  return (
    <RingParts
      parts={parts}
      activeId={litId}
      onActivate={onPart}
      thickness={RING_THICKNESS}
      label={label}
    >
      <strong>{inLine.toLocaleString("en-US")}</strong>
      <small>{copy.card.queue}</small>
    </RingParts>
  );
}

/**
 * @param {object} props
 * @param {import("./serverStatus").ServerStatus} props.status
 * @param {import("./describeStatus").Description} props.posda
 * @param {import("./describeStatus").Description & { isCurrent: boolean }}
 *   props.masker
 * @param {"posda" | "masker" | null} props.activeId the ring on a raised tile
 * @param {(id: "posda" | "masker") => void} props.onPoint
 * @param {string | null} props.partId the Masker's count pointed at
 * @param {(id: string | null) => void} props.onPart
 * @param {() => void} [props.onOpen] what a press does, if anything
 */
export default function ServerWay({
  status,
  posda,
  masker,
  activeId,
  onPoint,
  partId,
  onPart,
  onOpen,
}) {
  return (
    <div className="server-way" onClick={onOpen}>
      <YouNode isOffline={posda.kind === "offline"} />
      <Link flow={POSDA_FLOWS[posda.kind]} />
      <Stop
        name={copy.posda.name}
        described={posda}
        isActive={activeId === "posda"}
        onPoint={() => onPoint("posda")}
      >
        <PosdaRing
          posda={posda}
          check={status.posda}
          checking={status.checking}
        />
      </Stop>
      <Link flow={MASKER_FLOWS[masker.kind]} />
      <Stop
        name={copy.masker.name}
        described={masker}
        isActive={activeId === "masker"}
        onPoint={() => onPoint("masker")}
      >
        <MaskerRing
          masker={masker}
          reading={status.masker}
          checking={status.checking}
          partId={partId}
          onPart={onPart}
        />
      </Stop>
    </div>
  );
}

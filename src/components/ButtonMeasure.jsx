import React from "react";

import MaterialIcon from "@/components/MaterialIcon";

import { RingGauge } from "./PerfCharts";

/**
 * One measure in a title bar button (Memory, Server status): a small ring,
 * filled as far round as the card's ring and in its colours, with the
 * measure's icon inside, and its number over its name beside it. On narrow
 * headers the name and full number go and a small number under the ring takes
 * their place (CachePanel.css).
 *
 * @param {object} props
 * @param {string} props.icon
 * @param {string} props.name
 * @param {string} props.value
 * @param {{ number: string, unit: string }} props.short
 * @param {number | null} props.share
 * @param {string} props.tone
 * @param {boolean} [props.busy]
 */
export default function ButtonMeasure({
  icon,
  name,
  value,
  short,
  share,
  tone,
  busy,
}) {
  return (
    <span className="cache-usage-measure">
      <span className="cache-usage-stack">
        <RingGauge
          className="cache-usage-gauge"
          share={share}
          tone={tone}
          busy={busy}
          thickness={14}
        >
          <MaterialIcon icon={icon} />
        </RingGauge>
        <span className="cache-usage-short" aria-hidden="true">
          {short.number}
          <small>{short.unit}</small>
        </span>
      </span>
      <span className="cache-usage-label">
        <span className="cache-usage-value">{value}</span>
        <span className="cache-usage-name">{name}</span>
      </span>
    </span>
  );
}

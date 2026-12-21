import React from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { RingGauge } from "@/components/PerfCharts";

import "./readouts.css";

/**
 * A button's icon with what it stands for read out beside it, as the title
 * bar's Memory, Network and Server buttons do (ButtonMeasure): a small ring
 * round the icon, filled as far as the readout's share and in its colours,
 * and the value under it. Without a readout it is the bare icon, so a button
 * looks as it did wherever there is nothing to tell.
 *
 * The readout is as wide as its ring whatever its value, and a longer value
 * spills evenly to both sides, so a count that gains a digit moves nothing.
 *
 * @param {object} props
 * @param {string} props.icon
 * @param {import("./readoutShape").Readout | null} props.readout
 */
export default function Readout({ icon, readout }) {
  if (!readout) return <MaterialIcon icon={icon} />;
  return (
    <span className="readout" data-mark={readout.mark ? "" : undefined}>
      <RingGauge
        className="readout-ring"
        share={readout.share ?? null}
        tone={readout.tone ?? "none"}
        busy={readout.busy}
        thickness={12}
      >
        <MaterialIcon icon={icon} />
      </RingGauge>
      <ReadoutLine value={readout.value} unit={readout.unit} />
      {readout.below && (
        <ReadoutLine value={readout.below.value} unit={readout.below.unit} />
      )}
    </span>
  );
}

function ReadoutLine({ value, unit }) {
  return (
    <span className="readout-value" aria-hidden="true">
      {value}
      {unit && <small>{unit}</small>}
    </span>
  );
}

/**
 * A control's tooltip with its readout said in words after its name.
 *
 * @param {string} name
 * @param {import("./readoutShape").Readout | null} readout
 * @returns {string}
 */
export function tipWithReadout(name, readout) {
  return readout?.tip ? `${name} · ${readout.tip}` : name;
}

import React from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { messages } from "@/lib/messages";

import { selectAdjacentFinding, usePhiSnapshot } from "./phiStore";

/**
 * Beside the review buttons, where a decision is about to be made: how many flags
 * are still open. It informs without getting in the way of the decision.
 */
export default function PhiActionHint() {
  const { active, openCount, confirmedCount } = usePhiSnapshot();
  if (!active || (openCount === 0 && confirmedCount === 0)) return null;

  const { hint } = messages.phi;
  const label =
    openCount > 0 ? hint.toCheck(openCount) : hint.confirmed(confirmedCount);

  return (
    <button
      type="button"
      className="phi-action-hint"
      aria-label={label}
      onClick={() => selectAdjacentFinding(1)}
    >
      <MaterialIcon icon="gpp_maybe" />
      <span className="operation-label">{label}</span>
    </button>
  );
}

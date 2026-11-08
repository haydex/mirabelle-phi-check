import React from "react";
import { useDispatch, useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import {
  setCompactPanel,
  toggleRightPanel,
} from "@/features/presentationSlice";
import { messages } from "@/lib/messages";

import {
  checkStage,
  isCheckRunning,
  phiStatus,
  scanProgress,
} from "./phiStatus";
import { selectAdjacentFinding, usePhiSnapshot } from "./phiStore";

import "./PhiStatusChip.css";

// The chip's words in full, then what the panel adds to them: how far a scan
// has got, why it's incomplete, and how much of the exam was scanned.
function chipTooltip(snapshot, { chip, title }) {
  const lines = [chip];
  if (snapshot.phase === "scanning") lines.push(checkStage(snapshot));
  if (chip === messages.phi.chip.failed) lines.push(title);
  if (!isCheckRunning(snapshot) && snapshot.total > 0) {
    lines.push(messages.phi.status.coverage(snapshot.scanned, snapshot.total));
  }
  return lines.join("\n");
}

/**
 * The exam's PHI state in the header, there whichever panels are open. Clicking
 * it opens the panel and goes to the first flag still to be checked.
 */
export default function PhiStatusChip({ fallback = null }) {
  const dispatch = useDispatch();
  const snapshot = usePhiSnapshot();
  const panelOpen = useSelector((s) => s.presentation.panelConfig.open.right);

  if (!snapshot.active) return fallback;

  const status = phiStatus(snapshot);
  const { tone, icon, chip } = status;
  const isRunning = isCheckRunning(snapshot);
  const hasPercent = snapshot.phase === "scanning";

  const handleClick = () => {
    dispatch(setCompactPanel("right"));
    if (!panelOpen) dispatch(toggleRightPanel());
    selectAdjacentFinding(1);
  };

  return (
    <button
      type="button"
      className={`phi-chip phi-chip--${tone}`}
      title={chipTooltip(snapshot, status)}
      onClick={handleClick}
      aria-live={isRunning ? "off" : "polite"}
    >
      <MaterialIcon icon={icon} />
      <span className="phi-chip-label">{chip}</span>
      {isRunning && (
        <span
          className={`phi-chip-progress${hasPercent ? "" : " is-sweeping"}`}
          aria-hidden="true"
        >
          <span
            className="phi-chip-progress-bar"
            style={
              hasPercent
                ? { transform: `scaleX(${scanProgress(snapshot)})` }
                : undefined
            }
          />
        </span>
      )}
    </button>
  );
}

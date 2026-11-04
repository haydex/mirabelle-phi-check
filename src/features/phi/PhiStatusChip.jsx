import React from "react";
import { useDispatch, useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import { toggleRightPanel } from "@/features/presentationSlice";

import { phiStatus, scanProgress } from "./phiStatus";
import { selectAdjacentFinding, usePhiSnapshot } from "./phiStore";

import "./PhiStatusChip.css";

/**
 * The exam's PHI state in the header, there whichever panels are open. Clicking
 * it opens the panel and goes to the first flag still to be checked.
 */
export default function PhiStatusChip() {
  const dispatch = useDispatch();
  const snapshot = usePhiSnapshot();
  const panelOpen = useSelector((s) => s.presentation.panelConfig.open.right);

  if (!snapshot.active) return null;

  const { tone, icon, chip } = phiStatus(snapshot);
  const isScanning = snapshot.phase === "scanning";

  const handleClick = () => {
    if (!panelOpen) dispatch(toggleRightPanel());
    selectAdjacentFinding(1);
  };

  return (
    <button
      type="button"
      className={`phi-chip phi-chip--${tone}`}
      onClick={handleClick}
      aria-live={isScanning ? "off" : "polite"}
    >
      <MaterialIcon icon={icon} />
      <span className="phi-chip-label">{chip}</span>
      {isScanning && (
        <span className="phi-chip-progress" aria-hidden="true">
          <span
            className="phi-chip-progress-bar"
            style={{ transform: `scaleX(${scanProgress(snapshot)})` }}
          />
        </span>
      )}
    </button>
  );
}

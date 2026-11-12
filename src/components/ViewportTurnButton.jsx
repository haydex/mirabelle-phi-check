/**
 * Corner button on the 3D pane, beside the fit button, that stops the pane
 * turning by itself or turns it again (see useAutoTurn3d).
 */
import React from "react";

import { useStopNativeDoubleClick } from "@/components/ViewportFitButton";

import "./ViewportExpandButton.css";

function ViewportTurnButton({ turning, onToggle }) {
  const buttonRef = useStopNativeDoubleClick();
  const label = turning ? "Stop turning" : "Turn the 3D view by itself";
  return (
    <button
      ref={buttonRef}
      type="button"
      className="viewport-turn-button"
      title={label}
      aria-label={label}
      aria-pressed={turning}
      // Keep the click from reaching the viewport's tools.
      onMouseDownCapture={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      <span className="material-symbols-rounded">
        {turning ? "pause" : "360"}
      </span>
    </button>
  );
}

export default ViewportTurnButton;

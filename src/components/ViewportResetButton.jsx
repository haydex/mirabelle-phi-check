/**
 * Corner button that sends one pane's camera back to how it opened: zoom,
 * pan, slice and 3D rotation (see resetViewportCamera). The fit button beside
 * it keeps the slice and rotation; Reset > Cameras in Tools does every pane.
 */
import React from "react";

import { useStopNativeDoubleClick } from "@/components/ViewportFitButton";
import { resetViewportCamera } from "@/lib/viewportMemory";

import "./ViewportExpandButton.css";

const LABEL = "Reset this view's camera";

function ViewportResetButton({ viewportId }) {
  const buttonRef = useStopNativeDoubleClick();
  return (
    <button
      ref={buttonRef}
      type="button"
      className="viewport-reset-button"
      title={LABEL}
      aria-label={LABEL}
      // Keep the click from reaching the viewport's tools.
      onMouseDownCapture={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        resetViewportCamera(viewportId);
      }}
    >
      <span className="material-symbols-rounded">center_focus_strong</span>
    </button>
  );
}

export default ViewportResetButton;

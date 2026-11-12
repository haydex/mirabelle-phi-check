/**
 * Corner button, beside the expand button, that brings a pane's image back
 * into view when the curator has zoomed or panned it out of sight. Keeps the
 * slice and 3D rotation (see fitViewportToPane); Reset > Cameras is the one
 * that sends every pane back to how it opened.
 */
import React, { useEffect, useRef } from "react";

import { fitViewportToPane } from "@/lib/viewportMemory";

import "./ViewportExpandButton.css";

// The pane expands on a native dblclick listener, which a React handler runs
// too late to stop, so clicking this twice quickly would expand the pane.
export function useStopNativeDoubleClick() {
  const buttonRef = useRef(null);
  useEffect(() => {
    const button = buttonRef.current;
    if (!button) return undefined;
    const stop = (event) => event.stopPropagation();
    button.addEventListener("dblclick", stop);
    return () => button.removeEventListener("dblclick", stop);
  }, []);
  return buttonRef;
}

function ViewportFitButton({ viewportId }) {
  const buttonRef = useStopNativeDoubleClick();
  return (
    <button
      ref={buttonRef}
      type="button"
      className="viewport-fit-button"
      title="Bring the image back into view"
      aria-label="Bring the image back into view"
      // Keep the click from reaching the viewport's tools.
      onMouseDownCapture={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        fitViewportToPane(viewportId);
      }}
    >
      <span className="material-symbols-rounded">fit_screen</span>
    </button>
  );
}

export default ViewportFitButton;

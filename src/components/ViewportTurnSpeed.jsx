/**
 * Slider on the 3D pane, under its corner buttons, for how fast the pane turns
 * by itself. It is Settings > 3D > 3D view turning speed, so a change in
 * either place shows in both.
 */
import React, { useEffect, useRef } from "react";

import { SETTINGS_BY_ID } from "@/features/settings/settingsCatalog";
import {
  chosenValue,
  setSettingValue,
  useSettings,
} from "@/features/settings/settingsStore";

import "./ViewportTurnSpeed.css";

const SETTING_ID = "turnSpeed3d";
const { label, min, max, step, format } = SETTINGS_BY_ID[SETTING_ID];

// What the pane would take as grabbing the volume, which stops the turning,
// or as a double-click, which expands the pane.
const PANE_GESTURES = ["pointerdown", "mousedown", "touchstart", "dblclick"];

// Native listeners: the pane's own are native too, and run before React's.
function useKeepGesturesFromPane() {
  const elementRef = useRef(null);
  useEffect(() => {
    const element = elementRef.current;
    if (!element) return undefined;
    const stop = (event) => event.stopPropagation();
    PANE_GESTURES.forEach((type) =>
      element.addEventListener(type, stop, { passive: true }),
    );
    return () =>
      PANE_GESTURES.forEach((type) => element.removeEventListener(type, stop));
  }, []);
  return elementRef;
}

function ViewportTurnSpeed() {
  const elementRef = useKeepGesturesFromPane();
  // Draws again when the speed changes here or in Settings.
  useSettings();
  const speed = chosenValue(SETTING_ID);
  return (
    <div ref={elementRef} className="viewport-turn-speed" title={label}>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={format(speed)}
        min={min}
        max={max}
        step={step}
        value={speed}
        onChange={(event) =>
          setSettingValue(SETTING_ID, Number(event.target.value))
        }
      />
      <output>{format(speed)}</output>
    </div>
  );
}

export default ViewportTurnSpeed;

/**
 * A simple Button Set component for use in the toolbar or elsewhere
 *
 * Keeps track of which button is active, and calls a callback on click
 *
 * buttonConfig should look like:
    const leftClickGroupButtonConfig = [
		{
			name: "Window Level",
			icon: "exposure",
			action: () => switchLeftClickMode("winlev"),
		},
		{
			name: "Crosshairs",
			icon: "point_scan",
			action: () => switchLeftClickMode("crosshair"),
		},
		{
			name: "Selection",
			icon: "gesture_select",
			action: () => switchLeftClickMode("selection"),
		},

    ];
 */
import React from "react";
import { useEffect, useState } from "react";
import MaterialIcon from "./MaterialIcon";

import "./MaterialButtonSet.css";

// Authored control identifiers only; never derive assistant targets from exam data.
const CURATOR_TARGETS = Object.freeze({
  "Window Level": "window",
  Selection: "selection",
  Zoom: "zoom",
  Pan: "pan",
  Tomo: "tomo",
});

function MaterialButtonSet({
  buttonConfig,
  initialActiveButton,
  noRemember = false,
  labels,
}) {
  const [activeButton, setActiveButton] = useState(initialActiveButton);

  // The choice can change from outside: a new exam resets the tools.
  useEffect(() => {
    setActiveButton(initialActiveButton);
  }, [initialActiveButton]);

  function buttonClick(item) {
    if (item.disabled) {
      return; // ignore clicks on disabled buttons
    }
    item.action(); // call the supplied callback
    if (!noRemember) {
      setActiveButton(item.name);
    }
  }

  function getActiveClass(buttonName) {
    if (buttonName === activeButton) {
      return "active";
    } else {
      return "inactive";
    }
  }

  return (
    <ul className={`material-button-set${labels ? " has-labels" : ""}`}>
      {buttonConfig.map((item, index) => (
        <li key={index}>
          <button
            type="button"
            title={item.name}
            aria-label={item.name}
            data-curator-target={
              Object.hasOwn(CURATOR_TARGETS, item.name)
                ? CURATOR_TARGETS[item.name]
                : undefined
            }
            aria-pressed={noRemember ? undefined : item.name === activeButton}
            onClick={() => buttonClick(item)}
            className={`${getActiveClass(item.name)}${item.disabled ? " disabled" : ""}${item.dimmed ? " dimmed" : ""}`}
            disabled={item.disabled}
            aria-disabled={item.disabled || item.dimmed || undefined}
          >
            <MaterialIcon icon={item.icon} />
            {labels && (
              <span className="tool-button-label">
                {labels[item.name] ?? item.name}
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

export default MaterialButtonSet;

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
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import MaterialIcon from "./MaterialIcon";
import { SHORTCUTS, shortcutProps } from "@/features/shortcuts/shortcuts";
import { ShortcutBinding } from "@/features/shortcuts/useShortcut";

import "./MaterialButtonSet.css";

// Authored control identifiers only; never derive assistant targets from exam data.
const CURATOR_TARGETS = Object.freeze({
  "Window Level": "window",
  Selection: "selection",
  Zoom: "zoom",
  Pan: "pan",
  Tomo: "tomo",
});

/**
 * Slides the set's marker to the chosen button. The button's place and size
 * go on the list as CSS variables, and MaterialButtonSet.css draws the marker
 * there and moves it, so a switch reads as one thing moving, not two buttons
 * changing colour. A set with no chosen button (navigation, reset) has none.
 */
function useChoiceMarker(listRef, activeName, activeDisabled, buttonCount) {
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return undefined;
    const place = () => {
      const button = list.querySelector("button.active");
      // Nothing to mark, or the set isn't laid out (its panel is hidden).
      if (!button || button.offsetWidth === 0) {
        list.removeAttribute("data-marker");
        return;
      }
      list.style.setProperty("--marker-x", `${button.offsetLeft}px`);
      list.style.setProperty("--marker-y", `${button.offsetTop}px`);
      list.style.setProperty("--marker-width", `${button.offsetWidth}px`);
      list.style.setProperty("--marker-height", `${button.offsetHeight}px`);
      list.toggleAttribute("data-marker-dim", button.disabled);
      if (list.hasAttribute("data-marker")) return;
      // It appears in place, and only moves from then on.
      list.setAttribute("data-marker", "placed");
      requestAnimationFrame(() => {
        if (list.hasAttribute("data-marker")) {
          list.setAttribute("data-marker", "moving");
        }
      });
    };
    place();
    // The panel can be dragged wider, and the interface size can change.
    const sizes = new ResizeObserver(place);
    sizes.observe(list);
    return () => sizes.disconnect();
    // Placed again when the chosen button becomes usable (Select, once the
    // image is ready), so the marker stops being dimmed with it.
  }, [listRef, activeName, activeDisabled, buttonCount]);
}

/**
 * Tells `onPeek` which button the pointer or the keyboard is on, and null as
 * it leaves: for a button that shows a card of its own.
 */
function peekProps(onPeek) {
  if (!onPeek) return {};
  return {
    onPointerEnter: (event) =>
      event.pointerType !== "touch" && onPeek(event.currentTarget),
    onPointerLeave: () => onPeek(null),
    onFocus: (event) =>
      event.currentTarget.matches(":focus-visible") &&
      onPeek(event.currentTarget),
    onBlur: () => onPeek(null),
  };
}

function MaterialButtonSet({
  buttonConfig,
  initialActiveButton,
  noRemember = false,
  labels,
  // False for a second copy of a set: a key bound twice would work twice.
  bindsKeys = true,
}) {
  const [activeButton, setActiveButton] = useState(initialActiveButton);
  const listRef = useRef(null);
  const chosen = buttonConfig.find((item) => item.name === activeButton);
  useChoiceMarker(
    listRef,
    noRemember ? null : activeButton,
    Boolean(chosen?.disabled),
    buttonConfig.length,
  );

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
    <ul
      ref={listRef}
      className={`material-button-set${labels ? " has-labels" : ""}`}
    >
      {buttonConfig.map((item, index) => (
        <li key={index}>
          {/* A button's key works it from anywhere on the page. (A key the
              review page binds itself is only shown on the button.) */}
          {bindsKeys && item.shortcut && !SHORTCUTS[item.shortcut].external && (
            <ShortcutBinding
              id={item.shortcut}
              enabled={!item.disabled}
              onTrigger={() => buttonClick(item)}
            />
          )}
          <button
            type="button"
            // A button with a card of its own (`onPeek`) has no tooltip.
            title={item.onPeek ? undefined : (item.title ?? item.name)}
            // What the tooltip says, where a name alone isn't enough.
            data-tip={item.onPeek ? "" : item.tip}
            {...peekProps(item.onPeek)}
            aria-label={item.name}
            {...(item.shortcut ? shortcutProps(item.shortcut) : {})}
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

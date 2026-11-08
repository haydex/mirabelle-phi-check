/**
 * Focus mode: the image viewer fills the screen, and the header, side panels,
 * filters and review actions float over it. The layout is all CSS
 * (focusMode.css), keyed on <html data-focus-mode>, the way Safe Screenshot
 * keys its masks on <html data-safe-shot>.
 *
 * Three styles say how those controls show, picked beside this button and
 * remembered: floating over the images (the default), hidden until the
 * pointer reaches their edge of the screen, or folded into icons that open
 * their part when pointed at (revealOnHover.js, FocusIcons).
 *
 * It also asks the browser for full screen. The browser keeps Esc for leaving
 * full screen, so leaving full screen leaves focus mode too. Where full screen
 * isn't allowed, focus mode still fills the window and this button leaves it.
 */
import React, { useEffect, useState } from "react";
import MaterialIcon from "@/components/MaterialIcon";
import FocusIcons from "./FocusIcons";
import { revealEdges, revealParts } from "./revealOnHover";

import "./focusMode.css";

const STYLES = [
  {
    id: "floating",
    icon: "push_pin",
    label: "Keep the controls on screen, over the images",
  },
  {
    id: "auto-hide",
    icon: "visibility_off",
    label: "Hide the controls until the pointer reaches an edge",
  },
  {
    id: "icons",
    icon: "apps",
    label: "Show the controls as icons that open when pointed at",
  },
];
const STYLE_KEY = "mirabelle.focusControls";

function enterFullScreen() {
  const root = document.documentElement;
  if (!root.requestFullscreen || document.fullscreenElement) return;
  root.requestFullscreen().catch((error) => {
    console.warn(
      "[FocusMode] Full screen refused; focusing in the window.",
      error,
    );
  });
}

function leaveFullScreen() {
  if (!document.fullscreenElement) return;
  document.exitFullscreen().catch((error) => {
    console.warn("[FocusMode] Could not leave full screen.", error);
  });
}

function readStyle() {
  try {
    const saved = localStorage.getItem(STYLE_KEY);
    return STYLES.some(({ id }) => id === saved) ? saved : "floating";
  } catch (error) {
    console.warn("[FocusMode] Couldn't read the saved controls style.", error);
    return "floating";
  }
}

function saveStyle(style) {
  try {
    localStorage.setItem(STYLE_KEY, style);
  } catch (error) {
    console.warn("[FocusMode] Couldn't save the controls style.", error);
  }
}

export default function FocusModeToggle({ available }) {
  const [focused, setFocused] = useState(false);
  const [style, setStyle] = useState(readStyle);
  const [openPart, setOpenPart] = useState(null);
  const active = focused && available;

  // A page with no exam on screen has nothing to focus on. Leaving one ends
  // focus mode rather than resuming it on the next exam opened.
  useEffect(() => {
    if (!available) setFocused(false);
  }, [available]);

  useEffect(() => {
    if (!active) return undefined;
    const root = document.documentElement;
    root.setAttribute("data-focus-mode", style);
    return () => root.removeAttribute("data-focus-mode");
  }, [active, style]);

  useEffect(() => {
    if (!active) return undefined;
    const onFullScreenChange = () => {
      if (!document.fullscreenElement) setFocused(false);
    };
    document.addEventListener("fullscreenchange", onFullScreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullScreenChange);
      leaveFullScreen();
    };
  }, [active]);

  // The pointer is on these buttons when auto-hide starts, so the header
  // starts out showing.
  useEffect(() => {
    if (!active || style !== "auto-hide") return undefined;
    return revealEdges(document.documentElement, ["top"]);
  }, [active, style]);

  useEffect(() => {
    if (!active || style !== "icons") return undefined;
    return revealParts(document.documentElement, setOpenPart);
  }, [active, style]);

  const toggleFocus = () => {
    // Full screen needs the click itself, so it can't wait for an effect.
    if (!active) enterFullScreen();
    setFocused(!active);
  };

  const chooseStyle = (next) => {
    saveStyle(next);
    setStyle(next);
  };

  let title = "Focus mode: images fill the screen";
  if (!available) title = "Open an exam to focus on its images";
  else if (active) title = "Leave focus mode";

  return (
    <div className="focus-mode-controls">
      {active && (
        <div
          className="focus-mode-styles"
          role="group"
          aria-label="How the controls show"
        >
          {STYLES.map(({ id, icon, label }) => (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={style === id}
              onClick={() => chooseStyle(id)}
            >
              <MaterialIcon icon={icon} />
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className="focus-mode-toggle"
        title={title}
        aria-label="Focus mode"
        aria-pressed={active}
        disabled={!available}
        onClick={toggleFocus}
      >
        <MaterialIcon icon={active ? "fullscreen_exit" : "fullscreen"} />
      </button>
      {active && style === "icons" && <FocusIcons openPart={openPart} />}
    </div>
  );
}

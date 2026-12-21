/**
 * Full screen (focus mode): the images take the whole screen. The layout is
 * all CSS (focusMode.css), keyed on <html data-focus-mode>, the way Safe
 * Screenshot keys its masks on <html data-safe-shot>.
 *
 * Five styles say where the controls go, picked beside this button and
 * remembered:
 * - Clear: a slim bar on top and a rail of icons each side, beside the
 *   images. Nothing covers them; a panel opens from its icon.
 * - Floating: the header, panels and bars stay on screen, over the images.
 * - Auto-hide: they wait out of sight until the pointer reaches their edge
 *   of the screen, or the tab on it (revealOnHover.js, FocusEdgeHandles).
 * - Icons: they fold into icons over the images, and open when pointed at.
 * - Dock: they gather into one dock of icons in the middle of each edge of
 *   the screen: the header on top, the panels' icons on the two sides and the
 *   review actions at the bottom (focusDock.css).
 *
 * It also asks the browser for full screen. The browser keeps Esc for leaving
 * full screen, so leaving full screen leaves focus mode too. Where full screen
 * isn't allowed, focus mode still fills the window and this button leaves it.
 */
import React, { useEffect, useRef, useState } from "react";
import MaterialIcon from "@/components/MaterialIcon";
import { shortcutProps } from "@/features/shortcuts/shortcuts";
import useShortcut from "@/features/shortcuts/useShortcut";
import FocusEdgeHandles from "./FocusEdgeHandles";
import FocusIcons from "./FocusIcons";
import { setFocusStyle } from "./focusStore";
import { followPaneInsets } from "./paneInsets";
import {
  enterFullScreenOnNextClick,
  reloadKeepingFullScreen,
  takeFullScreenResume,
} from "./reloadInFullScreen";
import useBrowserFullScreen from "./useBrowserFullScreen";
import { revealEdges } from "./revealOnHover";

import "./focusMode.css";
// After focusMode.css: the Dock style builds on its overlay rules.
import "./focusDock.css";

const STYLES = [
  {
    id: "clear",
    icon: "width_full",
    name: "Clear",
    label:
      "Clear: a slim bar and icon rails beside the images. Nothing covers them.",
  },
  {
    id: "floating",
    icon: "push_pin",
    name: "Floating",
    label: "Floating: the controls stay on screen, over the images.",
  },
  {
    id: "auto-hide",
    icon: "visibility_off",
    name: "Auto-hide",
    label: "Auto-hide: the controls hide until the pointer reaches an edge.",
  },
  {
    id: "icons",
    icon: "apps",
    name: "Icons",
    label:
      "Icons: the controls fold into icons over the images and open when pointed at.",
  },
  {
    id: "dock",
    icon: "dock_to_bottom",
    name: "Dock",
    label:
      "Dock: the controls gather into a dock of icons in the middle of each edge.",
  },
];
// What a browser with no style saved gets. A curator's own pick is kept.
const DEFAULT_STYLE = "dock";
const STYLE_KEY = "mirabelle.focusControls";
// The styles that lay the controls over the images, on one shared grid.
const OVERLAY_STYLES = new Set(["floating", "auto-hide", "icons", "dock"]);
// The ones that leave something over the panes all the time (Auto-hide leaves
// its edge tabs, Dock its docks).
const COVERING_STYLES = OVERLAY_STYLES;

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
    return STYLES.some(({ id }) => id === saved) ? saved : DEFAULT_STYLE;
  } catch (error) {
    console.warn("[FocusMode] Couldn't read the saved controls style.", error);
    return DEFAULT_STYLE;
  }
}

function saveStyle(style) {
  try {
    localStorage.setItem(STYLE_KEY, style);
  } catch (error) {
    console.warn("[FocusMode] Couldn't save the controls style.", error);
  }
}

// The Settings dialog (features/settings) picks the style too.
const STYLE_EVENT = "mirabelle:focus-style";
export const FOCUS_STYLES = STYLES;
export const DEFAULT_FOCUS_STYLE = DEFAULT_STYLE;
export const FOCUS_STYLE_EVENT = STYLE_EVENT;
export const readFocusStyle = readStyle;

export function chooseFocusStyle(style) {
  saveStyle(style);
  window.dispatchEvent(new CustomEvent(STYLE_EVENT, { detail: style }));
}

export default function FocusModeToggle({ available }) {
  const [focused, setFocused] = useState(false);
  const [style, setStyle] = useState(readStyle);
  const active = focused && available;
  // Set when this page came from the Reload button in Full screen.
  const resumeRef = useRef(null);
  if (resumeRef.current === null) resumeRef.current = takeFullScreenResume();
  const [awaitingFullScreen, setAwaitingFullScreen] = useState(false);
  const browserFullScreen = useBrowserFullScreen();
  // The app's Full screen needs the note to come back after the reload; the
  // browser's own full screen survives a reload by itself.
  const reloadPage = () => {
    if (active) reloadKeepingFullScreen();
    else window.location.reload();
  };

  // After a reload from Full screen, come back to it once the exam is on
  // screen. The browser part waits for the first click.
  useEffect(() => {
    if (!available || !resumeRef.current) return;
    resumeRef.current = false;
    setFocused(true);
    setAwaitingFullScreen(true);
  }, [available]);

  useEffect(() => {
    if (!active || !awaitingFullScreen) return undefined;
    return enterFullScreenOnNextClick(() => {
      setAwaitingFullScreen(false);
      enterFullScreen();
    });
  }, [active, awaitingFullScreen]);

  useEffect(() => {
    const onChosen = (event) => setStyle(event.detail);
    window.addEventListener(STYLE_EVENT, onChosen);
    return () => window.removeEventListener(STYLE_EVENT, onChosen);
  }, []);

  // A page with no exam on screen has nothing to focus on. Leaving one ends
  // focus mode rather than resuming it on the next exam opened.
  useEffect(() => {
    if (!available) setFocused(false);
  }, [available]);

  useEffect(() => {
    if (!active) return undefined;
    const root = document.documentElement;
    root.setAttribute("data-focus-mode", style);
    root.toggleAttribute("data-focus-overlay", OVERLAY_STYLES.has(style));
    setFocusStyle(style);
    return () => {
      root.removeAttribute("data-focus-mode");
      root.removeAttribute("data-focus-overlay");
      setFocusStyle(null);
    };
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
    if (!active || !COVERING_STYLES.has(style)) return undefined;
    return followPaneInsets(style);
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

  const styleName = (id) => STYLES.find((entry) => entry.id === id).name;
  useShortcut(
    "screen.focus",
    () => {
      toggleFocus();
      return active ? "Full screen off" : `Full screen: ${styleName(style)}`;
    },
    { enabled: available },
  );
  useShortcut(
    "screen.style",
    () => {
      const index = STYLES.findIndex(({ id }) => id === style);
      const next = STYLES[(index + 1) % STYLES.length].id;
      chooseStyle(next);
      return `Full screen: ${styleName(next)}`;
    },
    { enabled: active },
  );

  let title = "Full screen: the images take the whole screen";
  if (!available) title = "Open an exam to use Full screen";
  else if (active) title = "Leave Full screen";

  return (
    <div className="focus-mode-controls">
      {active && (
        <div
          className="focus-mode-styles"
          role="group"
          aria-label="Where the controls go in Full screen"
        >
          {STYLES.map(({ id, icon, name, label }) => (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={name}
              aria-pressed={style === id}
              onClick={() => chooseStyle(id)}
            >
              <MaterialIcon icon={icon} />
            </button>
          ))}
        </div>
      )}
      {(active || browserFullScreen) && (
        <button
          type="button"
          className="focus-mode-reload"
          title="Reload the page and stay in full screen"
          aria-label="Reload page"
          onClick={reloadPage}
        >
          <MaterialIcon icon="refresh" />
        </button>
      )}
      <button
        type="button"
        className="focus-mode-toggle"
        title={title}
        aria-label="Focus mode"
        aria-pressed={active}
        disabled={!available}
        {...shortcutProps("screen.focus")}
        onClick={toggleFocus}
      >
        <MaterialIcon icon={active ? "fullscreen_exit" : "fullscreen"} />
      </button>
      {active && style === "icons" && <FocusIcons />}
      {active && style === "auto-hide" && <FocusEdgeHandles />}
    </div>
  );
}

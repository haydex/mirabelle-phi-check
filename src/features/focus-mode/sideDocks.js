/**
 * The sides of the page that are docks: groups of icon buttons floating over
 * the images. Full screen's Dock style makes all four of them docks, and in
 * the normal window each side the curator hides becomes one.
 *
 * The title bar works them out (useSideDocks) and names them in <html
 * data-docks="top left">, which the stylesheets follow: focusDock.css dresses
 * them, sideDocks.css places them in the normal window. Components that lay
 * themselves out differently in a dock ask useIsDocked.
 */
import { useLayoutEffect, useEffect, useSyncExternalStore } from "react";
import { useSelector } from "react-redux";

import useMediaQuery from "@/hooks/useMediaQuery";
import { useGlassPanelMenus } from "@/lib/glassStyle";
import { SIDES } from "@/lib/shownSides";

import useDockLens from "./dockLens";
import { getFocusStyle, subscribeFocusStyle } from "./focusStore";
import { followPaneInsets } from "./paneInsets";

import "./sideDocks.css";

const ALL_SIDES = SIDES.map(({ id }) => id).join(" ");
const COLUMNS = new Set(["left", "right"]);

const listeners = new Set();
let docks = "";

function setDocks(next) {
  if (next === docks) return;
  docks = next;
  if (docks) document.documentElement.dataset.docks = docks;
  else delete document.documentElement.dataset.docks;
  listeners.forEach((listener) => listener());
}

function subscribeDocks(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether `side` is a dock right now. */
export const isDocked = (side) => docks.split(" ").includes(side);

/** The same, kept up to date. */
export function useIsDocked(side) {
  return useSyncExternalStore(subscribeDocks, () => isDocked(side));
}

/**
 * Keeps the docks in step with what the curator hides. For the title bar,
 * which is on every page; `available` says an exam is on screen. Narrow
 * screens have drawers instead, and the other Full screen styles place the
 * controls their own way.
 */
export function useSideDocks(available) {
  const { open, visibility } = useSelector(
    (state) => state.presentation.panelConfig,
  );
  const focusStyle = useSyncExternalStore(subscribeFocusStyle, getFocusStyle);
  const glassMenus = useGlassPanelMenus();
  const wide = useMediaQuery("(min-width: 1101px)");

  const isHidden = (side) => {
    if (!COLUMNS.has(side)) return !open[side];
    return visibility[side] && (glassMenus || !open[side]);
  };
  const hiddenSides = () =>
    SIDES.map(({ id }) => id)
      .filter(isHidden)
      .join(" ");
  const inWindow = available && wide && focusStyle === null;
  const next = inWindow ? hiddenSides() : "";
  const wanted = focusStyle === "dock" ? ALL_SIDES : next;

  useLayoutEffect(() => {
    setDocks(wanted);
  }, [wanted]);
  useLayoutEffect(() => () => setDocks(""), []);

  useDockLens(wanted !== "");

  // The panes' own controls step out from under the docks. Full screen
  // follows its own styles (FocusModeToggle).
  const followsPanes = next !== "";
  useEffect(
    () => (followsPanes ? followPaneInsets("dock") : undefined),
    [followsPanes],
  );
}

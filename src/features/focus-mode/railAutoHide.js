/**
 * Floating bars that wait out of sight (Settings > Panels > Floating bars,
 * on by default): the title bar, the two side rails and the review actions,
 * each where it floats over the images (the docks, sideDocks.js). A bar that
 * has room of its own beside the images stays, or that room would be empty.
 *
 * A waiting bar leaves one button in the middle of its edge (EdgeHandles),
 * which reads out the main thing behind it. Pointing at that button, at that
 * edge of the screen, or at the bar and what it opened shows the bar; a
 * click on the button, or on the pin that shows with the bar, keeps it.
 *
 * A hidden bar keeps its place and size, so nothing on the page moves when
 * it shows, and the panes' own controls stay clear of it either way.
 *
 * The layout calls useRailAutoHide, which names the sides in <html
 * data-rail-auto="top left"> (those that can hide) and data-rail-hidden
 * (those out of sight now); railAutoHide.css follows.
 */
import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";

import {
  setSettingValue,
  settingValue,
  useSettings,
} from "@/features/settings/settingsStore";
import { railPinSettingId } from "@/features/title-bar/barItems";

import {
  getRailsInReach,
  holdRailReveal,
  subscribeRailsInReach,
} from "./revealOnHover";
import { useIsDocked } from "./sideDocks";

import "./railAutoHide.css";

export const RAIL_SIDES = ["top", "left", "right", "bottom"];

export const isRailPinned = (side) =>
  settingValue(railPinSettingId(side)) === true;

export function toggleRailPin(side) {
  setSettingValue(railPinSettingId(side), !isRailPinned(side));
}

function writeSides(name, sides) {
  const { dataset } = document.documentElement;
  if (sides) dataset[name] = sides;
  else delete dataset[name];
}

/**
 * Keeps the two attributes in step. `heldSides` are the sides whose bar has
 * something open: each stays for as long as that does.
 *
 * @param {string[]} heldSides
 * @returns {string} the sides out of sight now, as "top left"
 */
export function useRailAutoHide(heldSides) {
  useSettings();
  const docked = {
    top: useIsDocked("top"),
    left: useIsDocked("left"),
    right: useIsDocked("right"),
    bottom: useIsDocked("bottom"),
  };
  const autoHides = settingValue("railAutoHide") !== false;
  const able = RAIL_SIDES.filter((side) => autoHides && docked[side]);
  // Followed while a bar could hide, pinned or not, so that the pointer's
  // place is known the moment a pin is let go.
  const follows = able.length > 0;
  useEffect(() => (follows ? holdRailReveal() : undefined), [follows]);
  const inReach = useSyncExternalStore(subscribeRailsInReach, getRailsInReach);

  const isHidden = (side) =>
    !isRailPinned(side) &&
    !heldSides.includes(side) &&
    !inReach.split(" ").includes(side);
  const auto = able.join(" ");
  const hidden = able.filter(isHidden).join(" ");

  useLayoutEffect(() => writeSides("railAuto", auto), [auto]);
  useLayoutEffect(() => writeSides("railHidden", hidden), [hidden]);
  useLayoutEffect(
    () => () => {
      writeSides("railAuto", "");
      writeSides("railHidden", "");
    },
    [],
  );
  return hidden;
}

/**
 * Cards that turn in 3D under the pointer (CardHover3D): whether each list
 * of cards does, and which one card is turning now.
 *
 * Each list has its own switch, off until the curator turns it on, kept in
 * this browser: the home page's Recent images, the library, and a review's
 * grid. Only one card turns at a time: each holds a WebGL canvas and a copy
 * of its exam, and a browser allows only so many canvases.
 */
import { useSyncExternalStore } from "react";

import { readSavedChoice, saveChoice } from "@/lib/savedChoice";

export const CARDS_3D_KEY = "mirabelle.explorerCards3d";
export const CARD_LISTS = Object.freeze(["home", "library", "review"]);

const isSwitches = (value) =>
  value !== null &&
  typeof value === "object" &&
  Object.entries(value).every(
    ([list, on]) => CARD_LISTS.includes(list) && typeof on === "boolean",
  );

let switches = readSavedChoice(CARDS_3D_KEY, {}, isSwitches);
let turning = null;
const listeners = new Set();

function changed() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The list a card is on, from the Explorer address it was opened from
 * (PlaceCard's `from`): the home page's, or the library's.
 */
export function cardListOf(from) {
  if (from === "/") return "home";
  if (from?.startsWith("/explore")) return "library";
  return null;
}

/** Whether `list`'s cards turn in 3D, and what switches it. */
export function useCards3d(list) {
  const on = useSyncExternalStore(subscribe, () => switches[list] === true);
  const flip = () => {
    switches = { ...switches, [list]: !on };
    saveChoice(CARDS_3D_KEY, switches);
    changed();
  };
  return [on, flip];
}

/** Whether the card `token` is the one turning. */
export function useTurningCard(token) {
  return useSyncExternalStore(subscribe, () => turning === token);
}

/** The card `token` turns now; any other stops. */
export function startTurning(token) {
  if (turning === token) return;
  turning = token;
  changed();
}

/** The card `token` stops, if it is the one turning. */
export function stopTurning(token) {
  if (turning !== token) return;
  turning = null;
  changed();
}

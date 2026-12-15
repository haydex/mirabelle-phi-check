/**
 * How large the place cards are, on the library and on the home page: one
 * choice for both, kept in this browser. The widths each size stands for are
 * in CardSizeControl.css, picked by the `data-card-size` on what holds the
 * cards. A review's grid has its own tile sizes (IecExplorer).
 */
import { useSyncExternalStore } from "react";

import { isOneOf, readSavedChoice, saveChoice } from "@/lib/savedChoice";

const CARD_SIZE_KEY = "mirabelle.explorerCardSize";
export const CARD_SIZES = Object.freeze(["small", "medium", "large"]);

let size = readSavedChoice(CARD_SIZE_KEY, "medium", isOneOf(CARD_SIZES));
const listeners = new Set();

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function chooseSize(next) {
  size = next;
  saveChoice(CARD_SIZE_KEY, next);
  listeners.forEach((listener) => listener());
}

/**
 * The cards' size, and what chooses another.
 *
 * @returns {["small" | "medium" | "large", (size: string) => void]}
 */
export function useCardSize() {
  return [useSyncExternalStore(subscribe, () => size), chooseSize];
}

import { useEffect, useSyncExternalStore } from "react";

import { placeKey } from "./explorerPlaces";
import { rememberExplorerReturn } from "./explorerReturn";

/*
 * The chosen image on a page of cards that previews them: the library and
 * the home page. A click on an image's card opens it in its viewer. While
 * such a page is up, the button in the card's corner chooses it instead and
 * shows its preview. Each page's choice is its own, kept for the visit, so
 * coming back from the viewer finds the same preview, as a review's page
 * does. A page is named by the address its cards are opened
 * from (PlaceCard's `from`).
 */
let state = { openPages: {}, chosen: {} };
const listeners = new Set();

function update(changes) {
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const useChoiceState = () => useSyncExternalStore(subscribe, () => state);

function choose(page, place) {
  update({ chosen: { ...state.chosen, [page]: place } });
}

function countOpen(page, by) {
  const count = (state.openPages[page] ?? 0) + by;
  update({ openPages: { ...state.openPages, [page]: count } });
}

/**
 * For a page of cards that previews them: its chosen image (a place, or
 * null) and what chooses one (null closes the preview).
 *
 * @param {string} page the address the page's cards are opened from
 * @returns {[object | null, (place: object | null) => void]}
 */
export function usePageChoice(page) {
  useEffect(() => {
    countOpen(page, 1);
    return () => countOpen(page, -1);
  }, [page]);
  const { chosen } = useChoiceState();
  return [chosen[page] ?? null, (place) => choose(page, place)];
}

/** The library page's chosen image (usePageChoice). */
export const useLibraryChoice = () => usePageChoice("/explore");

// A click with a modifier keeps the link's own meaning (a new tab, say).
const withModifier = (event) =>
  event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

/**
 * What a card's link does: a click or Enter follows it. On a page that
 * previews (the library, the home page), the corner button of an image's
 * card (`.place-card__go`) shows its preview instead. Returns whether the
 * card `previews`, whether it is `chosen`, and the link's handler.
 *
 * @param {object} place
 * @param {string} from the Explorer address the card is on
 */
export function useCardChoice(place, from) {
  const { openPages, chosen: chosenBy } = useChoiceState();
  const isExam = place.scope === "exam";
  const remember = () => {
    if (isExam) rememberExplorerReturn(place, from);
  };
  if (!(openPages[from] > 0) || !isExam) {
    return { previews: false, chosen: false, onClick: remember };
  }
  const chosen = chosenBy[from];

  return {
    previews: true,
    chosen: Boolean(chosen) && placeKey(chosen) === placeKey(place),
    onClick: (event) => {
      const onCorner = event.target.closest?.(".place-card__go");
      if (withModifier(event) || !onCorner) {
        remember();
        return;
      }
      event.preventDefault();
      choose(from, place);
    },
  };
}

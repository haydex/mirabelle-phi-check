import { useEffect, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";

import { placeKey } from "./explorerPlaces";
import { rememberExplorerReturn } from "./explorerReturn";

/*
 * The chosen image on a page of cards that previews them: the library and
 * the home page. While such a page is up, a click on an image's card there
 * chooses it and shows its preview; a double click or Enter opens it.
 * Anywhere else a card opens at once. Each page's choice is its own, kept
 * for the visit, so coming back from the viewer finds it still chosen, as a
 * review's page does. A page is named by the address its cards are opened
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
 * What a card's link does: on a page that previews (the library, the home
 * page), an image's card chooses it with a click and opens it with a double
 * click or Enter; anywhere else, and for a review's card, a click follows
 * the link. Returns `chosen` and the link's handlers.
 *
 * @param {object} place
 * @param {string} from the Explorer address the card is on
 * @param {string} to where the card's link goes
 */
export function useCardChoice(place, from, to) {
  const navigate = useNavigate();
  const { openPages, chosen: chosenBy } = useChoiceState();
  const isExam = place.scope === "exam";
  const remember = () => {
    if (isExam) rememberExplorerReturn(place, from);
  };
  if (!(openPages[from] > 0) || !isExam) {
    return { chosen: false, onClick: remember };
  }
  const chosen = chosenBy[from];

  const open = () => {
    remember();
    navigate(to);
  };
  return {
    chosen: Boolean(chosen) && placeKey(chosen) === placeKey(place),
    onClick: (event) => {
      // The corner "open" button, like a modifier click, lets the link
      // take the reader to the viewer instead of choosing the card.
      if (withModifier(event) || event.target.closest?.(".place-card__go")) {
        remember();
        return;
      }
      event.preventDefault();
      choose(from, place);
    },
    onDoubleClick: open,
    onKeyDown: (event) => {
      if (event.key !== "Enter" || withModifier(event)) return;
      event.preventDefault();
      open();
    },
  };
}

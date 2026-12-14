/**
 * Whether dialogs reopen as they were left: the same place and size, the
 * same tab or section, and the same search. Appearance > Reopen dialogs.
 *
 * Each dialog always notes these as it goes; the choice only decides whether
 * they are used when it opens. So switching back to "As left" brings back
 * the last place, tab and search, even ones left while it was "Fresh".
 *
 * Searches are kept under their own key, never in a saved setup (SETUP_PARTS
 * leaves it out on purpose): a setup file carries nothing typed by hand.
 * Nor are scroll places: where a list was left is no choice to carry over.
 * Each tab keeps its own scroll place, so switching tabs never loses it.
 */

import { useLayoutEffect, useRef, useState } from "react";

import { isOneOf, readSavedChoice, saveChoice } from "@/lib/savedChoice";

export const REOPEN_DIALOGS_KEY = "mirabelle.dialogs.reopen";

export const REOPEN_DIALOGS_CHOICES = Object.freeze([
  Object.freeze({ id: "asLeft", label: "As left" }),
  Object.freeze({ id: "fresh", label: "Fresh" }),
]);

export const isReopenChoice = isOneOf(
  REOPEN_DIALOGS_CHOICES.map(({ id }) => id),
);

// { [dialog name]: tab or page id }, for dialogs without a key of their own.
const TABS_KEY = "mirabelle.dialogs.tabs";
// { [dialog name]: search text }. Not in any saved setup.
const SEARCHES_KEY = "mirabelle.dialogs.searches";

const isTextMap = (value) =>
  Boolean(value) &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.values(value).every((entry) => typeof entry === "string");

/** True when dialogs should open where, and as, they were left. */
export function reopensAsLeft() {
  return (
    readSavedChoice(REOPEN_DIALOGS_KEY, "asLeft", isReopenChoice) === "asLeft"
  );
}

function readEntry(key, name) {
  return readSavedChoice(key, {}, isTextMap)[name];
}

function saveEntry(key, name, text) {
  saveChoice(key, { ...readSavedChoice(key, {}, isTextMap), [name]: text });
}

/** The search `name` opens with: the last one when reopening as left. */
export function openingSearch(name) {
  if (!reopensAsLeft()) return "";
  return readEntry(SEARCHES_KEY, name) ?? "";
}

export function noteSearch(name, text) {
  saveEntry(SEARCHES_KEY, name, text);
}

/** The tab `name` opens on: the last one when reopening as left. */
export function openingTab(name, fallback, isValid) {
  if (!reopensAsLeft()) return fallback;
  const tab = readEntry(TABS_KEY, name);
  return tab !== undefined && isValid(tab) ? tab : fallback;
}

/** useState for a dialog's tab, opening on the last one when reopening. */
export function useDialogTab(name, fallback, isValid) {
  const [tab, setTab] = useState(() => openingTab(name, fallback, isValid));
  const chooseTab = (next) => {
    setTab(next);
    saveEntry(TABS_KEY, name, next);
  };
  return [tab, chooseTab];
}

/** useState for a dialog's search, opening on the last one when reopening. */
export function useDialogSearch(name) {
  const [query, setQuery] = useState(() => openingSearch(name));
  const chooseQuery = (next) => {
    setQuery(next);
    noteSearch(name, next);
  };
  return [query, chooseQuery];
}

// { [dialog name]: { [tab, section or page]: top } }: how far down each part
// of its scrolling area was left. Not in any saved setup.
const SCROLLS_KEY = "mirabelle.dialogs.scrolls";
// Written this long after scrolling stops, not on every scroll event.
const SCROLL_SAVE_DELAY_MS = 200;

const isPlaceMap = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const isPartPlaces = (value) =>
  isPlaceMap(value) && Object.values(value).every(Number.isFinite);

function readPartPlaces(name) {
  const places = readSavedChoice(SCROLLS_KEY, {}, isPlaceMap)[name];
  // Places kept the older way, one { part, top } per dialog, are dropped.
  return isPartPlaces(places) ? places : {};
}

function savePartPlaces(name, places) {
  saveChoice(SCROLLS_KEY, {
    ...readSavedChoice(SCROLLS_KEY, {}, isPlaceMap),
    [name]: places,
  });
}

function saveScrollPlace(name, part, top) {
  savePartPlaces(name, { ...readPartPlaces(name), [part]: top });
}

/**
 * How far down `part` of dialog `name` starts. Switching tabs inside an open
 * dialog always goes back to where that tab was left. Opening the dialog does
 * so only with Reopen dialogs: As left; Fresh forgets every tab's place.
 */
function startingScroll(name, part, switching) {
  if (!switching && !reopensAsLeft()) {
    savePartPlaces(name, {});
    return 0;
  }
  return readPartPlaces(name)[part] ?? 0;
}

/**
 * Puts `element` back where `part` was left, then notes where it is scrolled
 * to. Returns what stops the noting, writing a place still waiting to be saved.
 */
function keepScrollPlace(element, name, part, switching, restoredRef) {
  const wanted = startingScroll(name, part, switching);
  let frame = 0;
  let timer = 0;
  let latest = wanted;
  const save = () => {
    timer = 0;
    saveScrollPlace(name, part, latest);
  };
  const onScroll = () => {
    latest = element.scrollTop;
    clearTimeout(timer);
    timer = setTimeout(save, SCROLL_SAVE_DELAY_MS);
  };
  // Only an opening counts: a tab switch is no search reopened as left.
  restoredRef.current = !switching && wanted > 0;
  // Set even to 0: tabs that share one scrolling area must not inherit it.
  element.scrollTop = wanted;
  if (wanted > 0) {
    // Again once drawn: a <dialog> has no size before showModal, and some
    // contents (a search's filtered panels) settle in their own effects.
    frame = requestAnimationFrame(() => {
      if (element.scrollTop < wanted) element.scrollTop = wanted;
    });
  }
  element.addEventListener("scroll", onScroll, { passive: true });
  return () => {
    cancelAnimationFrame(frame);
    element.removeEventListener("scroll", onScroll);
    if (timer) {
      clearTimeout(timer);
      save();
    }
  };
}

/**
 * Keeps how far down each tab of a dialog's scrolling area was left, so
 * switching tabs comes back to the same place. With Reopen dialogs: As left
 * the places also last until the dialog opens again; Fresh starts at the top.
 * Call it after useMovableDialog, so the dialog has its kept size before the
 * scroll is put back.
 *
 * @param {React.RefObject<HTMLElement>} scrollerRef the area that scrolls
 * @param {string | null} name one name per dialog; null keeps nothing (a
 *   copy laid into another dialog, which scrolls for it)
 * @param {string} part the tab, section or page shown; the area may be keyed
 *   by it (a new element per part) or stay the same element
 * @returns {React.RefObject<boolean>} true when the area was just scrolled
 *   back on opening; whoever scrolls it by themselves then reads and clears it
 */
export function useDialogScroll(scrollerRef, name, part) {
  const keptRef = useRef(null);
  const restoredRef = useRef(false);
  // After every render, as the area comes and goes with the dialog (some
  // stay mounted while closed) and with each tab.
  useLayoutEffect(() => {
    const element = name ? (scrollerRef.current ?? null) : null;
    const kept = keptRef.current;
    if (element === (kept?.element ?? null) && part === kept?.part) return;
    // Something was kept already, so the dialog is open: this is a tab switch.
    const switching = Boolean(kept && element);
    kept?.stop();
    keptRef.current = element && {
      element,
      part,
      stop: keepScrollPlace(element, name, part, switching, restoredRef),
    };
  });
  useLayoutEffect(
    () => () => {
      keptRef.current?.stop();
      keptRef.current = null;
    },
    [],
  );
  return restoredRef;
}

/**
 * Appearance > Click outside a dialog: whether a click on the page around a
 * dialog closes it. Read at the click, so a change counts at once.
 */
export const BACKDROP_CLICK_KEY = "mirabelle.dialogs.backdropClick";

export const BACKDROP_CLICK_CHOICES = Object.freeze([
  Object.freeze({ id: "closes", label: "Closes it" }),
  Object.freeze({ id: "nothing", label: "Does nothing" }),
]);

export const isBackdropClickChoice = isOneOf(
  BACKDROP_CLICK_CHOICES.map(({ id }) => id),
);

/** True when a click on a dialog's backdrop should close it (the default). */
export function backdropClickCloses() {
  return (
    readSavedChoice(BACKDROP_CLICK_KEY, "closes", isBackdropClickChoice) ===
    "closes"
  );
}

/**
 * The Aurora assistant's look, shared by the floating fruit and the Aurora
 * Studio, and the one look the curator bookmarked in the Studio.
 *
 * Kept for this browser in localStorage["mirabelle.assistant.aurora"] and
 * ["mirabelle.assistant.auroraSaved"] (both in Saved setups' settings). A
 * stored look is checked key by key when read (cleanLook), so a hand-edited
 * setup file can't break the fruit.
 */

import { useSyncExternalStore } from "react";

import {
  defaultChoice,
  forgetChoice,
  readSavedChoice,
  saveChoice,
} from "@/lib/savedChoice";

import {
  FIELDS,
  MIRABELLE_LOOK,
  PALETTES,
  cleanLook,
  isLookObject,
} from "./auroraLook";

export const AURORA_LOOK_KEY = "mirabelle.assistant.aurora";
export const AURORA_BOOKMARK_KEY = "mirabelle.assistant.auroraSaved";

const listeners = new Set();
let look = null;
let bookmark;

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Mirabelle's look for the fruit: the default setup's, else the curator's. */
export function defaultAuroraLook() {
  return cleanLook(
    defaultChoice(AURORA_LOOK_KEY, null, isLookObject),
    MIRABELLE_LOOK,
  );
}

export function getAuroraLook() {
  look ??= cleanLook(
    readSavedChoice(AURORA_LOOK_KEY, null, isLookObject),
    defaultAuroraLook(),
  );
  return look;
}

const sameValue = (a, b) =>
  Array.isArray(a) && Array.isArray(b) ? a.join() === b.join() : a === b;

/** Changes some of the look's keys; an unusable value keeps the old one. */
export function changeAuroraLook(change) {
  const current = getAuroraLook();
  const next = cleanLook({ ...current, ...change }, current);
  if (Object.keys(next).every((key) => sameValue(next[key], current[key])))
    return;
  look = next;
  saveChoice(AURORA_LOOK_KEY, look);
  emit();
}

/** Back to Mirabelle's look. */
export function resetAuroraLook() {
  look = defaultAuroraLook();
  forgetChoice(AURORA_LOOK_KEY);
  emit();
}

const randomBelow = (count) => Math.floor(Math.random() * count);

/**
 * A different field in a different colour set, with a few layers and sizes
 * picked at random, as the Studio's Shuffle does. Returns its name.
 */
export function shuffleAuroraLook() {
  const current = getAuroraLook();
  const mode =
    (current.mode + 1 + randomBelow(FIELDS.length - 1)) % FIELDS.length;
  const scheme =
    (current.scheme + 1 + randomBelow(PALETTES.length - 1)) % PALETTES.length;
  changeAuroraLook({
    mode,
    core: true,
    scheme,
    colors: PALETTES[scheme].colors,
    match: true,
    arcs: Boolean(randomBelow(2)),
    wings: !randomBelow(3),
    veil: Boolean(randomBelow(2)),
    size: 85 + 5 * randomBelow(7),
    gain: 85 + 5 * randomBelow(7),
    shell: true,
    sparks: true,
  });
  return `${FIELDS[mode]} · ${PALETTES[scheme].name}`;
}

// ————— The Studio's bookmark: one look and the view it was seen from —————

const isFiniteNumber = (value) => Number.isFinite(value);

function cleanBookmark(value) {
  if (!isLookObject(value) || !isLookObject(value.look)) return null;
  const view = isLookObject(value.view) ? value.view : {};
  return Object.freeze({
    look: cleanLook(value.look, defaultAuroraLook()),
    view: Object.freeze({
      pitch: isFiniteNumber(view.pitch) ? view.pitch : 0,
      yaw: isFiniteNumber(view.yaw) ? view.yaw : 0,
      zoom: isFiniteNumber(view.zoom) ? view.zoom : 1,
    }),
  });
}

export function getAuroraBookmark() {
  if (bookmark === undefined) {
    bookmark = cleanBookmark(
      readSavedChoice(AURORA_BOOKMARK_KEY, null, isLookObject),
    );
  }
  return bookmark;
}

/** Bookmarks the look as it is now, seen from `view` ({ pitch, yaw, zoom }). */
export function saveAuroraBookmark(view) {
  bookmark = cleanBookmark({ look: getAuroraLook(), view });
  saveChoice(AURORA_BOOKMARK_KEY, bookmark);
  emit();
}

export function useAuroraLook() {
  return useSyncExternalStore(subscribe, getAuroraLook);
}

export function useAuroraBookmark() {
  return useSyncExternalStore(subscribe, getAuroraBookmark);
}

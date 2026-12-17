/**
 * The reviews and exams this browser opened lately, newest first, for the
 * Explorer's and the home page's recent lists: images first, then VRs.
 *
 * Kept in localStorage so the list outlasts a reload. Each entry is a place
 * (explorerPlaces.js) and when it was opened: numbers from the address only,
 * never anything read from an exam. An exam seen inside a review also keeps
 * that review's number (`vr`), so it reopens there.
 */
import { useEffect, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";

import { describeError } from "@/lib/describeError";
import { placeKey, placeOfViewerPath } from "./explorerPlaces";

const STORAGE_KEY = "mirabelle.explorer.recent";
// Listed for each of images and reviews, so walking a long review doesn't push
// every review off the list.
const MAX_RECENT = 48;
// Remembered for each of them: the IEC Explorer's "Recently opened" order
// reaches back past the lists, through a long review.
const MAX_REMEMBERED = 1000;

let places = null; // read once, then kept in step with the storage
let recentPlaces = null; // the newest MAX_RECENT of each, as listed
const listeners = new Set();

function isPlace(entry) {
  return (
    entry &&
    typeof entry === "object" &&
    ["vr", "exam"].includes(entry.scope) &&
    ["dicom", "nifti"].includes(entry.format) &&
    typeof entry.workflow === "string" &&
    typeof entry.id === "string" &&
    (entry.vr === undefined || typeof entry.vr === "string")
  );
}

function readPlaces() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter(isPlace) : [];
  } catch (error) {
    console.warn(
      "[recentPlaces] couldn't read the list:",
      describeError(error),
    );
    return [];
  }
}

function writePlaces() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(places));
  } catch (error) {
    // Private mode or a full quota: the list just lasts this session.
    console.warn(
      "[recentPlaces] couldn't save the list:",
      describeError(error),
    );
  }
}

function rememberedPlaces() {
  if (!places) places = readPlaces();
  return places;
}

/** The places opened lately, newest first. The same array until it changes. */
export function getRecentPlaces() {
  recentPlaces ??= newestOfEach(rememberedPlaces(), MAX_RECENT);
  return recentPlaces;
}

/**
 * When each remembered exam of `format` was last opened in this browser.
 *
 * @param {"dicom" | "nifti"} format
 * @returns {Map<string, number>} exam id -> time in ms
 */
export function examOpenTimes(format) {
  return new Map(
    rememberedPlaces()
      .filter((place) => place.scope === "exam" && place.format === format)
      .map((place) => [place.id, place.at]),
  );
}

export function subscribeRecentPlaces(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The newest `count` images and the newest `count` reviews. */
function newestOfEach(list, count) {
  const kept = { vr: 0, exam: 0 };
  return list.filter((place) => {
    kept[place.scope] += 1;
    return kept[place.scope] <= count;
  });
}

function keepPlaces(next) {
  places = next;
  recentPlaces = null;
  writePlaces();
  listeners.forEach((listener) => listener());
}

/**
 * Put a place at the top of the list. A review or exam is listed once: the
 * workflow (and review) it was last opened in replaces the earlier one.
 *
 * @param {{ scope: string, format: string, workflow: string, id: string,
 *   vr?: string }} place `vr` is the review an exam was seen in
 */
export function recordRecentPlace({ scope, format, workflow, id, vr }) {
  const entry = { scope, format, workflow, id, at: Date.now() };
  if (scope === "exam" && vr) entry.vr = vr;
  const newest = rememberedPlaces().find((place) => place.scope === scope);
  const unchanged =
    newest &&
    placeKey(newest) === placeKey(entry) &&
    newest.workflow === workflow &&
    newest.vr === entry.vr;
  if (unchanged) return;
  const others = rememberedPlaces().filter(
    (place) => placeKey(place) !== placeKey(entry),
  );
  keepPlaces(newestOfEach([entry, ...others], MAX_REMEMBERED));
}

/**
 * A recent list as its two parts, each newest first: `images` (exams, on
 * their own or seen in a review) and `reviews` (VRs).
 *
 * @param {object[]} list places of this list
 * @returns {{ images: object[], reviews: object[] }}
 */
export function splitRecent(list) {
  return {
    images: list.filter((place) => place.scope === "exam"),
    reviews: list.filter((place) => place.scope === "vr"),
  };
}

/** Take one place off the list. */
export function forgetRecentPlace(place) {
  const kept = rememberedPlaces().filter(
    (other) => placeKey(other) !== placeKey(place),
  );
  if (kept.length === places.length) return;
  keepPlaces(kept);
}

/** The recent list, re-rendering as it changes. */
export function useRecentPlaces() {
  return useSyncExternalStore(
    subscribeRecentPlaces,
    getRecentPlaces,
    getRecentPlaces,
  );
}

/**
 * Records every review or exam the curator opens in a viewer, however they
 * got there (the Explorer, a link from Posda, the home page), and each exam
 * they look at inside a review as an image of its own. Mounted once, around
 * every page.
 */
export function useRecordVisitedPlaces() {
  const { pathname } = useLocation();
  useEffect(() => {
    const place = placeOfViewerPath(pathname);
    if (!place) return;
    recordRecentPlace(place);
    if (place.scope === "vr" && place.examId) {
      recordRecentPlace({
        ...place,
        scope: "exam",
        id: place.examId,
        vr: place.id,
      });
    }
  }, [pathname]);
}

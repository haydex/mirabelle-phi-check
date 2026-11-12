/**
 * The reviews and exams this browser opened lately, newest first, for the
 * Explorer's "Recent" list.
 *
 * Kept in localStorage so the list outlasts a reload. Each entry is a place
 * (explorerPlaces.js) and when it was opened: numbers from the address only,
 * never anything read from an exam.
 */
import { useEffect, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";

import { describeError } from "@/lib/describeError";
import { placeKey, placeOfViewerPath } from "./explorerPlaces";

const STORAGE_KEY = "mirabelle.explorer.recent";
const MAX_RECENT = 48;

let places = null; // read once, then kept in step with the storage
const listeners = new Set();

function isPlace(entry) {
  return (
    entry &&
    typeof entry === "object" &&
    ["vr", "exam"].includes(entry.scope) &&
    ["dicom", "nifti"].includes(entry.format) &&
    typeof entry.workflow === "string" &&
    typeof entry.id === "string"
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

/** The places opened lately, newest first. The same array until it changes. */
export function getRecentPlaces() {
  if (!places) places = readPlaces();
  return places;
}

export function subscribeRecentPlaces(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Put a place at the top of the list. A review or exam is listed once: the
 * workflow it was last opened in replaces the earlier one.
 *
 * @param {{ scope: string, format: string, workflow: string, id: string }} place
 */
export function recordRecentPlace({ scope, format, workflow, id }) {
  const entry = { scope, format, workflow, id, at: Date.now() };
  const [newest] = getRecentPlaces();
  const unchanged =
    newest &&
    placeKey(newest) === placeKey(entry) &&
    newest.workflow === workflow;
  if (unchanged) return;
  const others = getRecentPlaces().filter(
    (place) => placeKey(place) !== placeKey(entry),
  );
  places = [entry, ...others].slice(0, MAX_RECENT);
  writePlaces();
  listeners.forEach((listener) => listener());
}

/** Take one place off the list. */
export function forgetRecentPlace(place) {
  const kept = getRecentPlaces().filter(
    (other) => placeKey(other) !== placeKey(place),
  );
  if (kept.length === places.length) return;
  places = kept;
  writePlaces();
  listeners.forEach((listener) => listener());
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
 * got there (the Explorer, a link from Posda, the home page). Mounted once,
 * around every page.
 */
export function useRecordVisitedPlaces() {
  const { pathname } = useLocation();
  useEffect(() => {
    const place = placeOfViewerPath(pathname);
    if (place) recordRecentPlace(place);
  }, [pathname]);
}

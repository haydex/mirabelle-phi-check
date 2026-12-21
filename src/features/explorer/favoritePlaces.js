/**
 * The exams the curator starred, newest first, for the Favorites lists and
 * the stars on every exam's picture.
 *
 * Kept in localStorage, on its own key, so the list outlasts a reload and
 * never ends up in a setup file (lib/savedChoice). Each entry is an exam's
 * place (explorerPlaces.js) and when it was starred: numbers from the
 * address only, never anything read from an exam. One starred inside a review
 * also keeps that review's number (`vr`), so it reopens there.
 *
 * An exam is a favorite whatever the workflow: starred while masking, it is
 * starred in review too.
 */
import { useSyncExternalStore } from "react";

import { describeError } from "@/lib/describeError";
import { numberId, placeOfViewerPath, walkOfKind } from "./explorerPlaces";

const STORAGE_KEY = "mirabelle.explorer.favorites";
const NO_IDS = Object.freeze(new Set());

let places = null; // read once, then kept in step with the storage
let idsByFormat = null; // format -> Set of exam ids, made when asked for
const listeners = new Set();

function isFavorite(entry) {
  return (
    entry &&
    typeof entry === "object" &&
    entry.scope === "exam" &&
    ["dicom", "nifti"].includes(entry.format) &&
    typeof entry.workflow === "string" &&
    typeof entry.id === "string" &&
    (entry.vr === undefined || typeof entry.vr === "string")
  );
}

function readPlaces() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter(isFavorite) : [];
  } catch (error) {
    console.warn(
      "[favoritePlaces] couldn't read the list:",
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
      "[favoritePlaces] couldn't save the list:",
      describeError(error),
    );
  }
}

function announce() {
  idsByFormat = null;
  listeners.forEach((listener) => listener());
}

/** The starred exams, newest first. The same array until it changes. */
export function getFavoritePlaces() {
  if (!places) places = readPlaces();
  return places;
}

function favoriteIdsByFormat() {
  if (idsByFormat) return idsByFormat;
  idsByFormat = new Map();
  getFavoritePlaces().forEach(({ format, id }) => {
    if (!idsByFormat.has(format)) idsByFormat.set(format, new Set());
    idsByFormat.get(format).add(id);
  });
  return idsByFormat;
}

/** The starred exam ids of one format. The same Set until the list changes. */
export function getFavoriteIds(format) {
  return favoriteIdsByFormat().get(format) ?? NO_IDS;
}

export function isFavoriteExam(format, id) {
  return getFavoriteIds(format).has(String(id));
}

// Another tab starred or unstarred an exam: read the list again.
function onStorage(event) {
  if (event.key !== null && event.key !== STORAGE_KEY) return;
  places = null;
  announce();
}

function subscribe(listener) {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

/**
 * Star an exam, or take its star away.
 *
 * @param {{ format: string, workflow: string, id: string, vr?: string }} exam
 *   `vr` is the review it was starred in
 * @returns {boolean} whether it is a favorite now
 */
export function toggleFavoriteExam({ format, workflow, id, vr }) {
  const examId = String(id);
  const others = getFavoritePlaces().filter(
    (place) => place.format !== format || place.id !== examId,
  );
  const wasFavorite = others.length !== places.length;
  const entry = { scope: "exam", format, workflow, id: examId, at: Date.now() };
  if (vr) entry.vr = String(vr);
  places = wasFavorite ? others : [entry, ...others];
  writePlaces();
  announce();
  return !wasFavorite;
}

/** The starred exams, re-rendering as they change. */
export function useFavoritePlaces() {
  return useSyncExternalStore(subscribe, getFavoritePlaces, getFavoritePlaces);
}

/** One format's starred exam ids, re-rendering as they change. */
export function useFavoriteIds(format) {
  const get = () => getFavoriteIds(format);
  return useSyncExternalStore(subscribe, get, get);
}

/** Whether one exam is starred, re-rendering when that changes. */
export function useIsFavorite(format, id) {
  const get = () => isFavoriteExam(format, id);
  return useSyncExternalStore(subscribe, get, get);
}

/**
 * The review a page shows, by its address: a review's viewer page, or its
 * grid in the Explorer. Null on any other page.
 *
 * @param {string} pathname without the app's base ("/mira")
 * @returns {string | null}
 */
export function reviewOfPath(pathname) {
  const viewed = placeOfViewerPath(pathname);
  if (viewed) return viewed.scope === "vr" ? viewed.id : null;
  const [page, , review] = pathname.split("/").filter(Boolean);
  return page === "explore" ? numberId(review) : null;
}

/**
 * The exam open in a viewer, as the place a star keeps. Null on a page with
 * no exam on screen.
 *
 * @param {string} pathname without the app's base ("/mira")
 */
export function examOfViewerPath(pathname) {
  const viewed = placeOfViewerPath(pathname);
  if (!viewed?.examId) return null;
  const { format, workflow, examId } = viewed;
  const exam = { scope: "exam", format, workflow, id: examId };
  if (viewed.scope === "vr") exam.vr = viewed.id;
  return exam;
}

/**
 * One exam of a list of `kind` (lib/iecExplorerData), as the place a star
 * keeps. Null for a kind the Explorer doesn't walk.
 *
 * @param {string} kind
 * @param {string} id the exam
 * @param {string | null} [vr] the review the list is of
 */
export function examOfKind(kind, id, vr = null) {
  const walk = walkOfKind(kind);
  if (!walk) return null;
  const exam = { scope: "exam", ...walk, id: String(id) };
  if (vr) exam.vr = vr;
  return exam;
}

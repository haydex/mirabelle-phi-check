/**
 * Which of a volume exam's four viewports the curator keeps on, and how they
 * are arranged (paneArrangement.js). Each exam keeps its own. The last choice
 * is kept across a reload; what an exam not opened yet starts with is the
 * Settings default (features/settings), which is that last choice until the
 * curator picks one. No Cornerstone in here, because the option slice reads
 * the choice when the store is created.
 *
 * Kept in localStorage, which can be missing or blocked (private windows,
 * previews): the choice then lasts until the page is closed.
 */

import { DEFAULT_SETUP_VALUES } from "@/features/settings/defaultSetup";

import {
  arrangementFromPanes,
  panesIn,
  readableArrangement,
  sameArrangement,
  withPane,
  withoutPane,
} from "./paneArrangement";

// The panes kept on, as a list: what builds without arrangements read.
const STORAGE_KEY = "mirabelle.viewportPanes";
const ARRANGEMENT_KEY = "mirabelle.viewportArrangement";

export const PANE_3D = "coronal3d";

// `id` is the pane's viewportId in VolumeView.
export const VIEWPORT_PANES = Object.freeze([
  Object.freeze({ id: "axial2d", name: "Axial" }),
  Object.freeze({ id: "coronal2d", name: "Coronal" }),
  Object.freeze({ id: "sagittal2d", name: "Sagittal" }),
  Object.freeze({ id: PANE_3D, name: "3D" }),
]);

const ALL_PANE_IDS = Object.freeze(VIEWPORT_PANES.map(({ id }) => id));

// The order VolumeView lays its panes out in, so a layout's picture matches.
export const GRID_ORDER = Object.freeze([
  "axial2d",
  PANE_3D,
  "coronal2d",
  "sagittal2d",
]);

// Ready-made layouts in the title bar's menu. `icon` is a Material Symbol.
export const VIEWPORT_LAYOUTS = Object.freeze([
  Object.freeze({ id: "all", icon: "grid_view", panes: [...GRID_ORDER] }),
  Object.freeze({
    id: "2d",
    icon: "space_dashboard",
    panes: ["axial2d", "coronal2d", "sagittal2d"],
  }),
  Object.freeze({
    id: "axial3d",
    icon: "view_column_2",
    panes: ["axial2d", PANE_3D],
  }),
  Object.freeze({ id: "axial", icon: "crop_square", panes: ["axial2d"] }),
  Object.freeze({ id: "3d", icon: "view_in_ar", panes: [PANE_3D] }),
]);

/** The ready-made layout that shows exactly `shownPanes`, if there is one. */
export function layoutShowing(shownPanes) {
  return VIEWPORT_LAYOUTS.find(
    ({ panes }) =>
      panes.length === shownPanes.length &&
      panes.every((id) => shownPanes.includes(id)),
  );
}

/** @returns {string[]} the panes to show: at least one, all four by default */
export function readShownPanes() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    const shown = Array.isArray(saved)
      ? ALL_PANE_IDS.filter((id) => saved.includes(id))
      : [];
    return shown.length > 0 ? shown : [...ALL_PANE_IDS];
  } catch (error) {
    console.warn("[viewportPanes] couldn't read the viewport choice", error);
    return [...ALL_PANE_IDS];
  }
}

/** The arrangement `panes` get by themselves: the grid the layouts draw. */
export function automaticArrangement(panes) {
  return arrangementFromPanes(GRID_ORDER.filter((id) => panes.includes(id)));
}

/** Whether the curator has left an arrangement as its panes fall by themselves. */
export function isAutomatic(arrangement) {
  return sameArrangement(
    arrangement,
    automaticArrangement(panesIn(arrangement)),
  );
}

/** The ready-made layout arranged exactly like `arrangement`, if there is one. */
export function layoutArranged(arrangement) {
  return VIEWPORT_LAYOUTS.find(({ panes }) =>
    sameArrangement(arrangement, automaticArrangement(panes)),
  );
}

/**
 * `arrangement` with exactly `panes` on. One the curator never rearranged
 * stays automatic. In their own, the panes that stay keep their places and a
 * new one takes half of the largest (`aspect`: the viewer's width over its
 * height).
 */
export function arrangementShowing(arrangement, panes, aspect) {
  if (isAutomatic(arrangement)) return automaticArrangement(panes);
  const kept = panesIn(arrangement)
    .filter((id) => !panes.includes(id))
    .reduce((rest, id) => rest && withoutPane(rest, id), arrangement);
  if (!kept) return automaticArrangement(panes);
  const shown = panesIn(kept);
  return panes
    .filter((id) => !shown.includes(id))
    .reduce((grown, id) => withPane(grown, id, aspect), kept);
}

function readSavedArrangement() {
  try {
    return readableArrangement(
      JSON.parse(localStorage.getItem(ARRANGEMENT_KEY)),
      ALL_PANE_IDS,
    );
  } catch (error) {
    console.warn("[viewportPanes] couldn't read the arrangement", error);
    return null;
  }
}

/**
 * The default setup's arrangement (defaultSetup.json): its panes and their
 * sizes. Null when it has none, or none this build can lay out.
 */
export function defaultSetupArrangement() {
  try {
    return readableArrangement(
      JSON.parse(DEFAULT_SETUP_VALUES[ARRANGEMENT_KEY] ?? "null"),
      ALL_PANE_IDS,
    );
  } catch (error) {
    console.warn(
      "[viewportPanes] couldn't read the default setup's arrangement",
      error,
    );
    return null;
  }
}

/** The arrangement last used: all four panes in a grid by default. */
export function readArrangement() {
  const panes = readShownPanes();
  const saved = readSavedArrangement();
  // A build without arrangements may have changed the panes since.
  return saved && sameLayout(panesIn(saved), panes)
    ? saved
    : automaticArrangement(panes);
}

// For this exam, and as the arrangement exams not opened yet start with.
export function saveArrangement(arrangement) {
  rememberExamLayout(arrangement);
  try {
    localStorage.setItem(ARRANGEMENT_KEY, JSON.stringify(arrangement));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(panesIn(arrangement)));
  } catch (error) {
    console.warn("[viewportPanes] couldn't save the arrangement", error);
  }
}

// Each exam keeps the arrangement it was last shown with, for the life of the
// tab. Keys are exam ids from the URL (an IEC or a NIfTI file), never patient
// data.
const examLayouts = new Map();
let currentExam = null;

/** The exam a volume viewer is open on, as a key, or null if it has none. */
export function examKeyFrom({ iec, file }) {
  if (iec && iec !== "*") return `iec:${iec}`;
  if (file && file !== "*") return `file:${file}`;
  return null;
}

/**
 * A volume viewer opening on `examKey`. Returns the arrangement that exam was
 * left with, or on a first visit `firstLayout()`: the one it starts with.
 */
export function openExamLayout(examKey, firstLayout) {
  currentExam = examKey;
  if (!examKey) return null;
  const remembered = examLayouts.get(examKey);
  if (remembered) return remembered;
  const first = firstLayout();
  examLayouts.set(examKey, first);
  return first;
}

/** The viewer on `examKey` closing. */
export function closeExamLayout(examKey) {
  if (currentExam === examKey) currentExam = null;
}

/** The exam the viewer is open on, for what the panes remember per exam. */
export function currentExamKey() {
  return currentExam;
}

function rememberExamLayout(arrangement) {
  if (currentExam) examLayouts.set(currentExam, arrangement);
}

/** Whether two choices show the same panes, in any order. */
export function sameLayout(a, b) {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** The panes `shownPanes` leaves out, as CSS reads them from the viewer. */
export function hiddenPaneIds(shownPanes) {
  return ALL_PANE_IDS.filter((id) => !shownPanes.includes(id));
}

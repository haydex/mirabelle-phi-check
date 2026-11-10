/**
 * Which of a volume exam's four viewports the curator keeps on. It decides what
 * every exam opens with, so it's kept across a reload. No Cornerstone in here,
 * because the option slice reads the choice when the store is created.
 *
 * Kept in localStorage, which can be missing or blocked (private windows,
 * previews): the choice then lasts until the page is closed.
 */

const STORAGE_KEY = "mirabelle.viewportPanes";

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

export function saveShownPanes(panes) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(panes));
  } catch (error) {
    console.warn("[viewportPanes] couldn't save the viewport choice", error);
  }
}

/** The panes `shownPanes` leaves out, as CSS reads them from the viewer. */
export function hiddenPaneIds(shownPanes) {
  return ALL_PANE_IDS.filter((id) => !shownPanes.includes(id));
}

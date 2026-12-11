/**
 * Where each side panel sits: its column, its place in that column, its
 * height, and how wide the two columns are. Curators arrange it by dragging
 * (components/PanelDock). One layout serves every review page, and each page
 * shows the panels it has in this order and skips the rest.
 *
 * Kept in localStorage, which can be missing or blocked (private windows,
 * previews): the layout then lasts until the page is closed.
 */

import { DEFAULT_SETUP_VALUES } from "@/features/settings/defaultSetup";

const STORAGE_KEY = "mirabelle.panelLayout";

export const SIDES = Object.freeze(["left", "right"]);

/**
 * Every movable panel by id, with the name its grip reads out. The IEC
 * Explorer is not one: it sits in the Navigation card (components/RouteLayout).
 */
export const PANEL_TITLES = Object.freeze({
  navigation: "Navigation",
  tools: "Tools",
  masks: "Masks",
  phi: "PHI Check",
  seg: "Segments",
  details: "Details",
  info: "Mirabelle Info",
});

/** The icon in each panel's title. Its button on a rail shows the same one. */
export const PANEL_ICONS = Object.freeze({
  navigation: "folder_open",
  tools: "tune",
  // The Multi mode's own icon (MaskModeSwitch): the panel is its boxes.
  masks: "library_add",
  phi: "shield",
  seg: "segment",
  details: "info",
  // Not "info", which Details has: the two sit side by side on a rail. A
  // flat sheet of checked rows, for a card that lists the app's facts.
  info: "fact_check",
});

/**
 * Mirabelle's own columns: where the panels sit when the default setup has no
 * layout, and where a panel new to a saved layout goes. Narrow screens always
 * use them, because their two drawers are named Tools and Details.
 */
export const DEFAULT_COLUMNS = Object.freeze({
  left: Object.freeze(["navigation", "tools"]),
  right: Object.freeze(["phi", "masks", "seg", "details", "info"]),
});

/**
 * Panels that share out their column's spare height. The others take the
 * height their content needs (see PanelDock.css). Navigation shares it only
 * while the explorer in it is open.
 */
export const FILL_PANELS = new Set(["navigation", "tools", "details"]);

/** How wide a column can be dragged, in px at the default interface size. */
export const COLUMN_WIDTH_LIMITS = Object.freeze({ min: 200, max: 520 });

const BUILT_IN_LAYOUT = Object.freeze({
  columns: DEFAULT_COLUMNS,
  // A panel's height once a curator has dragged it, in px at the time. Each
  // sized panel grows in proportion to it, so a column keeps the proportions
  // the curator chose at any window height.
  heights: Object.freeze({}),
  widths: Object.freeze({}),
});

/**
 * The layout until a curator changes it, and what "Reset panel layout" goes
 * back to: the default setup's (defaultSetup.json), with its sizes.
 */
const DEFAULT_LAYOUT = Object.freeze(defaultSetupLayout() ?? BUILT_IN_LAYOUT);

const listeners = new Set();
let layout = readLayout();

export function getPanelLayout() {
  return layout;
}

export function subscribePanelLayout(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isDefaultPanelLayout(current) {
  return (
    SIDES.every(
      (side) =>
        current.columns[side].join() === DEFAULT_LAYOUT.columns[side].join(),
    ) &&
    sameSizes(current.heights, DEFAULT_LAYOUT.heights) &&
    sameSizes(current.widths, DEFAULT_LAYOUT.widths)
  );
}

function sameSizes(sizes, others) {
  const ids = Object.keys(sizes);
  return (
    ids.length === Object.keys(others).length &&
    ids.every((id) => sizes[id] === others[id])
  );
}

/** Writes the layout to this browser. A drag calls it once, on release. */
export function savePanelLayout() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch (error) {
    console.warn("[panelLayout] Could not save the panel layout:", error);
  }
}

/**
 * Puts a panel in a column, in front of `beforeId`, or last when that is
 * null. A panel that changes column loses its height, because heights are
 * proportions among the panels of one column.
 */
export function movePanel(id, side, beforeId) {
  const from = SIDES.find((s) => layout.columns[s].includes(id));
  const columns = {
    left: layout.columns.left.filter((other) => other !== id),
    right: layout.columns.right.filter((other) => other !== id),
  };
  const index = beforeId === null ? -1 : columns[side].indexOf(beforeId);
  columns[side].splice(index === -1 ? columns[side].length : index, 0, id);
  const heights = { ...layout.heights };
  if (from !== side) delete heights[id];
  setLayout({ ...layout, columns, heights });
  savePanelLayout();
}

/** Sets some panels' heights. The drag that sets them saves on release. */
export function setPanelHeights(heights) {
  setLayout({ ...layout, heights: { ...layout.heights, ...heights } });
}

/** Gives every panel in a column its own height back. */
export function resetColumnHeights(side) {
  const heights = { ...layout.heights };
  layout.columns[side].forEach((id) => delete heights[id]);
  setLayout({ ...layout, heights });
  savePanelLayout();
}

/** Sets a column's width, in px at the default interface size. */
export function setColumnWidth(side, width) {
  setLayout({
    ...layout,
    widths: { ...layout.widths, [side]: clampWidth(width) },
  });
}

export function resetColumnWidth(side) {
  const widths = { ...layout.widths };
  delete widths[side];
  setLayout({ ...layout, widths });
  savePanelLayout();
}

export function resetPanelLayout() {
  setLayout(DEFAULT_LAYOUT);
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.warn("[panelLayout] Could not clear the saved layout:", error);
  }
}

/**
 * What each panel in a column grows by. A filling panel with no height of
 * its own (new to the column, or to the page) takes the average of the
 * others', for a fair share beside panels a curator has sized.
 */
export function columnHeights(ids, heights) {
  const sized = ids.filter((id) => heights[id]).map((id) => heights[id]);
  const average =
    sized.length > 0
      ? sized.reduce((sum, height) => sum + height, 0) / sized.length
      : null;
  const heightOf = (id) =>
    heights[id] ??
    (average !== null && FILL_PANELS.has(id) ? Math.round(average) : null);
  return Object.fromEntries(ids.map((id) => [id, heightOf(id)]));
}

function setLayout(next) {
  layout = next;
  listeners.forEach((listener) => listener());
}

function clampWidth(width) {
  const { min, max } = COLUMN_WIDTH_LIMITS;
  return Math.round(Math.min(max, Math.max(min, width)));
}

function readLayout() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch (error) {
    console.warn("[panelLayout] Ignoring the saved panel layout:", error);
  }
  return saved && typeof saved === "object"
    ? normalizeLayout(saved)
    : DEFAULT_LAYOUT;
}

/** The default setup's layout (defaultSetup.json), or null when it has none. */
function defaultSetupLayout() {
  try {
    const saved = JSON.parse(DEFAULT_SETUP_VALUES[STORAGE_KEY] ?? "null");
    return saved && typeof saved === "object" ? normalizeLayout(saved) : null;
  } catch (error) {
    console.warn(
      "[panelLayout] Ignoring the default setup's panel layout:",
      error,
    );
    return null;
  }
}

/**
 * Where a panel new to a saved layout goes in its column: before the first of
 * the panels that follow it by default, or last when none of them is there.
 */
function newPanelSpot(column, followers) {
  const index = column.findIndex((id) => followers.includes(id));
  return index === -1 ? column.length : index;
}

/**
 * Keeps what a saved layout says about panels that still exist, and puts a
 * panel it doesn't mention (one added since) in its default column, at its
 * default place among the panels already there.
 */
function normalizeLayout(saved) {
  const placed = new Set();
  const columns = { left: [], right: [] };
  for (const side of SIDES) {
    const ids = Array.isArray(saved.columns?.[side]) ? saved.columns[side] : [];
    for (const id of ids) {
      if (Object.hasOwn(PANEL_TITLES, id) && !placed.has(id)) {
        columns[side].push(id);
        placed.add(id);
      }
    }
  }
  for (const side of SIDES) {
    for (const [index, id] of DEFAULT_COLUMNS[side].entries()) {
      if (placed.has(id)) continue;
      const followers = DEFAULT_COLUMNS[side].slice(index + 1);
      columns[side].splice(newPanelSpot(columns[side], followers), 0, id);
    }
  }
  const widths = positiveNumbers(saved.widths, SIDES);
  for (const side of Object.keys(widths)) {
    widths[side] = clampWidth(widths[side]);
  }
  return {
    columns,
    heights: positiveNumbers(
      withExplorerInNavigation(saved.heights),
      Object.keys(PANEL_TITLES),
    ),
    widths,
  };
}

/**
 * A layout saved while the explorer was a panel of its own: the Navigation
 * card holds it now, so the card gets the two heights together.
 */
function withExplorerInNavigation(heights) {
  const { explorer, navigation } = positiveNumbers(heights, [
    "explorer",
    "navigation",
  ]);
  if (!explorer) return heights;
  return { ...heights, navigation: (navigation ?? 0) + explorer };
}

function positiveNumbers(values, keys) {
  return Object.fromEntries(
    keys
      .filter((key) => Number.isFinite(values?.[key]) && values[key] > 0)
      .map((key) => [key, values[key]]),
  );
}

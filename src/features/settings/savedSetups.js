/**
 * Saved setups: a curator's theme, screen layout and settings, kept by name in
 * this browser and carried to another computer as a .json file.
 *
 * A setup is a copy of the browser-storage keys behind each part (SETUP_PARTS)
 * and nothing else. Only those keys are ever read, written or exported. None
 * of them holds an exam or review id, a PHI Check decision or any text read
 * from an image, so a setup file carries no patient data. Each store checks
 * its own value again when it reads it (appearance, panelLayout,
 * settingsStore, ...), so a hand-edited file can't break the app.
 *
 * Applying a setup that holds a layout or settings writes the keys and reloads
 * the page: several stores read their key once, at start. A theme on its own
 * applies at once, through the Appearance store.
 *
 * The setups themselves are kept in localStorage["mirabelle.savedSetups"].
 */

import { useSyncExternalStore } from "react";

import { hasUnsavedMaskWork } from "@/features/mask/unsavedMaskWork";
import {
  APPEARANCE_STORAGE_KEY,
  getAppearance,
  resetAppearance,
  setAppearance,
} from "@/lib/appearance";
import { describeError } from "@/lib/describeError";

import {
  DEFAULT_SETUP_ID,
  DEFAULT_SETUP_NAME,
  DEFAULT_SETUP_PARTS,
  DEFAULT_SETUP_VALUES,
} from "./defaultSetup";

const STORAGE_KEY = "mirabelle.savedSetups";
const FILE_KIND = "mirabelle-setup";
const FILE_VERSION = 1;
// A setup file is a few kB. Anything much larger is not one.
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_VALUE_CHARS = 64 * 1024;
export const MAX_NAME_LENGTH = 60;

/**
 * The three parts a setup can hold, and the storage keys behind each. The
 * keys are each store's own: keep them in step when a store's key changes or
 * a new preference is added.
 */
export const SETUP_PARTS = Object.freeze([
  Object.freeze({
    id: "theme",
    label: "Theme",
    icon: "palette",
    hint: "Everything in Appearance: colors, light or dark, text size, viewport colors and outlines.",
    keys: Object.freeze([APPEARANCE_STORAGE_KEY]),
  }),
  Object.freeze({
    id: "layout",
    label: "Screen layout",
    icon: "dashboard",
    hint: "Where the side panels sit, their sizes and whether they are open, the viewports shown and how they are arranged, the slice planes in 3D, the slice column's width, where dialogs and the assistant were left and their sizes, folded sections and cards, the tabs last open, the Full screen style and tile sizes.",
    keys: Object.freeze([
      "mirabelle.panelLayout",
      "mirabelle.viewportPanes",
      "mirabelle.viewportArrangement",
      "mirabelle.slicePlanes3d",
      "mirabelle.toolsFolded",
      "mirabelle.appInfo.folded",
      "mirabelle.focusControls",
      "mirabelle.sliceStripWidth",
      "mirabelle.iecExplorer.folded",
      "mirabelle.iecExplorer.tileSize",
      "mirabelle.explorerPage.tileSize",
      "mirabelle.explorerCardSize",
      "mirabelle.explorerPreviewWide",
      "mirabelle.explorerKeysHidden",
      "mirabelle.assistantHidden",
      "mirabelle.sidePanelsOpen",
      "mirabelle.sliceBrowserWidth",
      "mirabelle.dialogs",
      "mirabelle.dialogs.reopen",
      "mirabelle.dialogs.backdropClick",
      "mirabelle.dialogs.tabs",
      "mirabelle.assistant.position",
      "mirabelle.assistant.size",
      "mirabelle.assistant.window",
      "mirabelle.explorerLibrary",
      "mirabelle.homeExplorer.listOrder",
      "mirabelle.moreTools",
      "mirabelle.memoryPanel.tab",
      "mirabelle.networkChart",
      "mirabelle.settingsSection",
      "mirabelle.appearanceMenu.tab",
      "mirabelle.appearanceMenu.panel",
      "mirabelle.safeScreenshot.barOffset",
      "mirabelle.safeScreenshot.hintsOpen",
    ]),
  }),
  Object.freeze({
    id: "settings",
    label: "Settings",
    icon: "tune",
    hint: "Every default in this dialog, the Memory menu, the Mask page's mode and Auto PHI masks, the PHI Check switches, the explorer preview's choices and its cards that turn in 3D, the IEC Explorer filters, slice playback speed and PHI filter, tomosynthesis and decimation options, the Segments look, Safe Screenshot's mode and box color, the home page's 3D figure, and the assistant's look, buttons and closing, with its Aurora studio look, and the graphics quality.",
    keys: Object.freeze([
      "mirabelle.settings",
      "mirabelle.cacheGB",
      "mirabelle.savingOptions",
      "mirabelle.mask.mode",
      "mirabelle.mask.autoMask",
      "mirabelle.mask.autoMaskWaitsForMulti",
      "mirabelle.phi.marksVisible",
      "mirabelle.phi.everydayTextLabeled",
      "mirabelle.explorerPreview",
      "mirabelle.explorerCards3d",
      "mirabelle.iecExplorer.filters",
      "mirabelle.sliceBrowser.cineSpeed",
      "mirabelle.sliceBrowser.phiOnly",
      "mirabelle.tomo",
      "mirabelle.decimation",
      "mirabelle.seg.look",
      "mirabelle.seg.body",
      "mirabelle.safeScreenshot.mode",
      "mirabelle.safeScreenshot.boxColor",
      "mirabelle.homeCharacter.rotate",
      "mirabelle.homeCharacter.mask",
      "mirabelle.homeCharacter.zoom",
      "mirabelle.assistant.look",
      "mirabelle.assistant.aurora",
      "mirabelle.assistant.auroraSaved",
      "mirabelle.assistant.auroraLooks",
      "mirabelle.assistant.options",
      "mirabelle.graphicsQuality",
    ]),
  }),
]);

export const ALL_PART_IDS = Object.freeze(SETUP_PARTS.map(({ id }) => id));

const PART_OF_KEY = new Map(
  SETUP_PARTS.flatMap(({ id, keys }) => keys.map((key) => [key, id])),
);

/**
 * "Mirabelle default" (defaultSetup.json): always last in the list, never
 * stored with the curator's setups, so it can't be deleted or replaced.
 */
const BUILT_IN_SETUP = Object.freeze({
  id: DEFAULT_SETUP_ID,
  name: DEFAULT_SETUP_NAME,
  savedAt: null,
  builtIn: true,
  parts: ALL_PART_IDS.filter((id) => DEFAULT_SETUP_PARTS.includes(id)),
  values: Object.freeze(
    Object.fromEntries(
      SETUP_PARTS.filter(({ id }) => DEFAULT_SETUP_PARTS.includes(id))
        .flatMap(({ keys }) => keys)
        .map((key) => [key, DEFAULT_SETUP_VALUES[key] ?? null]),
    ),
  ),
});

/** Something a curator can fix: the message is shown to them as it is. */
export class SetupError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "SetupError";
  }
}

// ————— The list of saved setups —————

const listeners = new Set();
let setups = null;
let watchingOtherTabs = false;

function tellListeners() {
  listeners.forEach((listener) => listener());
}

function readSetups() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    const list = Array.isArray(stored) ? stored : [];
    return Object.freeze(list.map(cleanSavedSetup).filter(Boolean));
  } catch (error) {
    console.warn(
      "[savedSetups] couldn't read the saved setups:",
      describeError(error),
    );
    return Object.freeze([]);
  }
}

function getSetups() {
  setups ??= Object.freeze([...readSetups(), BUILT_IN_SETUP]);
  return setups;
}

function writeSetups(next) {
  const stored = next.filter((setup) => !setup.builtIn);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch (error) {
    console.warn(
      "[savedSetups] couldn't save the setups:",
      describeError(error),
    );
    throw new SetupError(
      "This browser wouldn't store it (its storage is full or blocked).",
      { cause: error },
    );
  }
  setups = Object.freeze([...stored, BUILT_IN_SETUP]);
  tellListeners();
}

// A setup saved or deleted in another tab shows here too.
function onStorage(event) {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  setups = null;
  tellListeners();
}

function subscribe(listener) {
  if (!watchingOtherTabs) {
    watchingOtherTabs = true;
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The saved setups, newest first. */
export function useSavedSetups() {
  return useSyncExternalStore(subscribe, getSetups);
}

function cleanSavedSetup(stored) {
  if (!stored || typeof stored !== "object") return null;
  const name = cleanName(stored.name);
  const parts = knownParts(stored.parts);
  if (
    typeof stored.id !== "string" ||
    stored.id === DEFAULT_SETUP_ID ||
    !name ||
    parts.length === 0
  ) {
    return null;
  }
  const values = {};
  for (const key of keysOf(parts)) {
    const raw = stored.values?.[key];
    values[key] = typeof raw === "string" ? raw : null;
  }
  return Object.freeze({
    id: stored.id,
    name,
    savedAt: validDate(stored.savedAt),
    parts,
    values: Object.freeze(values),
  });
}

// ————— Helpers —————

function cleanName(name) {
  return typeof name === "string"
    ? name.trim().replace(/\s+/g, " ").slice(0, MAX_NAME_LENGTH)
    : "";
}

function knownParts(parts) {
  return Array.isArray(parts)
    ? ALL_PART_IDS.filter((id) => parts.includes(id))
    : [];
}

function keysOf(partIds) {
  return SETUP_PARTS.filter(({ id }) => partIds.includes(id)).flatMap(
    ({ keys }) => keys,
  );
}

function validDate(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value))
    ? value
    : new Date().toISOString();
}

function newId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  );
}

/** "Theme · Screen layout", for a setup's parts. */
export function partsLabel(partIds) {
  return SETUP_PARTS.filter(({ id }) => partIds.includes(id))
    .map(({ label }) => label)
    .join(" · ");
}

/** The saved setup called `name`, ignoring case, if there is one. */
export function findSetupByName(name) {
  const wanted = cleanName(name).toLowerCase();
  return getSetups().find((setup) => setup.name.toLowerCase() === wanted);
}

/** `name`, or "name (2)", "name (3)", ... if a setup is called that already. */
function unusedName(name) {
  if (!findSetupByName(name)) return name;
  for (let n = 2; ; n += 1) {
    const suffix = ` (${n})`;
    const candidate = name.slice(0, MAX_NAME_LENGTH - suffix.length) + suffix;
    if (!findSetupByName(candidate)) return candidate;
  }
}

/**
 * Every Appearance choice in use now, as stored text. Not just what this
 * browser stored: choices added to Appearance since it last saved are there
 * too, so a setup holds the whole theme.
 */
function currentTheme() {
  const preferences = { ...getAppearance() };
  // Worked out from `mode` and the system's light or dark, not a choice.
  delete preferences.resolvedTheme;
  return JSON.stringify(preferences);
}

/** What this browser holds now for `partIds`: null where nothing is saved. */
function currentValues(partIds) {
  try {
    return Object.fromEntries(
      keysOf(partIds).map((key) => [
        key,
        key === APPEARANCE_STORAGE_KEY
          ? currentTheme()
          : localStorage.getItem(key),
      ]),
    );
  } catch (error) {
    console.warn(
      "[savedSetups] couldn't read this browser's choices:",
      describeError(error),
    );
    throw new SetupError("This browser's storage can't be read here.", {
      cause: error,
    });
  }
}

function currentSetup(name, partIds) {
  const parts = knownParts(partIds);
  if (parts.length === 0) {
    throw new SetupError("Tick at least one part to include.");
  }
  return {
    name: cleanName(name) || "My setup",
    savedAt: new Date().toISOString(),
    parts,
    values: currentValues(parts),
  };
}

// ————— Save, delete, apply —————

/**
 * Saves what this browser holds now for `partIds` as `name`. A setup already
 * called that is replaced (it keeps its place in the list).
 */
export function saveSetup(name, partIds) {
  if (!cleanName(name)) throw new SetupError("Give the setup a name.");
  const existing = findSetupByName(name);
  if (existing?.builtIn) {
    throw new SetupError(
      `“${existing.name}” is built in and can't be replaced. Pick another name.`,
    );
  }
  const setup = Object.freeze({
    ...currentSetup(name, partIds),
    id: existing?.id ?? newId(),
  });
  writeSetups(
    existing
      ? getSetups().map((other) => (other.id === existing.id ? setup : other))
      : [setup, ...getSetups()],
  );
  return setup;
}

export function deleteSetup(id) {
  writeSetups(getSetups().filter((setup) => setup.id !== id));
}

/** Whether applying `setup` reloads the page (anything beyond a theme). */
export function applyReloads(setup) {
  return setup.parts.some((id) => id !== "theme");
}

function applyTheme(raw) {
  let preferences;
  try {
    preferences = raw === null ? null : JSON.parse(raw);
  } catch (error) {
    console.warn(
      "[savedSetups] the theme in this setup can't be read:",
      describeError(error),
    );
    throw new SetupError("The theme in this setup can't be read.", {
      cause: error,
    });
  }
  // From the built-in theme, so a choice the setup doesn't mention (one added
  // to Appearance since it was saved) starts at its default.
  resetAppearance();
  if (preferences && typeof preferences === "object") {
    setAppearance(preferences);
  }
}

function writeValues(values) {
  try {
    for (const [key, raw] of Object.entries(values)) {
      if (raw === null) localStorage.removeItem(key);
      else localStorage.setItem(key, raw);
    }
  } catch (error) {
    console.warn(
      "[savedSetups] couldn't write the setup:",
      describeError(error),
    );
    throw new SetupError(
      "This browser wouldn't store the setup (its storage is full or blocked).",
      { cause: error },
    );
  }
}

/**
 * Makes `setup` this browser's theme, layout and settings, for the parts it
 * holds. A part's choice the setup has no value for goes back to its default.
 * Anything beyond a theme reloads the page, so it is refused while mask work
 * is unsaved: the reload would throw it away.
 */
export function applySetup(setup) {
  if (!applyReloads(setup)) {
    applyTheme(setup.values[APPEARANCE_STORAGE_KEY] ?? null);
    return;
  }
  if (hasUnsavedMaskWork()) {
    throw new SetupError(
      "Accept or skip your mask boxes first. Applying reloads the page, which would throw them away.",
    );
  }
  writeValues(setup.values);
  window.location.reload();
}

// ————— Files —————

// In the file, values are written as JSON so it can be read; text that isn't
// JSON (a "dock" or "auto") stays text. A string in the file is always the
// stored text itself, so the round trip gives back exactly what was stored.
function decodeValue(raw) {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw);
    return typeof value === "string" ? raw : value;
  } catch {
    // Not JSON: plain text, such as a style name. Kept as it is.
    return raw;
  }
}

function encodeValue(value) {
  if (value === null) return null;
  if (!["string", "number", "boolean", "object"].includes(typeof value)) {
    return undefined;
  }
  const raw = typeof value === "string" ? value : JSON.stringify(value);
  return raw.length <= MAX_VALUE_CHARS ? raw : undefined;
}

function fileNameFor(setup) {
  const slug =
    setup.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "setup";
  // The curator's own calendar day ("en-CA" writes it as YYYY-MM-DD), not
  // the UTC one savedAt holds.
  const day = new Date(setup.savedAt).toLocaleDateString("en-CA");
  return `mirabelle-setup-${slug}-${day}.json`;
}

function download(fileName, text) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // The download has its own copy once it starts.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Downloads `setup` as a .json file another Mirabelle can import. Returns the
 * file's name.
 */
export function exportSetup(setup) {
  // The built-in setup has no save date: its file is dated today.
  const savedAt = setup.savedAt ?? new Date().toISOString();
  const file = {
    kind: FILE_KIND,
    version: FILE_VERSION,
    name: setup.name,
    savedAt,
    parts: setup.parts,
    values: Object.fromEntries(
      Object.entries(setup.values).map(([key, raw]) => [key, decodeValue(raw)]),
    ),
  };
  const fileName = fileNameFor({ ...setup, savedAt });
  download(fileName, `${JSON.stringify(file, null, 2)}\n`);
  return fileName;
}

/** Downloads what this browser holds now for `partIds`, without saving it. */
export function exportCurrent(name, partIds) {
  return exportSetup(currentSetup(name, partIds));
}

function nameFromFile(fileName) {
  return cleanName(
    fileName
      .replace(/\.json$/i, "")
      .replace(/^mirabelle-setup-/, "")
      .replace(/-\d{4}-\d{2}-\d{2}$/, "")
      .replace(/[-_]+/g, " "),
  );
}

function setupFromFile(data, fileName) {
  if (!data || typeof data !== "object" || data.kind !== FILE_KIND) {
    throw new SetupError("This file isn't a Mirabelle setup.");
  }
  if (!Number.isInteger(data.version) || data.version > FILE_VERSION) {
    throw new SetupError(
      "This setup comes from a newer Mirabelle. Update this one, then import it again.",
    );
  }
  const found = {};
  for (const [key, value] of Object.entries(data.values ?? {})) {
    const raw = PART_OF_KEY.has(key) ? encodeValue(value) : undefined;
    if (raw !== undefined) found[key] = raw;
  }
  const parts = Array.isArray(data.parts)
    ? knownParts(data.parts)
    : ALL_PART_IDS.filter((id) =>
        Object.keys(found).some((key) => PART_OF_KEY.get(key) === id),
      );
  if (parts.length === 0) {
    throw new SetupError("This file holds no theme, layout or settings.");
  }
  // A key the file leaves out goes back to its default when applied.
  const values = Object.fromEntries(
    keysOf(parts).map((key) => [key, found[key] ?? null]),
  );
  return {
    name: cleanName(data.name) || nameFromFile(fileName) || "Imported setup",
    savedAt: validDate(data.savedAt),
    parts,
    values,
  };
}

/**
 * Adds the setup in `file` (a File from a file picker) to the saved setups,
 * under a name no other setup has. It is not applied.
 */
export async function importSetupFile(file) {
  if (file.size > MAX_FILE_BYTES) {
    throw new SetupError("This file is too large to be a Mirabelle setup.");
  }
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (error) {
    throw new SetupError("This file isn't a Mirabelle setup.", {
      cause: error,
    });
  }
  const fromFile = setupFromFile(data, file.name);
  const setup = Object.freeze({
    ...fromFile,
    id: newId(),
    name: unusedName(fromFile.name),
  });
  writeSetups([setup, ...getSetups()]);
  return setup;
}

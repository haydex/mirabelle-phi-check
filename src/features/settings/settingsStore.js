/**
 * The curator's defaults from the Settings dialog, and how each exam starts
 * from them.
 *
 * Saved for this browser in localStorage["mirabelle.settings"], holding only
 * what the curator changed. Everything else is at its default: the default
 * setup's value (defaultSetup.json), or where it names none the catalog's
 * built-in value (settingsCatalog), which is how the app behaved before there
 * were settings.
 *
 * A changed default never touches the exam on screen. It's applied by the
 * next exam that opens, even for a setting whose changes carry across the
 * review ("pending" below); from then on its scope decides.
 */

import { useSyncExternalStore } from "react";

import {
  GRID_ORDER,
  automaticArrangement,
  defaultSetupArrangement,
  readArrangement,
} from "@/features/volume-view/viewportPanes";
import { describeError } from "@/lib/describeError";
import { readTabMemory, saveTabMemory } from "@/lib/tabMemory";

import { DEFAULT_SETUP_VALUES } from "./defaultSetup";
import {
  ENGINES,
  LAST_USED,
  SCOPES,
  SETTINGS_BY_ID,
  SETTINGS_BY_OPTION,
  layoutPanes,
} from "./settingsCatalog";

const STORAGE_KEY = "mirabelle.settings";

const EMPTY = Object.freeze({ values: {}, scopes: {} });

const listeners = new Set();
let saved = null;
// The default setup's values and scopes, read on first use.
let setupDefaults = null;

// Defaults changed in this tab that no exam has opened with yet.
const pending = new Set();
// The last value picked on the page, per setting, for "Whole review". Kept
// in this tab through a reload; no setup file carries it.
const LAST_CHOICES_KEY = "mirabelle.review.lastChoices";
const lastChoices = new Map(
  Object.entries(knownEntries(readTabMemory(LAST_CHOICES_KEY, {}), () => true)),
);

function knownEntries(record, isValid) {
  return Object.fromEntries(
    Object.entries(record ?? {}).filter(
      ([id, value]) => SETTINGS_BY_ID[id] && isValid(id, value),
    ),
  );
}

function isKnownScope(id, scope) {
  return (
    SETTINGS_BY_ID[id].scope !== undefined &&
    Object.values(SCOPES).includes(scope)
  );
}

/** The known values and scopes in `raw`, settings as stored (JSON text). */
function settingsIn(raw) {
  const stored = JSON.parse(raw ?? "null");
  if (!stored || typeof stored !== "object") return EMPTY;
  return Object.freeze({
    values: knownEntries(stored.values, () => true),
    scopes: knownEntries(stored.scopes, isKnownScope),
  });
}

function getSetupDefaults() {
  if (setupDefaults) return setupDefaults;
  try {
    setupDefaults = settingsIn(DEFAULT_SETUP_VALUES[STORAGE_KEY]);
  } catch (error) {
    console.warn(
      "[settings] couldn't read the default setup's settings:",
      describeError(error),
    );
    setupDefaults = EMPTY;
  }
  return setupDefaults;
}

/** The value `id` has until the curator picks another: its default. */
function defaultValue(id) {
  const { values } = getSetupDefaults();
  return id in values ? values[id] : SETTINGS_BY_ID[id].builtIn;
}

function defaultScope(id) {
  return getSetupDefaults().scopes[id] ?? SETTINGS_BY_ID[id].scope;
}

// Only what differs from the defaults is a change: a new browser starts with
// the default setup's settings stored (seedDefaultSetup).
function changesOnly({ values, scopes }) {
  return Object.freeze({
    values: knownEntries(values, (id, value) => value !== defaultValue(id)),
    scopes: knownEntries(scopes, (id, scope) => scope !== defaultScope(id)),
  });
}

function readSaved() {
  try {
    return changesOnly(settingsIn(localStorage.getItem(STORAGE_KEY)));
  } catch (error) {
    console.warn(
      "[settings] couldn't read the defaults:",
      describeError(error),
    );
    return EMPTY;
  }
}

function getSaved() {
  saved ??= readSaved();
  return saved;
}

function write(next) {
  saved = Object.freeze(next);
  try {
    const isEmpty =
      Object.keys(saved.values).length === 0 &&
      Object.keys(saved.scopes).length === 0;
    if (isEmpty) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch (error) {
    // Private mode or a full quota: the defaults last until the tab closes.
    console.warn(
      "[settings] couldn't save the defaults:",
      describeError(error),
    );
  }
  tellListeners();
}

// Every listener hears the change, even when one of them fails: the page
// that opens its exam again for a new Viewer must not miss the change
// because a listener before it threw. The first failure is raised once all
// of them have heard.
function tellListeners() {
  const failures = [];
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      failures.push(error);
    }
  });
  if (failures.length > 0) throw failures[0];
}

export function subscribeSettings(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSettingsSnapshot() {
  return getSaved();
}

/** The saved defaults, kept current. */
export function useSettings() {
  return useSyncExternalStore(subscribeSettings, getSettingsSnapshot);
}

/** The value picked in the dialog, which can be LAST_USED. */
export function chosenValue(id) {
  const values = getSaved().values;
  return id in values ? values[id] : defaultValue(id);
}

/** The default as a value the app can use: "Last used" is looked up. */
export function settingValue(id) {
  const chosen = chosenValue(id);
  if (chosen !== LAST_USED) return chosen;
  return SETTINGS_BY_ID[id].lastUsed?.() ?? SETTINGS_BY_ID[id].builtIn;
}

/** "exam" or "review", or undefined for a setting without a scope. */
export function settingScope(id) {
  return getSaved().scopes[id] ?? defaultScope(id);
}

export function isCustomized(id) {
  const { values, scopes } = getSaved();
  return id in values || id in scopes;
}

// Auto PHI masks needs Multi, as on the Mask page (MaskModeSwitch): turning
// it on picks Multi, and picking Single turns it off.
function linkedValues(id, value) {
  if (id === "autoMask" && value === true) return { maskMode: "multi" };
  if (id === "maskMode" && value === "single") return { autoMask: false };
  return {};
}

export function setSettingValue(id, value) {
  const { values, scopes } = getSaved();
  const nextValues = { ...values };
  Object.entries({ [id]: value, ...linkedValues(id, value) }).forEach(
    ([changedId, changedValue]) => {
      if (changedValue === defaultValue(changedId)) {
        delete nextValues[changedId];
      } else {
        nextValues[changedId] = changedValue;
      }
      pending.add(changedId);
    },
  );
  write({ values: nextValues, scopes });
}

export function setSettingScope(id, scope) {
  const { values, scopes } = getSaved();
  const nextScopes = { ...scopes };
  if (scope === defaultScope(id)) delete nextScopes[id];
  else nextScopes[id] = scope;
  write({ values, scopes: nextScopes });
}

/** Back to the built-in values and scopes, for `ids` or every setting. */
export function resetSettings(ids) {
  const { values, scopes } = getSaved();
  const all = ids ?? [...Object.keys(values), ...Object.keys(scopes)];
  const nextValues = { ...values };
  const nextScopes = { ...scopes };
  all.forEach((id) => {
    if (id in nextValues) pending.add(id);
    delete nextValues[id];
    delete nextScopes[id];
  });
  write({ values: nextValues, scopes: nextScopes });
}

/** A value the curator picked on the page, for settings kept for the review. */
export function rememberChoice(id, value) {
  lastChoices.set(id, value);
  saveTabMemory(LAST_CHOICES_KEY, Object.fromEntries(lastChoices));
}

/**
 * Whether the exam opening now starts at the default: always for "This
 * exam", and once after the default changed. Asking uses up the change.
 */
function startsAtDefault(id) {
  const fromDefault = settingScope(id) !== SCOPES.REVIEW || pending.has(id);
  pending.delete(id);
  return fromDefault;
}

/**
 * The value `id` has on the exam opening now: the default, or for "Whole
 * review" the last value picked, if `isValid` takes it here.
 */
export function examStartValue(id, { current, isValid = () => true } = {}) {
  if (startsAtDefault(id)) return settingValue(id);
  const last = current !== undefined ? current : lastChoices.get(id);
  return last !== undefined && isValid(last) ? last : settingValue(id);
}

/** Every Redux option the settings start, at its default. */
export function optionDefaults() {
  return Object.fromEntries(
    Object.entries(SETTINGS_BY_OPTION).map(([key, { id }]) => [
      key,
      settingValue(id),
    ]),
  );
}

/**
 * The options an exam opening now resets to its default, for optionSlice's
 * resetOptions. The rest carry on from the exam before.
 */
export function optionsResetForExam() {
  return Object.fromEntries(
    Object.entries(SETTINGS_BY_OPTION)
      .filter(([, { id }]) => startsAtDefault(id))
      .map(([key, { id }]) => [key, settingValue(id)]),
  );
}

/** The panes of the layout picked as the default, or null for "Last used". */
function defaultLayoutPanes() {
  const chosen = chosenValue("shownPanes");
  return chosen === LAST_USED ? null : layoutPanes(chosen);
}

/**
 * The viewports a volume exam starts with and how they are arranged: a
 * ready-made layout's grid, or for "Last used" the curator's last arrangement.
 */
export function defaultArrangement() {
  const panes = defaultLayoutPanes();
  return panes ? automaticArrangement(panes) : readArrangement();
}

/**
 * The arrangement "Reset to default" goes back to: the default layout's grid.
 * While the default is "Last used" that would be the very arrangement being
 * reset, so it is the default setup's arrangement (defaultSetup.json), or all
 * four viewports in their grid when it has none.
 */
export function resetArrangement() {
  const panes = defaultLayoutPanes();
  if (panes) return automaticArrangement(panes);
  return defaultSetupArrangement() ?? automaticArrangement(GRID_ORDER);
}

/** The arrangement an exam not opened yet in this tab starts with. */
export function examStartArrangement(current) {
  return startsAtDefault("shownPanes") ? defaultArrangement() : current;
}

/** The 3D preset for an exam of `modality` the curator hasn't picked one for. */
export function presetForModality(modality) {
  switch (modality?.toUpperCase()) {
    case "PT":
    case "PET":
      return settingValue("presetPT");
    case "MR":
    case "MRI":
      return settingValue("presetMR");
    case "CT":
      return settingValue("presetCT");
    default:
      return settingValue("presetOther");
  }
}

/**
 * Whether Settings > Viewing > Viewer is the Native renderer: exams are
 * opened with Mirabelle's own engine first (Cornerstone only when that can't
 * read them), and the 3D pane is always Mirabelle's own.
 */
export function usesNativeEngine() {
  return settingValue("imagingEngine") === ENGINES.MIRABELLE;
}

/**
 * The same answer, kept up to date: the component that calls it redraws
 * when the choice of viewer changes, and only then.
 */
export function useNativeEngineChoice() {
  return useSyncExternalStore(subscribeSettings, usesNativeEngine);
}

/**
 * Whether the Explorer's preview floats over the page (Settings > Viewing >
 * Explorer preview) instead of taking a column of it. Kept up to date.
 */
export function usePreviewFloats() {
  return useSyncExternalStore(
    subscribeSettings,
    () => settingValue("explorerPreviewPlace") === "floating",
  );
}

/**
 * Whether a volume's picture shows its four views (Settings > Viewing > Exam
 * pictures) rather than its middle image alone. Kept up to date.
 */
export function useFourViewPictures() {
  return useSyncExternalStore(
    subscribeSettings,
    () => settingValue("examPictures") === "four",
  );
}

/**
 * Whether the 3D pictures show how fast they are drawn (Settings > 3D > Frame
 * rate on 3D pictures). Kept up to date.
 */
export function useFrameRateShown() {
  return useSyncExternalStore(
    subscribeSettings,
    () => settingValue("frameRate3d") === true,
  );
}

/**
 * Whether a moving 3D view is drawn by the fastest possible renderer
 * (Settings > 3D): light on the graphics card, with half the samples and at
 * a size that leaves the card room. For the pane's setLeastMovingShare, with
 * leastMovingShare.
 */
export const isMovingLight = () => settingValue("fastestRenderer3d") === true;

/** isMovingLight, kept up to date. */
export function useMovingLight() {
  return useSyncExternalStore(subscribeSettings, isMovingLight);
}

// The least share of each side a moving 3D view is drawn at. A third with
// the fastest possible renderer. Without it, what is chosen in Settings > 3D
// > 3D view while it moves: 1 is never smaller.
const LIGHT_LEAST_MOVING_SHARE = 1 / 3;
const LEAST_MOVING_SHARES = Object.freeze({
  fastest: 1 / 3,
  smooth: 0.5,
  full: 1,
});

/**
 * How small a 3D picture may draw a view that moves: the least share of
 * each side, for the pane's setLeastMovingShare.
 */
export const leastMovingShare = () =>
  isMovingLight()
    ? LIGHT_LEAST_MOVING_SHARE
    : (LEAST_MOVING_SHARES[settingValue("movingSize3d")] ?? 1);

/** leastMovingShare, kept up to date. */
export function useLeastMovingShare() {
  return useSyncExternalStore(subscribeSettings, leastMovingShare);
}

/** Whether the 3D pane turns on an exam opening, or null for the Motion setting. */
export function defaultTurning() {
  const choice = settingValue("autoTurn3d");
  if (choice === "turn") return true;
  if (choice === "still") return false;
  return null;
}

/** The name on the previously submitted mask's box; blank means the built-in one. */
export function submittedMaskLabel() {
  const written = settingValue("prevMaskLabel");
  const text = typeof written === "string" ? written.trim() : "";
  return text || SETTINGS_BY_ID.prevMaskLabel.builtIn;
}

const MASK_VIEW_FIELDS = Object.freeze({
  opacity: "maskOpacity",
  visible: "maskVisible",
  prevOpacity: "prevMaskOpacity",
  prevVisible: "prevMaskVisible",
});

/**
 * How the mask boxes look on an exam the curator hasn't adjusted: each field
 * its default, or for "Whole review" what the last exam had.
 *
 * @param {object | null} last the view of the exam adjusted last
 */
export function examStartMaskView(last) {
  return Object.fromEntries(
    Object.entries(MASK_VIEW_FIELDS).map(([field, id]) => [
      field,
      examStartValue(id, { current: last?.[field] }),
    ]),
  );
}

/** The mask view at the defaults, for Reset everything. */
export function defaultMaskView() {
  return Object.fromEntries(
    Object.entries(MASK_VIEW_FIELDS).map(([field, id]) => [
      field,
      settingValue(id),
    ]),
  );
}

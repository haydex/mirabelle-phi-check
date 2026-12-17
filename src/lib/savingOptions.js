/**
 * The Memory panel's switches that make Mirabelle lighter on the computer
 * (components/CachePanel). Mirabelle's own defaults are all on but limitTurning:
 *
 * - dropFiles: once a DICOM image is decoded, keep only its file's header
 *   (lib/fileTrimming). The file's pixel data is a second copy of the image,
 *   about a third of what a cached exam holds.
 * - restAnimations: the assistant floats a few times, then rests
 *   (AssistantLauncher.css). Left endless, the animation keeps every page
 *   drawing while nothing else moves.
 * - limitTurning: the 3D pane turns by itself at 30 frames a second, not at the
 *   screen's own rate (features/volume-view/useAutoTurn3d). Off, as 30 looks
 *   jerky. It was called turnAt30 while it was on by default, and every browser
 *   saved that: under a new name, what was saved no longer counts.
 * - countWholeApp: the memory limit covers everything the app holds in its tab,
 *   not only the cached exams (lib/appMemory), so fewer exams stay cached and
 *   the tab stays near the limit. Only where the browser can measure it.
 *
 * Saved for this browser in localStorage["mirabelle.savingOptions"]. The
 * defaults are the default setup's switches (defaultSetup.json).
 */

import { DEFAULT_SETUP_VALUES } from "@/features/settings/defaultSetup";
import { describeError } from "@/lib/describeError";

const STORAGE_KEY = "mirabelle.savingOptions";
// The page's attribute the assistant button's styles read.
const REST_ANIMATIONS_ATTRIBUTE = "data-rest-animations";

// Mirabelle's own, for a switch the default setup doesn't name.
const BUILT_IN_SWITCHES = Object.freeze({
  dropFiles: true,
  restAnimations: true,
  limitTurning: false,
  countWholeApp: true,
});

/** The switches stored as `raw` (JSON text) that are known and on or off. */
function switchesIn(raw) {
  const saved = JSON.parse(raw ?? "{}");
  return Object.fromEntries(
    Object.keys(BUILT_IN_SWITCHES)
      .filter((key) => typeof saved?.[key] === "boolean")
      .map((key) => [key, saved[key]]),
  );
}

function defaultSwitches() {
  try {
    return {
      ...BUILT_IN_SWITCHES,
      ...switchesIn(DEFAULT_SETUP_VALUES[STORAGE_KEY]),
    };
  } catch (error) {
    console.warn(
      "[savingOptions] couldn't read the default setup's switches:",
      describeError(error),
    );
    return BUILT_IN_SWITCHES;
  }
}

/** The switches until the curator changes one, and what Reset goes back to. */
export const SAVING_DEFAULTS = Object.freeze(defaultSwitches());

const listeners = new Set();
// Replaced only when a switch changes, so useSyncExternalStore's snapshot
// stays the same object between changes.
let options = null;

function readOptions() {
  try {
    const chosen = switchesIn(localStorage.getItem(STORAGE_KEY));
    return Object.freeze({ ...SAVING_DEFAULTS, ...chosen });
  } catch (error) {
    // Unreadable or unavailable storage: the defaults, the lightest.
    console.warn(
      "[savingOptions] couldn't read the switches:",
      describeError(error),
    );
    return SAVING_DEFAULTS;
  }
}

function saveOptions() {
  try {
    if (options === SAVING_DEFAULTS) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
  } catch (error) {
    // The switches still apply to this tab.
    console.warn(
      "[savingOptions] couldn't save the switches:",
      describeError(error),
    );
  }
}

function applyToPage() {
  document.documentElement.toggleAttribute(
    REST_ANIMATIONS_ATTRIBUTE,
    getSavingOptions().restAnimations,
  );
}

function changed() {
  saveOptions();
  applyToPage();
  listeners.forEach((listener) => listener());
}

/**
 * The switches as they are.
 *
 * @returns {{ dropFiles: boolean, restAnimations: boolean, limitTurning: boolean, countWholeApp: boolean }}
 */
export function getSavingOptions() {
  options ??= readOptions();
  return options;
}

/** Subscribe to changes of the switches; returns an unsubscribe. */
export function subscribeSavingOptions(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Turn one switch on or off, and save it for this browser.
 *
 * @param {"dropFiles" | "restAnimations" | "limitTurning" | "countWholeApp"} key
 * @param {boolean} isOn
 */
export function setSavingOption(key, isOn) {
  if (!(key in SAVING_DEFAULTS)) {
    throw new RangeError(`No saving option is called ${key}`);
  }
  options = Object.freeze({ ...getSavingOptions(), [key]: Boolean(isOn) });
  changed();
}

/** Every switch back to its default. */
export function resetSavingOptions() {
  options = SAVING_DEFAULTS;
  changed();
}

/** Whether every switch is at its default. */
export function areSavingDefaults(current = getSavingOptions()) {
  return Object.entries(SAVING_DEFAULTS).every(
    ([key, value]) => current[key] === value,
  );
}

/** Put the switches into effect on the page. Call once at startup. */
export function applySavingOptions() {
  applyToPage();
}

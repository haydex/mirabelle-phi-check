/**
 * The Memory panel's switches that make Mirabelle lighter on the computer
 * (components/CachePanel). All are on until the curator turns one off:
 *
 * - dropFiles: once a DICOM image is decoded, keep only its file's header
 *   (lib/fileTrimming). The file's pixel data is a second copy of the image,
 *   about a third of what a cached exam holds.
 * - restAnimations: the assistant button floats and twinkles a few times, then
 *   rests (AssistantLauncher.css). Left endless, those animations keep about a
 *   quarter of a processor core busy on every page.
 * - turnAt30: the 3D pane turns by itself at 30 frames a second, not at the
 *   screen's own rate, up to 120 (features/volume-view/useAutoTurn3d).
 * - countWholeApp: the memory limit covers everything the app holds in its tab,
 *   not only the cached exams (lib/appMemory), so fewer exams stay cached and
 *   the tab stays near the limit. Only where the browser can measure it.
 *
 * Saved for this browser in localStorage["mirabelle.savingOptions"].
 */

import { describeError } from "@/lib/describeError";

const STORAGE_KEY = "mirabelle.savingOptions";
// The page's attribute the assistant button's styles read.
const REST_ANIMATIONS_ATTRIBUTE = "data-rest-animations";

export const SAVING_DEFAULTS = Object.freeze({
  dropFiles: true,
  restAnimations: true,
  turnAt30: true,
  countWholeApp: true,
});

const listeners = new Set();
// Replaced only when a switch changes, so useSyncExternalStore's snapshot
// stays the same object between changes.
let options = null;

function readOptions() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    const chosen = Object.fromEntries(
      Object.keys(SAVING_DEFAULTS)
        .filter((key) => typeof saved?.[key] === "boolean")
        .map((key) => [key, saved[key]]),
    );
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
 * @returns {{ dropFiles: boolean, restAnimations: boolean, turnAt30: boolean, countWholeApp: boolean }}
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
 * @param {"dropFiles" | "restAnimations" | "turnAt30" | "countWholeApp"} key
 * @param {boolean} isOn
 */
export function setSavingOption(key, isOn) {
  if (!(key in SAVING_DEFAULTS)) {
    throw new RangeError(`No saving option is called ${key}`);
  }
  options = Object.freeze({ ...getSavingOptions(), [key]: Boolean(isOn) });
  changed();
}

/** Every switch back on, as at first. */
export function resetSavingOptions() {
  options = SAVING_DEFAULTS;
  changed();
}

/** Whether every switch is as it was at first. */
export function areSavingDefaults(current = getSavingOptions()) {
  return Object.entries(SAVING_DEFAULTS).every(
    ([key, value]) => current[key] === value,
  );
}

/** Put the switches into effect on the page. Call once at startup. */
export function applySavingOptions() {
  applyToPage();
}

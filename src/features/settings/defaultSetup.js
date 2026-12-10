/**
 * Mirabelle's default theme, screen layout and settings: the setup in
 * defaultSetup.json (a Saved setups export, "Mirabelle default").
 *
 * seedDefaultSetup() fills every key this browser has not stored yet from it,
 * so a new browser opens with this setup. Keys already stored are left alone.
 * It runs before any store reads its key: index.js imports seedDefaultSetup.js
 * first.
 *
 * This module imports only the file and describeError, so appearance.js and
 * savedSetups.js can both use it without a cycle.
 */

import { describeError } from "@/lib/describeError";

import defaultSetupFile from "./defaultSetup.json";

export const DEFAULT_SETUP_ID = "mirabelle-default";
export const DEFAULT_SETUP_NAME = defaultSetupFile.name;
export const DEFAULT_SETUP_PARTS = Object.freeze([...defaultSetupFile.parts]);

// As stored in the browser: text as it is, anything else as JSON. The same
// rule as encodeValue in savedSetups.js. null means "nothing stored".
function storedText(value) {
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** The default's stored text for each key, null where it stores nothing. */
export const DEFAULT_SETUP_VALUES = Object.freeze(
  Object.fromEntries(
    Object.entries(defaultSetupFile.values).map(([key, value]) => [
      key,
      storedText(value),
    ]),
  ),
);

/** The default's Appearance choices (Appearance's Reset goes back to them). */
export const DEFAULT_THEME = Object.freeze({
  ...(defaultSetupFile.values["mirabelle.appearance"] ?? {}),
});

/** Writes the default's value for every key this browser has nothing for. */
export function seedDefaultSetup() {
  try {
    for (const [key, raw] of Object.entries(DEFAULT_SETUP_VALUES)) {
      if (raw !== null && localStorage.getItem(key) === null) {
        localStorage.setItem(key, raw);
      }
    }
  } catch (error) {
    // Storage blocked or full: the app still starts, on its built-in values.
    console.warn(
      "[defaultSetup] couldn't store the default setup:",
      describeError(error),
    );
  }
}

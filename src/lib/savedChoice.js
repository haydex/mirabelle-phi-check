/**
 * Small choices kept in this browser between visits: a fold, a tab, a size,
 * how something is drawn. Each has its own localStorage key, stored as JSON.
 * A new key must also go in SETUP_PARTS (features/settings/savedSetups.js),
 * so saved setups and Mirabelle's default setup (defaultSetup.json) carry it.
 * Keep exam and review ids, and anything typed into a search, out of them:
 * a setup file must carry no patient data.
 *
 * Storage can be missing or blocked (private windows): a choice then lasts
 * until the page closes.
 */

import { useCallback, useState } from "react";

import { DEFAULT_SETUP_VALUES } from "@/features/settings/defaultSetup";
import { describeError } from "@/lib/describeError";

export const isBoolean = (value) => typeof value === "boolean";

export const isOneOf = (choices) => (value) => choices.includes(value);

export const isNumberBetween = (min, max) => (value) =>
  Number.isFinite(value) && value >= min && value <= max;

// What parseChoice returns for no usable value (null can be a choice).
const NOTHING = Symbol("nothing");

function parseChoice(key, raw, isValid) {
  if (raw === null || raw === undefined) return NOTHING;
  try {
    const value = JSON.parse(raw);
    return isValid(value) ? value : NOTHING;
  } catch (error) {
    console.warn(`[savedChoice] ignoring ${key}:`, describeError(error));
    return NOTHING;
  }
}

function storedText(key) {
  try {
    return localStorage.getItem(key);
  } catch (error) {
    console.warn(`[savedChoice] couldn't read ${key}:`, describeError(error));
    return null;
  }
}

/**
 * Mirabelle's default for `key`: the default setup's value (defaultSetup.json)
 * when it has a usable one, else `fallback`. Resets go back to this.
 */
export function defaultChoice(key, fallback, isValid = () => true) {
  const value = parseChoice(key, DEFAULT_SETUP_VALUES[key], isValid);
  return value === NOTHING ? fallback : value;
}

/** The choice stored under `key` when `isValid` takes it, else the default. */
export function readSavedChoice(key, fallback, isValid = () => true) {
  const value = parseChoice(key, storedText(key), isValid);
  return value === NOTHING ? defaultChoice(key, fallback, isValid) : value;
}

export function saveChoice(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    // The choice still holds until the page closes.
    console.warn(`[savedChoice] couldn't save ${key}:`, describeError(error));
  }
}

/** Drops the stored choice, so it reads as Mirabelle's default again. */
export function forgetChoice(key) {
  try {
    localStorage.removeItem(key);
  } catch (error) {
    console.warn(`[savedChoice] couldn't clear ${key}:`, describeError(error));
  }
}

/** useState that starts from, and saves to, this browser's `key`. */
export function useSavedChoice(key, fallback, isValid) {
  const [value, setValue] = useState(() =>
    readSavedChoice(key, fallback, isValid),
  );
  const choose = useCallback(
    (next) =>
      setValue((previous) => {
        const chosen = typeof next === "function" ? next(previous) : next;
        saveChoice(key, chosen);
        return chosen;
      }),
    [key],
  );
  return [value, choose];
}

/**
 * Saves what `select` picks from the Redux store under `key` whenever it
 * changes. The store's starting value is read from the same key (the slices).
 */
export function keepSavedFromStore(store, key, select) {
  let last = JSON.stringify(select(store.getState()));
  store.subscribe(() => {
    const text = JSON.stringify(select(store.getState()));
    if (text === last) return;
    last = text;
    try {
      localStorage.setItem(key, text);
    } catch (error) {
      console.warn(`[savedChoice] couldn't save ${key}:`, describeError(error));
    }
  });
}

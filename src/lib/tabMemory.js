/**
 * Values kept in this tab through a reload and gone when it closes
 * (sessionStorage): the "Whole review" carry-over from one exam to the next.
 * They aren't settings, so unlike the saved choices (lib/savedChoice) no
 * setup file carries them. Keep exam and review ids out of them too.
 */

import { describeError } from "@/lib/describeError";

/** The value kept under `key` in this tab, or `fallback`. */
export function readTabMemory(key, fallback) {
  try {
    const raw = sessionStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (error) {
    console.warn(`[tabMemory] ignoring ${key}:`, describeError(error));
    return fallback;
  }
}

export function saveTabMemory(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    // Still kept until the page closes.
    console.warn(`[tabMemory] couldn't keep ${key}:`, describeError(error));
  }
}

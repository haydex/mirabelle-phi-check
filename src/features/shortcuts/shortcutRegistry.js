/**
 * The shortcuts that are live on this page: the ones a mounted component has
 * bound through useShortcut. The shortcut sheet runs them from here, and reads
 * which ones to offer.
 */
import { SHORTCUTS } from "./shortcuts";

// id → the handlers bound for it, in the order they mounted. The last one
// runs, as the newest component on the page.
const handlers = new Map();
const listeners = new Set();
let version = 0;

function changed() {
  version += 1;
  listeners.forEach((listener) => listener());
}

/** Says a shortcut is live, with what it runs. Returns the function that ends it. */
export function registerShortcut(id, run) {
  const runs = handlers.get(id) ?? [];
  handlers.set(id, [...runs, run]);
  changed();
  return () => {
    const left = (handlers.get(id) ?? []).filter((other) => other !== run);
    if (left.length > 0) handlers.set(id, left);
    else handlers.delete(id);
    changed();
  };
}

/** Whether the sheet can run this shortcut itself. */
export function canRunShortcut(id) {
  return handlers.has(id);
}

/**
 * Runs a live shortcut, as its key would. Returns what it said it did (a
 * short phrase for the key hint, or undefined).
 */
export function runShortcut(id) {
  return handlers.get(id)?.at(-1)?.();
}

/**
 * Whether a shortcut applies to the page on screen: it is live, or its button
 * is on the page, or the part of the page it works on is.
 */
export function isShortcutAvailable(id) {
  if (handlers.has(id)) return true;
  const { when } = SHORTCUTS[id];
  return Boolean(document.querySelector(when ?? `[data-shortcut="${id}"]`));
}

export function subscribeShortcuts(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Changes whenever a shortcut becomes live or stops being so. */
export function getShortcutsVersion() {
  return version;
}

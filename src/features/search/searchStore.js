/**
 * What the title-bar search can see that only the page knows: the exams of
 * the review on screen and the open exam's details. The header sits outside
 * the pages, so they publish here (useSearchSource) and the search reads it.
 *
 * Nothing here is stored beyond the page that published it, sent anywhere,
 * or written to storage.
 */
import { useEffect } from "react";

const sources = new Map();
const listeners = new Set();
let version = 0;

function changed() {
  version += 1;
  listeners.forEach((listener) => listener());
}

/** What a page published under `name`, or undefined. */
export function getSearchSource(name) {
  return sources.get(name);
}

export function subscribeSearchSources(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Changes whenever a page publishes or withdraws something. */
export function getSearchSourcesVersion() {
  return version;
}

/**
 * Publishes `value` under `name` while the calling component is mounted.
 * A null value publishes nothing.
 */
export function useSearchSource(name, value) {
  useEffect(() => {
    if (value == null) return undefined;
    sources.set(name, value);
    changed();
    return () => {
      if (sources.get(name) !== value) return;
      sources.delete(name);
      changed();
    };
  }, [name, value]);
}

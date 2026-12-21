import { useSyncExternalStore } from "react";

/**
 * The exams the IEC Explorer in the Navigation card shows, after its search,
 * filters and order: `{ kind, ids, reordered }`, or null while there's no
 * explorer. The title bar's strip of exams (ExamTrail) shows the same list,
 * so the explorer's choices reach it in Full screen too. A store, not a
 * context: the explorer sits under the Navigation panel, not above it.
 */
let shown = null;
const listeners = new Set();

/** @param {{ kind: string, ids: string[], reordered: boolean } | null} next */
export function setExplorerShown(next) {
  if (next === shown) return;
  shown = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useExplorerShown() {
  return useSyncExternalStore(subscribe, () => shown);
}

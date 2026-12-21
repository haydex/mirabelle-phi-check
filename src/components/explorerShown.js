import { useSyncExternalStore } from "react";

import { examIdOf } from "@/components/IecExplorerContext";

/**
 * The exams the IEC Explorer in the Navigation card shows, after its search,
 * filters and order: `{ kind, ids, reordered }`, or null while there's no
 * explorer. It also says whether the Favorites filter is on (`favoritesOnly`,
 * set by `setFavoritesOnly`) and which of the review's exams are starred
 * (`favoritesHere`, in the review's order), for the title bar's Favorites
 * list (features/explorer/FavoritesMenu). The title bar's strip of exams (ExamTrail) shows the same list,
 * so the explorer's choices reach it in Full screen too. A store, not a
 * context: the explorer sits under the Navigation panel, not above it.
 */
let shown = null;
const listeners = new Set();

/** @param {{ kind: string, ids: string[], reordered: boolean,
 *   favoritesOnly?: boolean, favoritesHere?: string[],
 *   setFavoritesOnly?: (on: boolean) => void } | null} next */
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

/**
 * The exams as First, Last, Next and Previous walk them: the explorer's
 * search, filters and order, so every way of moving on goes where the strip
 * of exams shows it going. The review's own list while the explorer shows
 * none of this kind, or has filtered the open exam out (there'd be no place
 * to step from).
 *
 * @param {string} kind the list's kind (lib/iecExplorerData)
 * @param {string[]} reviewIds the review's exams, in its own order
 * @param {string | null} current the open exam
 * @returns {string[]}
 */
export function useWalkedExamIds(kind, reviewIds, current) {
  const explorer = useExplorerShown();
  const follows = explorer?.kind === kind && explorer.ids.includes(current);
  return follows ? explorer.ids : reviewIds;
}

/**
 * The exams either side of the open one, as Next and Previous walk them
 * (useWalkedExamIds). The VR routes take their Next and Previous from here,
 * so the buttons, the arrow keys, Tab and the move on after a decision all
 * step through one list.
 *
 * @param {string} kind the list's kind (lib/iecExplorerData)
 * @param {unknown[] | null} items the route's list, null while it loads
 * @param {string | number | null | undefined} currentId the open exam
 * @returns {{ next: string | null, previous: string | null }}
 */
export function useWalkedNeighbours(kind, items, currentId) {
  const current = currentId == null ? null : String(currentId);
  const reviewIds = Array.isArray(items)
    ? items.map(examIdOf).filter(Boolean)
    : [];
  const ids = useWalkedExamIds(kind, reviewIds, current);
  const at = current === null ? -1 : ids.indexOf(current);
  if (at < 0) return { next: null, previous: null };
  return { next: ids[at + 1] ?? null, previous: ids[at - 1] ?? null };
}

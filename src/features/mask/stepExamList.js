/**
 * The exam list Mask or Mask review last had, for its VR and filters. Both
 * steps ask Posda for the same list, so the page the Mask | Review switch
 * opens starts with the list the other step had, while it asks again. It
 * started empty: Navigation and the title bar's exam strip went blank for a
 * moment, and the bar changed its width and came back.
 */

let kept = { key: null, list: null };

/** The list kept for this VR and filters, or null. */
export function keptExamList(key) {
  return kept.key === key ? kept.list : null;
}

/** The list a step has just been given, for the other step to start with. */
export function keepExamList(key, list) {
  kept = { key, list };
}

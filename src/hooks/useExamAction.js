import { useRef } from "react";

// For review shortcuts: holding a key is one press, not a decision on every exam
// the key repeats through.
export const ONE_PRESS = { ignoreEventWhen: (event) => event.repeat };

// Tab goes to the next exam on the queue routes, not through the page's controls.
// In a panel opened over the page on a small screen, it's for that panel's controls.
export const NEXT_EXAM_TAB = {
  preventDefault: true,
  ignoreEventWhen: (event) => Boolean(event.target.closest?.(".compact-open")),
};

/**
 * Runs a decision on the exam on screen, at most one at a time per exam. Saving can
 * be slow, and the curator can move on meanwhile.
 *
 * @param {string | number} examId the exam on screen
 * @returns {(action: (isStillHere: () => boolean) => Promise<void>) => Promise<void>}
 *   runs `action`; `isStillHere` says whether that exam is still on screen, so the
 *   action doesn't move on from one the curator has already left
 */
export function useExamAction(examId) {
  const examOnScreen = useRef(examId);
  examOnScreen.current = examId;
  const running = useRef(new Set());

  return async function runExamAction(action) {
    const exam = examOnScreen.current;
    if (running.current.has(exam)) return;
    running.current.add(exam);
    try {
      await action(() => examOnScreen.current === exam);
    } finally {
      running.current.delete(exam);
    }
  };
}

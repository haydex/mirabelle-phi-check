import { useCallback, useMemo, useRef, useState } from "react";

import { isSameSelection } from "@/lib/maskDrafts";

/*
 * Undo/redo for the mask selection, one exam load at a time.
 *
 * Each entry is the selection's IJK box, or null for no selection. Cornerstone's
 * own history can't do this job: its memos restore painted voxels, while the
 * selection is the box's tracked bounds, and neither a box resize nor Clear
 * creates a memo. Clear also replaces a volume's labelmap, which orphans them.
 */

const MAX_UNDO_STEPS = 100;

const NO_HISTORY = { past: [], present: null, future: [] };

function afterEdit(history, bounds) {
  // Every edit path reports here, including the event that undo itself fires,
  // so a report of what's already current must not count as a new step.
  if (isSameSelection(history.present, bounds)) return history;
  return {
    past: [...history.past, history.present].slice(-MAX_UNDO_STEPS),
    present: bounds,
    future: [],
  };
}

function afterUndo(history) {
  if (!history.past.length) return history;
  return {
    past: history.past.slice(0, -1),
    present: history.past.at(-1),
    future: [history.present, ...history.future],
  };
}

function afterRedo(history) {
  if (!history.future.length) return history;
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
  };
}

export default function useMaskSelectionHistory() {
  const historyRef = useRef(NO_HISTORY);
  const [undoSteps, setUndoSteps] = useState(0);
  const [redoSteps, setRedoSteps] = useState(0);

  const commit = useCallback((history) => {
    historyRef.current = history;
    setUndoSteps(history.past.length);
    setRedoSteps(history.future.length);
  }, []);

  /** Forget every step: `bounds` is what the exam opened with. */
  const startFrom = useCallback(
    (bounds) => commit({ ...NO_HISTORY, present: bounds ?? null }),
    [commit],
  );

  /** Note the selection after an edit. Undefined means it couldn't be read. */
  const record = useCallback(
    (bounds) => {
      if (bounds === undefined) return;
      commit(afterEdit(historyRef.current, bounds));
    },
    [commit],
  );

  // The step lands before `apply` runs, because applying fires the data-modified
  // event synchronously and record() has to see this state as already current.
  const move = useCallback(
    (advance, apply) => {
      const before = historyRef.current;
      const after = advance(before);
      if (after === before) return;
      commit(after);
      if (apply(after.present)) return;
      console.warn("[mask history] could not apply the selection step");
      commit(before);
    },
    [commit],
  );

  const undo = useCallback((apply) => move(afterUndo, apply), [move]);
  const redo = useCallback((apply) => move(afterRedo, apply), [move]);

  return useMemo(
    () => ({
      canUndo: undoSteps > 0,
      canRedo: redoSteps > 0,
      undoSteps,
      redoSteps,
      startFrom,
      record,
      undo,
      redo,
    }),
    [undoSteps, redoSteps, startFrom, record, undo, redo],
  );
}

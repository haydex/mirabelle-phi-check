import { useSyncExternalStore } from "react";

import { placeOfViewerPath, walkOf } from "@/features/explorer/explorerPlaces";

/**
 * The exams opened in this tab, in the order they were opened, and where the
 * curator stands in them: Back and Forward in the title bar walk it the way a
 * browser walks pages, but only through exam pages. Home, the Explorer and an
 * exam's own address changes (its status in the path) don't add a step.
 *
 * Opening an exam after going Back drops the exams that were ahead, as a
 * browser does. Kept in sessionStorage, so a reload keeps it and a new tab
 * starts empty.
 */

const STORAGE_KEY = "mirabelle.examVisits";
// Far enough back for a working session; older visits fall off the start.
const MOST_VISITS = 50;

/**
 * `kind` is the list's kind (lib/iecExplorerData), for the exam's picture;
 * `page` the viewer's authored name ("Masking"), never exam text.
 *
 * @typedef {{ path: string, examId: string, kind: string | null,
 *   page: string | null }} Visit
 */

function loadVisits() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
    if (Array.isArray(saved?.visits) && Number.isInteger(saved.at)) {
      return { visits: saved.visits, at: saved.at };
    }
  } catch (error) {
    console.warn("Exam visits: the saved list could not be read.", error);
  }
  return { visits: [], at: -1 };
}

let state = loadVisits();
// The step Back or Forward asked for, until its page opens.
let pendingStep = null;
const listeners = new Set();

function setState(next) {
  state = next;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn("Exam visits: the list could not be saved.", error);
  }
  listeners.forEach((listener) => listener());
}

/** The exam a viewer address opens, or null for any other page. */
export function visitOf(pathname) {
  const place = placeOfViewerPath(pathname);
  if (!place?.examId) return null;
  const walk = walkOf(place.format, place.workflow);
  return {
    path: pathname,
    examId: place.examId,
    kind: walk?.kind ?? null,
    page: walk?.title ?? null,
  };
}

function sameExam(a, b) {
  return Boolean(a && b) && a.examId === b.examId;
}

/** Back or Forward's page has opened: stand on its step. */
function arriveAtStep(visit, index) {
  const visits = state.visits.slice();
  visits[index] = visit;
  setState({ visits, at: index });
}

/** The same exam at a new address (its status, or Mask | Review). */
function updateCurrent(visit) {
  const visits = state.visits.slice();
  visits[state.at] = visit;
  setState({ visits, at: state.at });
}

/** A newly opened exam: the steps ahead go, as in a browser. */
function addVisit(visit) {
  const visits = [...state.visits.slice(0, state.at + 1), visit].slice(
    -MOST_VISITS,
  );
  setState({ visits, at: visits.length - 1 });
}

/** Called on every address change (hooks: useExamVisits). */
export function recordAddress(pathname) {
  const visit = visitOf(pathname);
  const step = pendingStep;
  pendingStep = null;
  if (!visit) return;
  if (step && sameExam(state.visits[step.index], visit)) {
    arriveAtStep(visit, step.index);
  } else if (sameExam(state.visits[state.at], visit)) {
    updateCurrent(visit);
  } else {
    addVisit(visit);
  }
}

/**
 * The visit one step back (-1) or forward (+1), or null at either end. Off an
 * exam page, Back is the exam last stood on.
 */
export function visitAt(offset, pathname) {
  const onExam = sameExam(state.visits[state.at], visitOf(pathname));
  const index = onExam || offset > 0 ? state.at + offset : state.at;
  return state.visits[index] ? { ...state.visits[index], index } : null;
}

/** Marks the step about to be taken, so its page doesn't add a visit. */
export function startStep(target) {
  pendingStep = { index: target.index };
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renders when the list or the place in it changes. */
export function useExamVisitsState() {
  return useSyncExternalStore(subscribe, () => state);
}

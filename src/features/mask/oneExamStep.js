/**
 * The Mask | Review switch kept per exam (Settings > Masking > "Mask | Review
 * switch": Each exam). Every exam keeps the step its own switch last put it
 * on (the small one on each exam of the title bar's strip): moving to it again
 * (Next, Previous, a pick from a list or a search) opens it there. An exam
 * never switched opens on the step the curator is walking the review on, which
 * is the step the last such exam was shown on. The title bar's large switch
 * moves every exam of the review at once (switchWholeReview).
 *
 * Each exam's step is kept in this browser, so it outlasts a reload; only the
 * newest MOST_EXAMS are kept. The step each review is walked on is kept for
 * this tab only. Only addresses are kept, never anything read from an exam.
 */
import { useEffect } from "react";

import { settingValue } from "@/features/settings/settingsStore";
import { SCOPES } from "@/features/settings/settingsCatalog";

const STEP_ROOTS = Object.freeze({
  mask: "/mask/vr",
  review: "/mask/review/vr",
});

const OTHER_STEP = Object.freeze({ mask: "review", review: "mask" });

// { "vr|iec": step } for every exam the switch moved, oldest first.
const EXAM_STEPS_KEY = "mirabelle.maskStepByExam";
// { vr: step }: the step each review is walked on, in this tab.
const WALKING_STEPS_KEY = "mirabelle.maskStepWalking";
const MOST_EXAMS = 500;

// Bumped on every change, for the marks that show each exam's step.
let version = 0;
const listeners = new Set();

export function subscribeExamSteps(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getExamStepsVersion() {
  return version;
}

function announceChange() {
  version += 1;
  listeners.forEach((listener) => listener());
}

function readStore(storage, key) {
  try {
    const stored = JSON.parse(storage.getItem(key) ?? "{}");
    return stored && typeof stored === "object" ? stored : {};
  } catch (error) {
    console.warn(`Couldn't read ${key}:`, error);
    return {};
  }
}

function writeStore(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch (error) {
    // Private mode or a full quota: exams open on the step on screen.
    console.warn(`Couldn't save ${key}:`, error);
  }
}

function keptPerExam() {
  return settingValue("maskStepSwitch") === SCOPES.EXAM;
}

/** Whether each exam keeps a step of its own, so one alone can be switched. */
export function keepsEachExamStep() {
  return keptPerExam();
}

function examKey(vr, iec) {
  return `${vr}|${iec}`;
}

function rememberedStep(vr, iec) {
  const step = readStore(localStorage, EXAM_STEPS_KEY)[examKey(vr, iec)];
  return STEP_ROOTS[step] ? step : null;
}

function rememberExamStep(vr, iec, step) {
  const steps = readStore(localStorage, EXAM_STEPS_KEY);
  const key = examKey(vr, iec);
  // Added again at the end, so the oldest exams are the ones forgotten.
  delete steps[key];
  steps[key] = step;
  const overflow = Object.keys(steps).length - MOST_EXAMS;
  Object.keys(steps)
    .slice(0, Math.max(0, overflow))
    .forEach((old) => delete steps[old]);
  writeStore(localStorage, EXAM_STEPS_KEY, steps);
  announceChange();
}

function walkingStep(vr) {
  const step = readStore(sessionStorage, WALKING_STEPS_KEY)[vr];
  return STEP_ROOTS[step] ? step : null;
}

/**
 * The switch was clicked on `target` (see maskStepTarget), leaving `step`:
 * the exam now keeps the other step.
 */
export function noteStepSwitch({ vr, iec, step }) {
  if (!keptPerExam() || !vr || !iec) return;
  rememberExamStep(vr, String(iec), OTHER_STEP[step]);
}

/** One exam's own switch was set to `step`: the exam keeps it. */
export function setExamStep({ vr, iec, step }) {
  if (!keptPerExam() || !vr || !iec || !STEP_ROOTS[step]) return;
  rememberExamStep(vr, String(iec), step);
}

/** The steps kept for the exams of every review but `vr`. */
function stepsOfOtherReviews(vr) {
  const steps = readStore(localStorage, EXAM_STEPS_KEY);
  const ofOthers = Object.entries(steps).filter(
    ([key]) => !key.startsWith(`${vr}|`),
  );
  return Object.fromEntries(ofOthers);
}

/**
 * The title bar's switch was clicked on a page on `step`: every exam of the
 * review goes to the other step. None keeps a step of its own, and the review
 * is walked on the new one.
 */
export function switchWholeReview({ vr, step }) {
  if (!keptPerExam() || !vr) return;
  writeStore(localStorage, EXAM_STEPS_KEY, stepsOfOtherReviews(vr));
  const walking = readStore(sessionStorage, WALKING_STEPS_KEY);
  walking[vr] = OTHER_STEP[step];
  writeStore(sessionStorage, WALKING_STEPS_KEY, walking);
  announceChange();
}

/**
 * Notes the step the review is walked on: the step an exam the switch never
 * moved is shown on. Called by both mask VR routes for the exam on screen.
 *
 * @param {"mask" | "review"} step the route's step
 * @param {string} vr
 * @param {string | null} iec the exam on screen, null while none is
 */
export function useWalkingStep(step, vr, iec) {
  useEffect(() => {
    if (!vr || !iec || rememberedStep(vr, iec)) return;
    const walking = readStore(sessionStorage, WALKING_STEPS_KEY);
    if (walking[vr] === step) return;
    walking[vr] = step;
    writeStore(sessionStorage, WALKING_STEPS_KEY, walking);
    announceChange();
  }, [step, vr, iec]);
}

/** The step exam `iec` opens on, moving to it from a page on `step`. */
function stepForExam(step, vr, iec) {
  return examStepReader(step, vr)(iec);
}

/**
 * For a page on `step` in review `vr`: a function giving the step each exam
 * of the review opens on. The stores are read once, for a whole strip.
 */
export function examStepReader(step, vr) {
  if (!keptPerExam()) return () => step;
  const steps = readStore(localStorage, EXAM_STEPS_KEY);
  const fallback = walkingStep(vr) ?? step;
  return (iec) => {
    const kept = steps[examKey(vr, String(iec))];
    return STEP_ROOTS[kept] ? kept : fallback;
  };
}

/**
 * The address of exam `toIec` in this VR, from a page on `step`: the same
 * step, or with "Each exam" on, the step that exam keeps.
 */
export function nextExamAddress({ step, vr, toIec, maskingStatus, dicomType }) {
  const root = STEP_ROOTS[stepForExam(step, vr, toIec)];
  return `${root}/${vr}/${toIec}/${maskingStatus}/${dicomType}`;
}

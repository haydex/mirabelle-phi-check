/*
 * Session-local, per-IEC appearance of the mask boxes — the Mask Opacity and
 * Submitted Mask Opacity sliders and their show/hide toggles.
 *
 * Curators set this per exam, and the right value is a property of the exam
 * rather than of the session: a faint box to check the selection against the
 * anatomy underneath it, a solid one to confirm what is about to be removed.
 * Navigation resets the tool options (resetOptions in optionSlice), so
 * without this the slider snapped back to 100% on every exam and the choice
 * had to be re-made each time.
 *
 * Memory is per exam. An exam that has been adjusted keeps its own value when
 * you navigate back to it; an exam that has never been adjusted opens at the
 * curator's default from Settings, or at the exam before it's values when
 * Settings says those changes last for the whole review.
 *
 * Kept for the lifetime of the tab (a plain Map, like lib/maskDrafts). This
 * is display state, not work, so — unlike a draft — it is NOT dropped when
 * the exam is submitted or skipped; coming back to a finished exam should
 * still look the way the curator left it.
 */

import { readTabMemory, saveTabMemory } from "@/lib/tabMemory";

const views = new Map();
// The view last recorded on any exam, for the Settings dialog's "Whole
// review", which starts a new exam at it. Unlike the exams' own views, kept
// in this tab through a reload: it holds no exam id.
const LAST_VIEW_KEY = "mirabelle.review.lastMaskView";
const storedLastView = readTabMemory(LAST_VIEW_KEY, null);
let lastView =
  storedLastView && typeof storedLastView === "object" ? storedLastView : null;

// The auto-mask mode is a way of working through a queue, so unlike the rest of
// this file it's the curator's choice for every exam, kept across a reload.
const AUTO_MASK_STORAGE_KEY = "mirabelle.mask.autoMask";

export function readAutoMaskPreference() {
  try {
    return localStorage.getItem(AUTO_MASK_STORAGE_KEY) === "true";
  } catch (error) {
    console.warn("[maskViewPrefs] couldn't read the auto-mask choice", error);
    return false;
  }
}

export function saveAutoMaskPreference(on) {
  try {
    localStorage.setItem(AUTO_MASK_STORAGE_KEY, String(on));
  } catch (error) {
    console.warn("[maskViewPrefs] couldn't save the auto-mask choice", error);
  }
}

// Auto PHI masks can't work in Single, so choosing Single turns it off. This
// notes that it was on then, so choosing Multi again turns it back on.
const AUTO_MASK_WAITS_STORAGE_KEY = "mirabelle.mask.autoMaskWaitsForMulti";

export function readAutoMaskWaitsForMulti() {
  try {
    return localStorage.getItem(AUTO_MASK_WAITS_STORAGE_KEY) === "true";
  } catch (error) {
    console.warn("[maskViewPrefs] couldn't read the auto-mask wait", error);
    return false;
  }
}

export function saveAutoMaskWaitsForMulti(waits) {
  try {
    localStorage.setItem(AUTO_MASK_WAITS_STORAGE_KEY, String(waits));
  } catch (error) {
    console.warn("[maskViewPrefs] couldn't save the auto-mask wait", error);
  }
}

// Single: one selection, drawn by hand. Multi: every rectangle is a box of its
// own. Like the auto-mask choice, it's the curator's for every exam.
export const MASK_MODE = Object.freeze({ SINGLE: "single", MULTI: "multi" });

const MASK_MODE_STORAGE_KEY = "mirabelle.mask.mode";

/**
 * The mode the Mask page opens in. A curator who had Auto PHI masks on before
 * there was a mode was drawing several boxes, so they start in Multi.
 *
 * @returns {"single" | "multi"}
 */
export function readMaskModePreference() {
  try {
    const stored = localStorage.getItem(MASK_MODE_STORAGE_KEY);
    if (Object.values(MASK_MODE).includes(stored)) return stored;
  } catch (error) {
    console.warn("[maskViewPrefs] couldn't read the mask mode", error);
  }
  return readAutoMaskPreference() ? MASK_MODE.MULTI : MASK_MODE.SINGLE;
}

export function saveMaskModePreference(mode) {
  try {
    localStorage.setItem(MASK_MODE_STORAGE_KEY, mode);
  } catch (error) {
    console.warn("[maskViewPrefs] couldn't save the mask mode", error);
  }
}

/** Record the box appearance the curator chose for this exam. */
export function rememberMaskView(iec, view) {
  if (iec == null || !view) return;
  lastView = {
    opacity: view.opacity,
    visible: view.visible,
    prevOpacity: view.prevOpacity,
    prevVisible: view.prevVisible,
  };
  views.set(String(iec), lastView);
  saveTabMemory(LAST_VIEW_KEY, lastView);
}

/** The view last recorded on any exam, or null before the first. */
export function getLastMaskView() {
  return lastView;
}

/**
 * The appearance to show for this exam — both boxes, as one record: its own
 * remembered value if it has one, otherwise `fallback` — the curator's
 * defaults from Settings. A function is only called for an exam with no
 * remembered value.
 */
export function getMaskView(iec, fallback) {
  if (iec != null) {
    const stored = views.get(String(iec));
    if (stored) return stored;
  }
  return typeof fallback === "function" ? fallback() : fallback;
}

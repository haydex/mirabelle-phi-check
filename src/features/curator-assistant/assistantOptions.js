/**
 * How the floating assistant behaves, whichever look it has: where its small
 * buttons sit, what closes its conversation box, how it moves by itself, the
 * 3D plum's X-ray, how hard Aurora's drawing works the computer, and what
 * paints her. Kept for this browser in
 * localStorage["mirabelle.assistant.options"] (Settings › Assistant).
 */

import { useSyncExternalStore } from "react";

import { defaultChoice, readSavedChoice, saveChoice } from "@/lib/savedChoice";

export const ASSISTANT_OPTIONS_KEY = "mirabelle.assistant.options";

/** Where the small buttons (studio, reset, turn, hide, size) sit. */
export const BUTTON_PLACES = Object.freeze([
  Object.freeze({ value: "under", label: "Under it", icon: "more_horiz" }),
  Object.freeze({ value: "around", label: "Around it", icon: "crop_free" }),
]);

/**
 * How it moves by itself. Float is the gentle bob it always had; Levitate
 * rises higher and sinks back over its shadow; Paused never moves or turns by
 * itself (dragging and Turn still turn it).
 */
export const MOVEMENTS = Object.freeze([
  Object.freeze({ value: "float", label: "Float", icon: "air" }),
  Object.freeze({ value: "levitate", label: "Levitate", icon: "swap_vert" }),
  Object.freeze({ value: "paused", label: "Paused", icon: "pause" }),
]);

/**
 * The 3D plum seen through: its own gold skin, the skin gone see-through with
 * the stone showing inside, or the whole plum as an X-ray picture.
 */
export const XRAY_VIEWS = Object.freeze([
  Object.freeze({ value: "off", label: "Off", icon: "close" }),
  Object.freeze({ value: "inside", label: "See-through", icon: "opacity" }),
  Object.freeze({ value: "film", label: "X-ray", icon: "radiology" }),
]);

/**
 * How hard Aurora's drawing may work the computer. Full is her own drawing
 * at the screen's own frames (up to 60 a second), moving for as long as her
 * loop says. Light is for a slow computer: fewer layers and frames, and she
 * rests between her moves (aurora/auroraDrawing). Auto is Full until this
 * computer shows itself slow, then every other frame, then Light.
 */
export const DRAWINGS = Object.freeze([
  Object.freeze({ value: "auto", label: "Auto", icon: "auto_mode" }),
  Object.freeze({ value: "full", label: "Full", icon: "high_quality" }),
  Object.freeze({ value: "light", label: "Light", icon: "eco" }),
]);

/**
 * What paints Aurora. The graphics card takes her whole picture in a few
 * dozen draws. The 2D canvas is how she was painted until 2026-12-28: stroke
 * by stroke, some 2,000 a frame, which a computer with a slow canvas shows at
 * 20 frames a second. The graphics card stands back for the 2D canvas by
 * itself where there is none to use (aurora/auroraPainter).
 */
export const PAINTERS = Object.freeze([
  Object.freeze({
    value: "card",
    label: "Graphics card",
    icon: "developer_board",
  }),
  Object.freeze({ value: "canvas", label: "2D canvas", icon: "brush" }),
]);

const isOneOfValues = (choices) => (value) =>
  choices.some((choice) => choice.value === value);

// The curator's choices of 2026-12-14: the buttons in a row under the
// assistant, and the conversation box closing on a click outside it and on
// Escape anywhere on the page. Float and no X-ray are how it always was.
// Auto drawing: they asked on 2026-12-21 that Aurora be very light on the
// curators' low-spec computers, and Auto leaves a fast one as it was.
// The graphics card paints her: they asked on 2026-12-28 for 60 frames a
// second where the 2D canvas gave 22.
const DEFAULT_OPTIONS = Object.freeze({
  buttons: "under",
  closeOnOutsideClick: true,
  closeOnEscape: true,
  movement: "float",
  xray: "off",
  drawing: "auto",
  painter: "card",
});

const CHECKS = Object.freeze({
  buttons: isOneOfValues(BUTTON_PLACES),
  closeOnOutsideClick: (value) => typeof value === "boolean",
  closeOnEscape: (value) => typeof value === "boolean",
  movement: isOneOfValues(MOVEMENTS),
  xray: isOneOfValues(XRAY_VIEWS),
  drawing: isOneOfValues(DRAWINGS),
  painter: isOneOfValues(PAINTERS),
});

const isOptionsObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Every option, each from `stored` when usable, else its default. */
function cleanOptions(stored) {
  return Object.freeze(
    Object.fromEntries(
      Object.entries(DEFAULT_OPTIONS).map(([key, usual]) => [
        key,
        CHECKS[key](stored[key]) ? stored[key] : usual,
      ]),
    ),
  );
}

const listeners = new Set();
let current = null;

export function getAssistantOptions() {
  current ??= cleanOptions(
    readSavedChoice(ASSISTANT_OPTIONS_KEY, DEFAULT_OPTIONS, isOptionsObject),
  );
  return current;
}

/** Mirabelle's default options: the default setup's, else the built-in ones. */
export function defaultAssistantOptions() {
  return cleanOptions(
    defaultChoice(ASSISTANT_OPTIONS_KEY, DEFAULT_OPTIONS, isOptionsObject),
  );
}

/** Changes some of the options, e.g. `{ buttons: "around" }`. */
export function changeAssistantOptions(change) {
  for (const [key, value] of Object.entries(change)) {
    if (!(key in CHECKS)) {
      throw new RangeError(`The assistant has no option called ${key}`);
    }
    if (!CHECKS[key](value)) {
      throw new RangeError(`${String(value)} isn't a choice for ${key}`);
    }
  }
  current = Object.freeze({ ...getAssistantOptions(), ...change });
  saveChoice(ASSISTANT_OPTIONS_KEY, current);
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The assistant's options, kept up to date. */
export function useAssistantOptions() {
  return useSyncExternalStore(subscribe, getAssistantOptions);
}

/**
 * Which drawing the floating Aurora fruit gets: her full one, or the light
 * one for a slow computer (Settings › Assistant › Drawing).
 *
 * The light drawing paints fewer layers (DRAWINGS in auroraScene), at most
 * LIGHT_FPS frames a second, and rests between her moves: she holds still
 * until she is pointed at, and wakes by herself only to make an idle move.
 *
 * Auto starts on Full, unless Graphics quality is on Light, and times her
 * frames as she moves. Once they show that this computer paints her slowly,
 * it goes over to Light until the page is loaded again. It never goes back by
 * itself, so she can't flicker between the two.
 */

import { useSyncExternalStore } from "react";

import { getGraphicsLevel, subscribeGraphics } from "@/lib/graphicsQuality";

import { useAssistantOptions } from "../assistantOptions";

/** What the choice does, for the rows that offer it. */
export const DRAWING_HINT =
  "Light is for a slow computer: she is drawn with fewer layers and frames, and rests between her moves until you point at her.";

/** What `choice` (assistantOptions' DRAWINGS) is doing now, in a sentence. */
export function drawingNote(choice, auto) {
  if (choice === "full") return "Full is on, on any computer.";
  if (choice === "light") return "Light is on, on any computer.";
  return auto === "light"
    ? "Auto is on Light now: this computer draws her slowly, or Graphics quality is Light."
    : "Auto is on Full now, and goes over to Light if this computer draws her slowly.";
}

/** The most frames a second the light drawing paints. */
export const LIGHT_FPS = 20;

// A computer is slow when the middle one of SAMPLE_FRAMES full frames took
// longer than this to paint. A fast laptop paints one in 4 to 6 ms; at 10 ms
// and 30 frames a second she would hold a third of the page's own time.
const SLOW_FRAME_MS = 10;
const SAMPLE_FRAMES = 24;
// The first frames are slow on any computer: the painter is still being
// compiled by the browser.
const SKIPPED_FRAMES = 8;

let foundSlow = false;
let skipped = 0;
let times = [];
const listeners = new Set();

/**
 * Takes note of how long one moving frame of the full drawing took to paint,
 * for Auto.
 */
export function noteFullFrame(milliseconds) {
  if (foundSlow) return;
  if (skipped < SKIPPED_FRAMES) {
    skipped += 1;
    return;
  }
  times.push(milliseconds);
  if (times.length < SAMPLE_FRAMES) return;
  const middle = times.sort((a, b) => a - b)[SAMPLE_FRAMES >> 1];
  times = [];
  if (middle <= SLOW_FRAME_MS) return;
  foundSlow = true;
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  const unsubscribeGraphics = subscribeGraphics(listener);
  return () => {
    listeners.delete(listener);
    unsubscribeGraphics();
  };
}

const autoDrawing = () =>
  foundSlow || getGraphicsLevel() === "light" ? "light" : "full";

/** The drawing Auto is on now: "full" or "light", kept up to date. */
export function useAutoDrawing() {
  return useSyncExternalStore(subscribe, autoDrawing);
}

/** Whether the floating fruit gets the light drawing, kept up to date. */
export function useLightDrawing() {
  const { drawing } = useAssistantOptions();
  const auto = useAutoDrawing();
  return (drawing === "auto" ? auto : drawing) === "light";
}

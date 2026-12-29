/**
 * Which drawing the floating Aurora fruit gets, and how many frames a second:
 * her full one, or the light one for a slow computer (Settings › Assistant ›
 * Drawing).
 *
 * The full drawing follows the screen, up to FULL_FPS frames a second, as the
 * Studio's stage does. The light drawing paints fewer layers (DRAWINGS in
 * auroraScene), at most LIGHT_FPS frames a second, and rests between her
 * moves: she holds still until she is pointed at, and wakes by herself only
 * to make an idle move.
 *
 * Auto times her frames as she moves, and gives her what this computer can
 * paint without her taking its time from the viewers (the page's own when
 * the page draws her, a processor's when her worker does): every frame,
 * every other one (HALF_FPS), or the light drawing. The frames come back by
 * themselves when she is painted fast again. The light drawing stays until the
 * page is loaded again, so she can't flicker between the two drawings. Auto
 * also gives the light drawing when Graphics quality is set to Light, but no
 * longer on a computer that only looks small: her frames are the measure.
 *
 * Also which painter she gets (Settings › Assistant › Painter): the graphics
 * card's, or the 2D canvas when that is chosen or the card can't be used. And
 * whether the floating fruit may be drawn off the page's thread, which the
 * graphics card's painter is wherever the browser can (auroraRemote).
 */

import { useSyncExternalStore } from "react";

import { getGraphicsChoice, subscribeGraphics } from "@/lib/graphicsQuality";

import { getAssistantOptions, useAssistantOptions } from "../assistantOptions";

/** What the choice does, for the rows that offer it. */
export const DRAWING_HINT =
  "Full draws her as often as the screen shows a picture, up to 60 times a second. Light is for a slow computer: she is drawn with fewer layers and frames, and rests between her moves until you point at her.";

/**
 * What `choice` (assistantOptions' DRAWINGS) is doing now, in a sentence.
 * `auto` is what Auto is on: "full", "half" or "light".
 */
export function drawingNote(choice, auto) {
  if (choice === "full") return "Full is on, on any computer.";
  if (choice === "light") return "Light is on, on any computer.";
  if (auto === "light") {
    return "Auto is on Light now: this computer draws her slowly, or Graphics quality is set to Light.";
  }
  if (auto === "half") {
    return "Auto is on Full with every other frame now: this computer takes long over each one.";
  }
  return "Auto is on Full now, and gives her fewer frames or the light drawing if this computer draws her slowly.";
}

// The most frames a second the light drawing paints.
const LIGHT_FPS = 20;
// The most the full drawing paints: the screen's own frames on most screens.
// Until 2026-12-28 she kept to 30 on any computer, which the curator saw as a
// floating fruit slower than the Studio's.
const FULL_FPS = 60;
// What Auto gives a computer in between, and what the 2D canvas keeps to: the
// browser lays that painter's strokes down one by one, which is not timed.
const HALF_FPS = 30;

// How long a full frame may take to paint. Up to HALF_ABOVE_MS she gets every
// frame, which is at most half of the page's own time on a 60 Hz screen; a
// fast laptop takes 1 to 2 ms at her usual size (3 to 5 until 2026-12-28,
// when her drawing began to follow her size). Over it she gets every other
// frame, until a window of frames is under HALF_BELOW_MS again. Over
// SLOW_FRAME_MS she gets the light drawing: at 30 frames a second she would
// hold a third of the page's time.
const HALF_ABOVE_MS = 7.5;
const HALF_BELOW_MS = 6.5;
const SLOW_FRAME_MS = 10;
// Frames are timed in windows of WINDOW_FRAMES, and the computer is judged by
// the best of its last WINDOWS. A window is summed up by the time its fastest
// FAST_SHARE of frames kept to, not by its middle frame: a computer busy with
// a big exam makes most of her frames slower for as long as the exam loads,
// never faster, and that must not pass for a slow computer, least of all
// when what it earns her stays until the page is loaded again.
const WINDOW_FRAMES = 30;
const WINDOWS = 4;
const FAST_SHARE = 0.2;
// The first frames are slow on any computer: the painter is still being
// compiled by the browser.
const SKIPPED_FRAMES = 30;

let foundSlow = false;
let halfFrames = false;
let skipped = 0;
let times = [];
let windows = [];
const listeners = new Set();

/**
 * Sets what Auto gives her by `best`, the shortest time of the last windows,
 * `settled` once there are WINDOWS of them. Returns whether it changed.
 */
function judgeComputer(best, settled) {
  if (settled && best > SLOW_FRAME_MS) {
    foundSlow = true;
    return true;
  }
  const needsHalf = halfFrames
    ? best >= HALF_BELOW_MS
    : settled && best > HALF_ABOVE_MS;
  if (needsHalf === halfFrames) return false;
  halfFrames = needsHalf;
  return true;
}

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
  if (times.length < WINDOW_FRAMES) return;
  times.sort((a, b) => a - b);
  windows.push(times[Math.floor(WINDOW_FRAMES * FAST_SHARE)]);
  times = [];
  if (windows.length > WINDOWS) windows.shift();
  const changed = judgeComputer(
    Math.min(...windows),
    windows.length === WINDOWS,
  );
  if (changed) listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  const unsubscribeGraphics = subscribeGraphics(listener);
  return () => {
    listeners.delete(listener);
    unsubscribeGraphics();
  };
}

function autoDrawing() {
  if (foundSlow || getGraphicsChoice() === "light") return "light";
  return halfFrames ? "half" : "full";
}

/**
 * What Auto is on now, kept up to date: "full", "half" (the full drawing
 * with every other frame) or "light".
 */
export function useAutoDrawing() {
  return useSyncExternalStore(subscribe, autoDrawing);
}

/**
 * What the floating fruit gets now, kept up to date: "full", "half" (only
 * from Auto) or "light".
 */
export function useFloatingDrawing() {
  const { drawing } = useAssistantOptions();
  const auto = useAutoDrawing();
  return drawing === "auto" ? auto : drawing;
}

/**
 * The most frames a second the floating fruit paints now.
 *
 * @param {boolean} light - She has the light drawing.
 * @param {boolean} onCard - The graphics card paints her, not the 2D canvas.
 */
export function floatingMaxFps(light, onCard) {
  if (light) return LIGHT_FPS;
  if (!onCard) return HALF_FPS;
  const auto = getAssistantOptions().drawing === "auto";
  return auto && halfFrames ? HALF_FPS : FULL_FPS;
}

/** What the Painter choice does, for the rows that offer it. */
export const PAINTER_HINT =
  "The graphics card paints her whole picture in a few dozen draws, far faster on most computers. Choose the 2D canvas, her painter before, if she looks wrong or slower on this one: it keeps her to 30 frames a second on the page.";

let cardGone = false;

/**
 * Takes note that the graphics card can't paint her on this page: the browser
 * has none, has only a software one, or took its context back. The 2D canvas
 * paints her from then until the page is loaded again: a card that is short
 * of room is left to the viewers.
 */
export function noteCardGone() {
  if (cardGone) return;
  cardGone = true;
  listeners.forEach((listener) => listener());
}

const isCardGone = () => cardGone;

/** Whether the graphics card paints Aurora on this page, kept up to date. */
export function useCardPainter() {
  const { painter } = useAssistantOptions();
  const gone = useSyncExternalStore(subscribe, isCardGone);
  return painter === "card" && !gone;
}

let workerGone = false;

/**
 * Takes note that the floating fruit can't be drawn off the page's thread:
 * her worker broke or couldn't start. The page draws her from then until it
 * is loaded again.
 */
export function noteWorkerGone() {
  if (workerGone) return;
  workerGone = true;
  listeners.forEach((listener) => listener());
}

const isWorkerGone = () => workerGone;

/** Whether a worker may still draw the floating fruit, kept up to date. */
export function useWorkerAllowed() {
  return !useSyncExternalStore(subscribe, isWorkerGone);
}

/** What `choice` (assistantOptions' PAINTERS) is doing now, in a sentence. */
export function painterNote(choice, onCard) {
  if (choice === "canvas") return "The 2D canvas is on.";
  return onCard
    ? "The graphics card is on."
    : "The graphics card can't be used on this page now, so the 2D canvas paints her.";
}

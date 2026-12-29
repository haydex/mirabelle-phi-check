/**
 * How long the graphics card takes over one frame of the native 3D pane, as
 * the pane finds out while it draws (volumePane.js).
 *
 * Only a frame now and then is timed: one every two seconds while the view
 * is drawing. Where the browser has a clock on the graphics card (Chrome
 * does), the time comes a few frames later and costs nothing. Elsewhere the
 * page has to wait for the graphics card to finish the frame, which holds it
 * for as long as the frame takes, so a slow graphics card is timed less
 * often.
 *
 * Only frames drawn in full are timed. A view that moves may be drawn with
 * fewer pixels (movingSize.js), or as a light view with half the samples,
 * and such a frame's time says nothing of what the graphics card takes over
 * a frame of the pane.
 *
 * The times are kept here and not by the pane, which lasts only as long as
 * its exam is on screen. They are read out through paneSpeed.js.
 */

// The frame times remembered: a minute of a view that keeps moving.
const FRAMES_KEPT = 30;
// The least time between two timed frames.
const SAMPLE_GAP_MS = 2000;
// And the least in frames of that length: a frame of 200 ms is timed every
// ten seconds, so being timed never costs a slow graphics card more than a
// few hundredths of its time.
const SAMPLE_GAP_IN_FRAMES = 50;

// The frames timed last, oldest first.
const frames = [];
// When the next frame may be timed, on performance.now()'s clock.
let nextDue = 0;

/**
 * Whether the frame about to be drawn should be timed. Once it says yes, it
 * says no for the next while: how long that frame took is known only later.
 */
export function takeTurnToTime() {
  const now = performance.now();
  if (now < nextDue) return false;
  nextDue = now + SAMPLE_GAP_MS;
  return true;
}

/**
 * Note how long the graphics card took over one frame.
 *
 * @param {number} frameMs
 */
export function noteFrameTime(frameMs) {
  frames.push({ frameMs, at: Date.now() });
  if (frames.length > FRAMES_KEPT) frames.shift();
  nextDue =
    performance.now() + Math.max(SAMPLE_GAP_MS, frameMs * SAMPLE_GAP_IN_FRAMES);
}

/**
 * The frames timed last, oldest first.
 *
 * @returns {{ frameMs: number, at: number }[]} `at` is the time each was
 *   noted.
 */
export const recentFrameTimes = () => [...frames];

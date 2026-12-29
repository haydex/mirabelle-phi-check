/**
 * Counts how fast a picture is drawn, for the frame-rate labels on the app's
 * 3D pictures (components/FrameRateTag) and the Aurora Studio's readout
 * (StageFrameRate): frames a second, the time its script takes over one, and
 * the time the graphics card takes over it where that is known.
 */
import { EVENTS } from "@/engine/events";

// The speed is that of the last second of frames.
const COUNTED_MS = 1000;
// Fewer frames than this in the last second have no speed to speak of.
const FEWEST_FRAMES = 3;

/**
 * Counts a picture's frames. `note` takes each moving frame as it is drawn;
 * `read` gives the last second's `{ fps, work, card }`, or null when it stood
 * still. `card` is the graphics card's latest time over a frame, or null when
 * no frame came with one.
 */
export function createFrameCounter() {
  let frames = [];
  return {
    /**
     * @param {number} time - The frame's own time, in milliseconds.
     * @param {number} work - How long its script took over it.
     * @param {number | null} [card] - How long the graphics card took over a
     *   frame lately (auroraGl's cardTime).
     */
    note(time, work, card = null) {
      frames.push({ time, work, card });
      const oldest = time - COUNTED_MS;
      if (frames[0].time < oldest) {
        frames = frames.filter((frame) => frame.time >= oldest);
      }
    },
    read(now) {
      const counted = frames.filter((frame) => frame.time >= now - COUNTED_MS);
      if (counted.length < FEWEST_FRAMES) return null;
      const span = counted[counted.length - 1].time - counted[0].time;
      const work = counted.reduce((sum, frame) => sum + frame.work, 0);
      return {
        fps: Math.round(((counted.length - 1) * 1000) / span),
        work: work / counted.length,
        card: counted.findLast((frame) => frame.card !== null)?.card ?? null,
      };
    },
  };
}

/**
 * A counter for a picture that only says when it has drawn. `drawn` counts
 * the screen frame it is called in, once however often the picture drew in
 * it: a drag can draw at every move of the pointer, several to a frame.
 */
export function createDrawnCounter() {
  const counter = createFrameCounter();
  let last = null;
  return {
    drawn() {
      // The screen frame it is, by when it started.
      const frame = document.timeline.currentTime;
      if (frame === null || frame === last) return;
      last = frame;
      counter.note(frame, 0);
    },
    read: counter.read,
  };
}

/**
 * Counts on `counter` the frames a renderer draws in `element`. The Native
 * renderer's pane tells of each one on the element, and Cornerstone on an
 * element of its own inside it, in an event that doesn't rise: heard on its
 * way down, both are.
 *
 * @param {HTMLElement} element
 * @param {ReturnType<typeof createDrawnCounter>} counter
 * @returns {() => void} stops counting
 */
export function countDrawnIn(element, counter) {
  element.addEventListener(EVENTS.IMAGE_RENDERED, counter.drawn, true);
  return () =>
    element.removeEventListener(EVENTS.IMAGE_RENDERED, counter.drawn, true);
}

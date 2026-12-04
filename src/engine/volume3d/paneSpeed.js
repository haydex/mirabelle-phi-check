/**
 * How fast the native 3D pane is, for the Graphics tab of the header's Memory
 * panel (components/CacheSpeed) and the card under the Memory button
 * (components/CachePeek): how long the graphics card takes over a frame, how
 * long the last exams took to show their 3D picture and what had to be done
 * for it, and which graphics card the browser gives the pane.
 *
 * It is there so a slow 3D pane can be told apart from a slow download, on
 * the curator's own computer and exams, by numbers anyone can read out.
 * Numbers only: no exam is named here.
 */
import { nativePanes } from "../panes";
import { recentFrameTimes } from "./frameTimes";
import { graphicsCardName } from "./paneRenderers";
import { PANE_TYPE } from "./volumePane";

// How many showings are remembered.
const SHOWINGS_KEPT = 5;
// The last showings, newest first.
const showings = [];
let lastShowingId = 0;
// The frame time given is the middle one of this many of the latest, which
// one slow frame doesn't move.
const FRAMES_IN_TYPICAL = 5;

// The middle one of a few times, the lower of the two for an even count.
function middleOf(times) {
  const sorted = [...times].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

/**
 * Note that an exam's 3D picture has reached the screen (volumeFeed).
 *
 * @param {object} showing
 * @param {number} showing.readyMs From the pane being given the exam to its
 *   picture drawn by the graphics card, in milliseconds.
 * @param {number} showing.slices The exam's slices.
 * @param {number} showing.sentSlices Those sent to the graphics card for
 *   this picture: none when the exam's texture had been kept.
 * @param {number} showing.missingSlices Those not in memory yet when the
 *   picture showed: the exam was still downloading.
 * @param {number} showing.waitingSlices Those still not in the picture now.
 * @param {number | null} showing.loadedMs For an exam that was downloading:
 *   from the pane being given it to its last slice in the picture, or null
 *   until then.
 * @returns {(changes: object) => void} Changes what was noted, as the rest of
 *   a downloading exam arrives (`waitingSlices`, `loadedMs`), or when the
 *   curator leaves it before that (`left: true`). Does nothing once the
 *   showing is no longer among those remembered.
 */
export function recordShowing(showing) {
  lastShowingId += 1;
  const id = lastShowingId;
  showings.unshift({ ...showing, id, at: Date.now() });
  showings.length = Math.min(showings.length, SHOWINGS_KEPT);
  return (changes) => {
    const index = showings.findIndex((each) => each.id === id);
    if (index >= 0) showings[index] = { ...showings[index], ...changes };
  };
}

/**
 * The last showings, newest first, each as recordShowing was given it and
 * has been changed since, with `id` and with `at`, the time it was noted.
 */
export const recentShowings = () => [...showings];

/**
 * How long the graphics card takes over one frame of the 3D pane, from the
 * frames the pane timed as it drew them (frameTimes.js) and those Measure
 * timed.
 *
 * @returns {{ frameMs: number, at: number, frames: { frameMs: number, at: number }[] } | null}
 *   `frameMs` is the middle one of the latest few, `at` when the latest was
 *   timed, and `frames` every one remembered, oldest first. Null before any
 *   frame has been timed.
 */
export function frameSpeed() {
  const frames = recentFrameTimes();
  if (frames.length === 0) return null;
  const latest = frames.slice(-FRAMES_IN_TYPICAL);
  return {
    frameMs: middleOf(latest.map((frame) => frame.frameMs)),
    at: frames[frames.length - 1].at,
    frames,
  };
}

/**
 * How long the graphics card takes over one frame of the 3D pane on screen,
 * as it is now (volumePane's measureFrame). The page stands still while it
 * is measured: under half a second, unless one frame takes longer than that.
 * The time joins those frameSpeed gives.
 *
 * @returns {{ frameMs: number, frames: number } | null} null with no 3D
 *   picture on screen.
 */
export function measureFrame() {
  const pane = nativePanes().find((each) => each.type === PANE_TYPE);
  return pane?.measureFrame() ?? null;
}

/**
 * The graphics card's name as the browser gives it to the 3D pane, or null
 * before a 3D pane has been up.
 */
export const graphicsCard = () => graphicsCardName();

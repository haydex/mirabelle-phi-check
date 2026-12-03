/**
 * How fast the native 3D pane is, for the readout in the header's Memory
 * panel (components/CacheSpeed): how long the last exams took to show their
 * 3D picture and what had to be done for it, how long the graphics card
 * takes over one frame, and which graphics card the browser gives the pane.
 *
 * It is there so a slow 3D pane can be told apart from a slow download, on
 * the curator's own computer and exams, by numbers anyone can read out.
 * Numbers only: no exam is named here.
 */
import { nativePanes } from "../panes";
import { graphicsCardName } from "./paneRenderers";
import { PANE_TYPE } from "./volumePane";

// How many showings are remembered.
const SHOWINGS_KEPT = 5;
// The last showings, newest first.
const showings = [];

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
 */
export function recordShowing(showing) {
  showings.unshift({ ...showing, at: Date.now() });
  showings.length = Math.min(showings.length, SHOWINGS_KEPT);
}

/**
 * The last showings, newest first, each as recordShowing was given it with
 * `at`, the time it was noted.
 */
export const recentShowings = () => [...showings];

/**
 * How long the graphics card takes over one frame of the 3D pane on screen,
 * as it is now (volumePane's measureFrame). The page stands still while it
 * is measured: under half a second, unless one frame takes longer than that.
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

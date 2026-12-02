/**
 * Plays a stack pane through its slices, round and round: the slice
 * browser's cine player.
 *
 * A Cornerstone stack viewport is played by Cornerstone's own cine tool. One
 * of the Native renderer's panes is stepped from here, at the same pace.
 */
import { cornerstoneTools } from "@/engine/cornerstoneLink";
import { isNativePane } from "@/engine/panes";

const MS_PER_SECOND = 1000;

// One slice on, or back to the first from the last.
function stepRound(pane) {
  const last = pane.getNumberOfSlices() - 1;
  const at = pane.getTargetImageIdIndex();
  pane.scroll(at >= last ? -last : 1);
}

function playNativeClip(pane, framesPerSecond) {
  const timer = setInterval(
    () => stepRound(pane),
    MS_PER_SECOND / framesPerSecond,
  );
  return () => clearInterval(timer);
}

function playCornerstoneClip(viewport, framesPerSecond) {
  const { cine } = cornerstoneTools.utilities;
  cine.playClip(viewport.element, { framesPerSecond, loop: true });
  // The viewport id finds the clip even if the viewport was disabled first.
  return () => cine.stopClip(viewport.element, { viewportId: viewport.id });
}

/**
 * @param {object} viewport A stack pane of either engine.
 * @param {number} framesPerSecond
 * @returns {() => void} Stops the clip.
 */
export function playStackClip(viewport, framesPerSecond) {
  return isNativePane(viewport)
    ? playNativeClip(viewport, framesPerSecond)
    : playCornerstoneClip(viewport, framesPerSecond);
}

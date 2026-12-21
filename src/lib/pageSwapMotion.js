/**
 * Going from one exam page straight to another (Mask to Review, or back
 * through the history) builds the new page anew, and every entrance of the
 * motion layer (src/motion.css) would play again: the side panels slide in,
 * the review actions rise, the pressed pane buttons pop. Those are for a page
 * that opens, not for one that takes another's place, where they read as the
 * whole page jumping.
 *
 * So for a moment after such a swap, each entrance that starts is finished at
 * once, before it is drawn: the page shows where it already was. What appears
 * later, a PHI flag found or a panel brought back, moves as it always does.
 */

// The motion layer's keyframes all start with this.
const ENTRANCE = /^motion-/;
// A page that opens this soon after another left takes its place.
const SWAP_MS = 250;
// The new page's parts arrive over a few frames: the viewer and the side
// panels are moved into it by effects, and a moved node starts its
// animations again.
const HOLD_MS = 600;

let pageLeftAt = -Infinity;

/** An exam page is leaving. */
export function notePageLeft() {
  pageLeftAt = performance.now();
}

function finishEntrances() {
  for (const animation of document.getAnimations()) {
    if (
      animation instanceof CSSAnimation &&
      ENTRANCE.test(animation.animationName) &&
      animation.playState !== "finished" &&
      animation.effect?.getTiming().iterations !== Infinity
    ) {
      animation.finish();
    }
  }
}

/**
 * An exam page has opened. Called before the browser draws it (a layout
 * effect), so its first frame already has everything in place.
 */
export function holdEntrancesIfSwapped() {
  const now = performance.now();
  if (now - pageLeftAt > SWAP_MS) return;
  const until = now + HOLD_MS;
  finishEntrances();
  const nextFrame = () => {
    finishEntrances();
    if (performance.now() < until) requestAnimationFrame(nextFrame);
  };
  requestAnimationFrame(nextFrame);
}

/**
 * Movement that goes on between input events, on every frame the screen shows.
 *
 * A view that moves only when an event comes stands still until the next one.
 * A wheel turned ten clicks a second then moves it ten times a second, and a
 * slow or unsteady drag leaves frames with nothing new in them, which looks
 * like slow drawing. Here an event adds to a distance still to go, and each
 * screen frame covers a share of what is left. The view trails the hand by
 * `settleMs` in return, and comes to rest just after it.
 */

// The share of the first frame, which has no frame before it to time from.
const FIRST_STEP_MS = 16;

/**
 * @param {object} options
 * @param {number} options.settleMs How far the movement trails the hand.
 * @param {number} options.smallest With less than this left to go, the rest is
 *   covered in one step and the movement ends.
 * @param {(part: number[]) => void} options.move Moves the view this much
 *   further. Called once a screen frame.
 * @returns {{ add: (distance: number[]) => void, finish: () => void,
 *   stop: () => void }} `add` puts more distance to go, one number for each
 *   direction. `finish` covers what is left at once, and `stop` drops it.
 */
export function createGlide({ settleMs, smallest, move }) {
  // Null at rest.
  let left = null;
  let frame = 0;
  let lastTime = null;

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    lastTime = null;
    left = null;
  }

  function finish() {
    const rest = left;
    stop();
    if (rest) move(rest);
  }

  function step(time) {
    if (left.every((distance) => Math.abs(distance) < smallest)) {
      finish();
      return;
    }
    const elapsed = lastTime === null ? FIRST_STEP_MS : time - lastTime;
    lastTime = time;
    const share = 1 - Math.exp(-elapsed / settleMs);
    const part = left.map((distance) => distance * share);
    left = left.map((distance, i) => distance - part[i]);
    frame = requestAnimationFrame(step);
    move(part);
  }

  function add(distance) {
    left = left ? left.map((value, i) => value + distance[i]) : [...distance];
    if (!frame) frame = requestAnimationFrame(step);
  }

  return { add, finish, stop };
}

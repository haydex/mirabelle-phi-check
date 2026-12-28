/**
 * Draws an Aurora scene frame by frame while it runs, and once on request
 * while it rests. Between those it asks the browser for no frames at all, so a
 * resting fruit costs nothing.
 *
 * @param {object} options
 * @param {object} options.scene - From createAuroraScene.
 * @param {() => void} options.draw - Paints the scene as it now stands.
 * @param {number | (() => number)} [options.maxFps] - At most this many
 *   frames a second while running; 0 for the screen's own rate. A function
 *   is asked again each frame.
 * @param {(time: number, work: number) => void} [options.onFrame] - Told of
 *   each frame drawn while running: the frame's own time, and how many
 *   milliseconds its working out and painting took.
 */
export function createAuroraLoop({ scene, draw, maxFps = 0, onFrame }) {
  let handle = 0;
  let lastTime = 0;
  let lastDrawn = 0;
  let running = false;
  let dirty = true;
  let alive = true;

  function schedule() {
    if (!handle && alive) handle = requestAnimationFrame(tick);
  }

  function tick(now) {
    handle = 0;
    if (!alive || (!running && !dirty)) return;
    const fps = typeof maxFps === "function" ? maxFps() : maxFps;
    const frameGap = fps ? 1000 / fps - 1 : 0;
    if (running && lastDrawn && now - lastDrawn < frameGap) {
      schedule();
      return;
    }
    // The first frame after a rest starts the clock again from here.
    const seconds = lastTime ? Math.min(0.12, (now - lastTime) / 1000) : 0;
    lastTime = running ? now : 0;
    lastDrawn = now;
    const started = onFrame && running ? performance.now() : 0;
    if (running) {
      scene.advance(seconds);
      scene.pose(seconds);
    } else {
      scene.pose(0);
    }
    draw();
    dirty = false;
    if (started) onFrame(now, performance.now() - started);
    if (running) schedule();
  }

  return {
    /** Runs the clock on, or rests on the frame shown. */
    setRunning(isRunning) {
      if (isRunning === running) return;
      running = isRunning;
      lastTime = 0;
      schedule();
    },
    /** Draws again on the next frame, running or not. */
    invalidate() {
      dirty = true;
      schedule();
    },
    stop() {
      alive = false;
      cancelAnimationFrame(handle);
      handle = 0;
    },
  };
}

/** True under the app's Reduced motion setting (motion.css sets the scale). */
export function motionIsReduced() {
  const scale = getComputedStyle(document.documentElement)
    .getPropertyValue("--motion-scale")
    .trim();
  return scale === "0";
}

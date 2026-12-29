/**
 * Draws an Aurora scene frame by frame while it runs, and once on request
 * while it rests. Between those it asks the browser for no frames at all, so a
 * resting fruit costs nothing.
 *
 * @param {object} options
 * @param {object} options.scene - From createAuroraScene.
 * @param {() => void} options.draw - Paints the scene as it now stands.
 * @param {number | (() => number)} [options.maxFps] - About this many
 *   frames a second at most while running, as every one, every second or
 *   every third of the screen's own frames; 0 for all of them. A function is
 *   asked again each frame.
 * @param {(time: number, work: number) => void} [options.onFrame] - Told of
 *   each frame drawn while running: the frame's own time, and how many
 *   milliseconds its working out and painting took.
 */
// The screen's own time between two frames is taken to be within these.
const SHORTEST_SCREEN_GAP = 3;
const LONGEST_SCREEN_GAP = 100;
// It is the middle one of this many of the latest. Frames don't come evenly
// (a busy page, a screen in a virtual machine): one comes late, and the next
// then soon after it. The middle one is neither. (The shortest lately, as it
// was until 2026-12-28, took a 60 Hz screen for a faster one after every late
// frame and skipped frames for seconds: 44 to 50 a second, not 60.)
const GAPS_KEPT = 15;
// A screen whose frames fit one and a half times in the gap asked for (90 Hz,
// asked for 60 a second) gives every second frame, not every one: the count
// of screen frames is rounded with this much added.
const TOWARDS_FEWER_FRAMES = 0.05;

export function createAuroraLoop({ scene, draw, maxFps = 0, onFrame }) {
  let handle = 0;
  let lastTime = 0;
  let lastDrawn = 0;
  let lastTick = 0;
  let screenGap = 1000 / 60;
  // The latest gaps between the screen's frames, and room to sort them in.
  const gaps = new Float64Array(GAPS_KEPT).fill(screenGap);
  const inOrder = new Float64Array(GAPS_KEPT);
  let gapsNoted = 0;
  // The screen's frames since the last one drawn.
  let framesWaited = 0;
  let running = false;
  let dirty = true;
  let alive = true;

  function schedule() {
    if (!handle && alive) handle = requestAnimationFrame(tick);
  }

  /** The screen's own time between two frames: the middle one lately. */
  function noteScreenGap(now) {
    const gap = now - lastTick;
    lastTick = now;
    if (gap < SHORTEST_SCREEN_GAP || gap > LONGEST_SCREEN_GAP) return;
    gaps[gapsNoted % GAPS_KEPT] = gap;
    gapsNoted += 1;
    inOrder.set(gaps);
    inOrder.sort();
    screenGap = inOrder[GAPS_KEPT >> 1];
  }

  /**
   * Whether the screen's frame now is one of hers, for `fps` frames a second:
   * every one of the screen's, every second or every third, by count, so a
   * frame that comes early or late is still the one it is. A frame is hers
   * sooner when the time alone says so: frames went missing on the way. (Half
   * a screen frame short of the whole time, or a frame a hair early would
   * wait for the one after.)
   */
  function isDue(now, fps) {
    const asked = 1000 / fps / screenGap + TOWARDS_FEWER_FRAMES;
    const every = Math.max(1, Math.round(asked));
    return (
      framesWaited >= every || now - lastDrawn >= (every - 0.5) * screenGap
    );
  }

  function tick(now) {
    handle = 0;
    if (!alive || (!running && !dirty)) return;
    noteScreenGap(now);
    framesWaited += 1;
    const fps = typeof maxFps === "function" ? maxFps() : maxFps;
    if (running && lastDrawn && fps && !isDue(now, fps)) {
      schedule();
      return;
    }
    // The first frame after a rest starts the clock again from here.
    const seconds = lastTime ? Math.min(0.12, (now - lastTime) / 1000) : 0;
    lastTime = running ? now : 0;
    lastDrawn = now;
    framesWaited = 0;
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

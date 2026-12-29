/**
 * The floating Aurora fruit drawn off the page's thread (aurora.worker.js):
 * what stands in on the page for her scene and her frame loop.
 *
 * On the page's own thread she takes a third of its time at 60 frames a
 * second on a middling computer, stutters whenever the page is busy with an
 * exam, and slows its scrolling. In a worker she does neither: the page only
 * hears what each frame showed, to place her symbol and her backdrop.
 */

/** Whether this browser can hand a canvas to a worker to draw on. */
export function canDrawRemotely() {
  return (
    typeof Worker === "function" &&
    typeof OffscreenCanvas === "function" &&
    typeof HTMLCanvasElement.prototype.transferControlToOffscreen === "function"
  );
}

// What the page asks of the scene, passed on to the worker as it is.
const SCENE_CALLS = Object.freeze([
  "setAwake",
  "rotateBy",
  "dragBy",
  "glide",
  "spin",
  "stop",
  "hold",
  "resetView",
  "pulse",
]);

/**
 * Starts a worker that draws the fruit on `canvas`, which must have given no
 * context yet and is the worker's from then on.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} options
 * @param {object} options.look - The look to start with.
 * @param {string} options.detail - As createAuroraScene's.
 * @param {boolean} options.idles - As createAuroraScene's.
 * @param {() => object} options.view - What a frame is drawn to now:
 *   `{ pixels, unit, ratio, side, lift, light }`. Asked at every `invalidate`.
 * @param {() => void} options.onReady - She can be drawn.
 * @param {(frame: object) => void} options.onFrame - After each frame drawn:
 *   `{ motion, symbol, body, paint, card }`, with `time` (on the page's clock)
 *   and `work` when she was moving.
 * @param {() => void} options.onIdled - An idle move asked for began.
 * @param {(why: "card" | "worker") => void} options.onGone - She can't be
 *   drawn here any more: the graphics card is gone, or the worker broke.
 * @returns {{ scene: object, loop: object } | null} Stand-ins for the scene
 *   (the calls the floating fruit makes) and the loop (`setRunning`,
 *   `invalidate`, `setPace`, `stop`), or null when the worker can't start.
 */
export function createRemoteFruit(
  canvas,
  { look, detail, idles, view, onReady, onFrame, onIdled, onGone },
) {
  let worker;
  try {
    const offscreen = canvas.transferControlToOffscreen();
    worker = new Worker(new URL("./aurora.worker.js", import.meta.url));
    worker.postMessage(
      { type: "start", canvas: offscreen, look, detail, idles },
      [offscreen],
    );
  } catch (error) {
    console.warn("[assistant] no worker to draw Aurora in:", error?.name);
    worker?.terminate();
    return null;
  }

  let alive = true;
  // The worker's clock starts later than the page's, by this much.
  let clockShift = 0;
  const send = (message) => {
    if (alive) worker.postMessage(message);
  };
  const stop = () => {
    alive = false;
    worker.terminate();
  };
  const breakDown = () => {
    if (!alive) return;
    stop();
    onGone("worker");
  };

  const answers = {
    ready({ timeOrigin }) {
      clockShift = timeOrigin - performance.timeOrigin;
      onReady();
    },
    frame(frame) {
      onFrame(
        frame.time === undefined
          ? frame
          : { ...frame, time: frame.time + clockShift },
      );
    },
    idled: () => onIdled(),
    gone({ why }) {
      stop();
      onGone(why);
    },
  };
  worker.onmessage = ({ data }) => {
    if (alive) answers[data.type]?.(data);
  };
  worker.onerror = (event) => {
    // Handled here: it must not reach the page as an error of its own.
    event.preventDefault();
    console.warn("[assistant] Aurora's worker broke:", event.message);
    breakDown();
  };
  worker.onmessageerror = breakDown;

  const scene = {
    /** Tells the floating fruit that her frames are drawn elsewhere. */
    remote: true,
    setLook: (next) => send({ type: "look", look: next }),
    /** Answered later, through `onIdled`: never true at once. */
    idleNow() {
      send({ type: "idle" });
      return false;
    },
  };
  for (const method of SCENE_CALLS) {
    scene[method] = (...args) => send({ type: "call", method, args });
  }

  const loop = {
    setRunning: (running) => send({ type: "running", running }),
    /** Draws again on her next frame, to what `view` now says. */
    invalidate: () => send({ type: "draw", ...view() }),
    /** At most `maxFps` frames a second; 0 for every frame of the screen. */
    setPace: (maxFps) => send({ type: "pace", maxFps }),
    stop,
  };
  return { scene, loop };
}

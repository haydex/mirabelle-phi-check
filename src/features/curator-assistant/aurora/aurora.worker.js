/**
 * Draws the floating Aurora fruit off the page's thread: her scene, her frame
 * loop and the graphics card's painter live here, on a canvas the page handed
 * over (auroraRemote.js). She then moves evenly while the page is busy with an
 * exam, and takes none of the time the page needs to scroll or draw.
 *
 * The page sends:
 *   { type: "start", canvas, look, detail, idles }
 *   { type: "draw", pixels, unit, ratio, side, lift, light }  what a frame is
 *     drawn to from now on, and one frame drawn so
 *   { type: "look", look }
 *   { type: "pace", maxFps }       0 for every frame of the screen
 *   { type: "running", running }
 *   { type: "call", method, args } one of the scene's SCENE_CALLS
 *   { type: "idle" }               an idle move now, if she may
 * and is sent:
 *   { type: "ready", timeOrigin }
 *   { type: "frame", motion, symbol, body, paint, card } after every frame
 *     drawn, with `time` (on this thread's clock) and `work` when she was
 *     moving; `card` is the graphics card's time over a frame lately, or null
 *   { type: "idled" }              the idle move asked for began
 *   { type: "gone", why }          "card": no graphics card to draw with, or
 *     it took its context back; "worker": this thread can't pace frames
 */
import { createGlCanvas } from "./auroraGl";
import { createAuroraLoop } from "./auroraLoop";
import { createAuroraScene } from "./auroraScene";

// What the page may have the scene do.
const SCENE_CALLS = new Set([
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

let canvas = null;
let painter = null;
let scene = null;
let loop = null;
let view = null;
let maxFps = 0;
let running = false;
let drawn = null;

function gone(why) {
  loop?.stop();
  loop = null;
  self.postMessage({ type: "gone", why });
}

function draw() {
  if (!view || painter.lost) return;
  const { pixels, unit, ratio, side, lift, light } = view;
  if (canvas.width !== pixels) {
    canvas.width = pixels;
    canvas.height = pixels;
  }
  const started = performance.now();
  scene.paint(painter, {
    unit,
    ratio,
    glassPixels: scene.glassPixelsFor(unit, ratio),
    lift,
    backdrop: false,
    light,
  });
  drawn = {
    type: "frame",
    paint: performance.now() - started,
    card: painter.cardTime,
    motion: scene.motion,
    symbol: scene.symbolPlacement(side, side, unit, lift),
    body: scene.bodyPlacement(side, side, unit, lift),
  };
  // The loop tells of a moving frame itself, with its time (tellMovingFrame).
  if (!running) self.postMessage(drawn);
}

function tellMovingFrame(time, work) {
  self.postMessage({ ...drawn, time, work });
}

function start({ canvas: given, look, detail, idles }) {
  if (typeof self.requestAnimationFrame !== "function") {
    gone("worker");
    return;
  }
  canvas = given;
  painter = createGlCanvas(canvas, { onLost: () => gone("card") });
  if (!painter) {
    gone("card");
    return;
  }
  scene = createAuroraScene({ look, detail, idles });
  scene.restart();
  loop = createAuroraLoop({
    scene,
    draw,
    maxFps: () => maxFps,
    onFrame: tellMovingFrame,
  });
  self.postMessage({ type: "ready", timeOrigin: performance.timeOrigin });
}

const HANDLERS = {
  draw({ pixels, unit, ratio, side, lift, light }) {
    view = { pixels, unit, ratio, side, lift, light };
    loop.invalidate();
  },
  look({ look }) {
    scene.setLook(look);
  },
  pace({ maxFps: fps }) {
    maxFps = fps;
  },
  running({ running: isRunning }) {
    running = isRunning;
    loop.setRunning(isRunning);
  },
  call({ method, args }) {
    if (SCENE_CALLS.has(method)) scene[method](...args);
  },
  idle() {
    if (scene.idleNow()) self.postMessage({ type: "idled" });
  },
};

self.onmessage = ({ data }) => {
  if (data.type === "start") start(data);
  // Nothing more for a fruit that could not start, or whose card is gone.
  else if (loop) HANDLERS[data.type]?.(data);
};

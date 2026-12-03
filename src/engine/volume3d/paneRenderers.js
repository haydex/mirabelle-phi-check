/**
 * The native 3D pane's renderer and canvas, which outlive the pane.
 *
 * A pane lasts as long as its exam is on screen: Next and Previous take it
 * down and put up another. Its renderer holds the exam's volume as a texture
 * on the graphics card, and a new renderer for every pane meant sending the
 * whole volume again on every return to an exam, with the 3D pane empty
 * meanwhile (a quarter of a second for a 512 x 512 x 600 CT, and longer as
 * exams get larger). Cornerstone's 3D viewport has no such wait: it keeps
 * each cached volume's texture.
 *
 * So the renderer is handed from each pane to the next, canvas and all, and
 * it keeps the texture of every exam that is still in memory. Back on such an
 * exam there is nothing to send, and its 3D picture is there at once.
 *
 * A kept texture is as large as its exam's slices. It counts against the
 * memory limit (lib/examMemory), and it is the first thing to go when the
 * limit is reached (utilities.js): without its texture an exam comes back a
 * moment slower, without its slices it has to be downloaded again. It also
 * goes with its exam.
 */
import { EVENTS, nativeEventTarget } from "../events";
import { createVolumeRenderer } from "./volumeRenderer";

// Every renderer there is: each pane's, and the one waiting for a pane.
const renderers = new Set();
// The renderer and canvas the last pane left, for the next pane.
let waiting = null;

function retire(renderer) {
  renderers.delete(renderer);
  renderer.dispose();
}

/**
 * A renderer and its canvas for a new pane: the ones the last pane left, with
 * the volumes kept in them, or new ones.
 *
 * @param {object} [options]
 * @param {() => void} [options.onRestored] As for createVolumeRenderer.
 * @returns {{ canvas: HTMLCanvasElement, renderer: object }}
 * @throws {NativeRendererError} when the browser can't give a WebGL 2 context.
 */
export function takeRenderer(options) {
  const left = waiting;
  waiting = null;
  if (left && !left.renderer.isLost()) {
    left.renderer.adopt(options);
    return left;
  }
  // The browser took its context while it waited: nothing in it is left.
  if (left) retire(left.renderer);
  const canvas = document.createElement("canvas");
  const renderer = createVolumeRenderer(canvas, options);
  renderers.add(renderer);
  return { canvas, renderer };
}

/**
 * A pane is done with its renderer. One is kept for the next pane. Where two
 * 3D panes were on the page at once, the second one's is given back to the
 * browser, which allows only so many.
 *
 * @param {{ canvas: HTMLCanvasElement, renderer: object }} held What
 *   takeRenderer gave.
 */
export function leaveRenderer(held) {
  if (waiting) {
    retire(held.renderer);
    return;
  }
  held.renderer.park();
  waiting = held;
}

/**
 * Bytes of every volume texture on the graphics card: the 3D pane's, and
 * those kept for exams that aren't on screen.
 */
export function volumeTextureBytes() {
  let bytes = 0;
  renderers.forEach((renderer) => {
    bytes += renderer.volumeBytes();
  });
  return bytes;
}

/**
 * Bytes of the texture kept for one exam, on screen or not.
 *
 * @param {object} volume The engine's volume.
 */
export function volumeTextureBytesOf(volume) {
  let bytes = 0;
  renderers.forEach((renderer) => {
    bytes += renderer.volumeBytesOf(volume);
  });
  return bytes;
}

/**
 * Stop keeping an exam's texture. The exam on screen's is freed when another
 * exam takes its place in the pane, the others at once.
 *
 * @param {object} volume The engine's volume.
 * @returns {boolean} Whether memory was freed.
 */
export function forgetVolumeTexture(volume) {
  let freed = false;
  renderers.forEach((renderer) => {
    freed = renderer.forgetVolume(volume) || freed;
  });
  return freed;
}

/**
 * The graphics card's name as the browser gives it to the 3D pane, or null
 * before any 3D pane has been up (or where the browser doesn't say).
 */
export function graphicsCardName() {
  for (const renderer of renderers) {
    if (renderer.graphicsCard) return renderer.graphicsCard;
  }
  return null;
}

// An exam that leaves memory takes its texture with it.
nativeEventTarget.addEventListener(
  EVENTS.VOLUME_CACHE_VOLUME_REMOVED,
  (event) => forgetVolumeTexture(event.detail.volume),
);

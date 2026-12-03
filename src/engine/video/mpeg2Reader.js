/**
 * Reads an MPEG-2 video's pictures, each as it is asked for, as plain red,
 * green and blue. No browser decodes MPEG-2, so a worker does it with
 * FFmpeg's decoder (mpeg2.worker.js), which is fetched when the first
 * picture is asked for.
 *
 * The worker keeps a copy of the video and reads it through once before it
 * gives a picture, so it isn't let go after each picture: it goes once
 * nothing has been asked of it for a while, and the next request starts
 * another.
 */
import { VideoNotDecodedError } from "./videoReader";
import { VideoLayoutError } from "./videoStream";

const LET_GO_AFTER_MS = 15_000;

/** Whether this browser can run the MPEG-2 decoder. */
export const canDecodeMpeg2 = () =>
  typeof globalThis.Worker === "function" &&
  typeof globalThis.WebAssembly === "object";

// What a video the worker couldn't open is refused as: its wrapping, or the
// decoder itself.
const errorOfFailure = (failure) =>
  failure === "layout" ? new VideoLayoutError() : new VideoNotDecodedError();

/**
 * @param {Uint8Array} bytes The whole video, in whichever wrapping.
 * @param {{ width: number, height: number }} size The size its pictures
 *   have to come out at.
 * @param {object} [options]
 * @param {(frames: number) => void} [options.onCounted] Told how many
 *   pictures the video holds, once a worker has read it through.
 * @returns {{
 *   readFrame: (index: number, signal?: AbortSignal) => Promise<Uint8Array>
 * }}
 */
export function createMpeg2Reader(bytes, { width, height }, options = {}) {
  let worker = null;
  let isOpened = false;
  let isCounted = false;
  // Why the video can't be read at all, once that is known: asking again
  // would only fail the same way.
  let failure = null;
  let letGoTimer = 0;
  let lastId = 0;
  // Who waits for which picture, by the number their request went out
  // under, and the requests held back until the worker has opened the video.
  const askers = new Map();
  const heldBack = [];

  function letWorkerGo() {
    clearTimeout(letGoTimer);
    worker?.terminate();
    worker = null;
    isOpened = false;
    heldBack.length = 0;
  }

  function failEveryone(error) {
    const waiting = [...askers.values()];
    askers.clear();
    waiting.forEach((asker) => asker.reject(error));
  }

  // The video can't be read: whoever waits is told why, and so is whoever
  // asks later.
  function giveUp(reason) {
    failure = reason;
    letWorkerGo();
    failEveryone(errorOfFailure(reason));
  }

  function letGoWhenIdle() {
    clearTimeout(letGoTimer);
    if (askers.size > 0) return;
    letGoTimer = setTimeout(letWorkerGo, LET_GO_AFTER_MS);
  }

  function onOpened(frames) {
    isOpened = true;
    if (!isCounted) options.onCounted?.(frames);
    isCounted = true;
    heldBack.splice(0).forEach((request) => worker.postMessage(request));
  }

  function onAnswer({ id, rgb }) {
    const asker = askers.get(id);
    if (!asker) return;
    askers.delete(id);
    if (rgb) asker.resolve(new Uint8Array(rgb));
    else asker.reject(new VideoNotDecodedError());
    letGoWhenIdle();
  }

  function onMessage({ data }) {
    if (data.opened) onOpened(data.opened.frames);
    else if (data.failed && data.id === undefined) giveUp(data.failed);
    else onAnswer(data);
  }

  function startWorker() {
    worker = new Worker(new URL("./mpeg2.worker.js", import.meta.url));
    worker.onmessage = onMessage;
    worker.onerror = (event) => {
      // Handled here: it must not reach the page as an error of its own.
      event.preventDefault();
      giveUp("decoder");
    };
    worker.onmessageerror = () => giveUp("decoder");
    // The video goes to the worker as a copy of its own, so the file it
    // came from keeps its own.
    const video = bytes.slice().buffer;
    worker.postMessage({ open: { video, width, height } }, [video]);
  }

  function send(request) {
    if (!worker) startWorker();
    if (isOpened) worker.postMessage(request);
    else heldBack.push(request);
  }

  // A request given up before the worker was sent it never is; one it has
  // is taken back, so it doesn't decode a picture nobody wants.
  function takeBack(id) {
    const held = heldBack.findIndex((request) => request.id === id);
    if (held >= 0) heldBack.splice(held, 1);
    else if (isOpened) worker?.postMessage({ forget: id });
  }

  /**
   * @param {number} index The picture, in the order they are shown, from 0.
   * @param {AbortSignal} [signal] Stops waiting for it.
   * @returns {Promise<Uint8Array>} Red, green and blue for each pixel.
   * @throws {VideoNotDecodedError} for a picture the decoder couldn't give.
   * @throws {VideoLayoutError} for a video FFmpeg finds no MPEG-2 in.
   */
  function readFrame(index, signal) {
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (failure) return Promise.reject(errorOfFailure(failure));
    return new Promise((resolve, reject) => {
      lastId += 1;
      const id = lastId;
      const stopListening = () => signal?.removeEventListener("abort", onAbort);
      function onAbort() {
        askers.delete(id);
        takeBack(id);
        letGoWhenIdle();
        reject(signal.reason);
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      askers.set(id, {
        resolve: (rgb) => {
          stopListening();
          resolve(rgb);
        },
        reject: (error) => {
          stopListening();
          reject(error);
        },
      });
      clearTimeout(letGoTimer);
      send({ read: index, id });
    });
  }

  return { readFrame };
}

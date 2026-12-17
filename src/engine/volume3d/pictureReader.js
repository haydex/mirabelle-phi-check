/**
 * Reads a copy of the native 3D pane's picture (volumeRenderer's drawCopy) off
 * the page's own thread.
 *
 * The pixels are on the graphics card, and fetching them waits until it has
 * finished everything it was sent. On the page that is 30 to 200 ms in which
 * nothing moves: a stumble every couple of seconds in a view that is being
 * turned, as that is how often the PHI check reads it.
 */
import { describeError } from "@/lib/describeError";

let worker = null;
// This browser can't, or it went wrong once: the page reads its own then.
let cannotRead = typeof VideoFrame !== "function";
let lastId = 0;
// What is waiting for each copy's pixels.
const waiting = new Map();

function giveUp(error) {
  console.warn("[pictureReader] can't read copies here:", describeError(error));
  cannotRead = true;
  waiting.forEach((resolve) => resolve(null));
  waiting.clear();
}

function startWorker() {
  const started = new Worker(
    new URL("./pictureReader.worker.js", import.meta.url),
  );
  started.onmessage = ({ data: { id, picture, error } }) => {
    if (error) giveUp(error);
    waiting.get(id)?.(picture);
    waiting.delete(id);
  };
  started.onerror = giveUp;
  return started;
}

/** Whether copies can be read here, as far as is known. */
export const canReadCopies = () => !cannotRead;

/**
 * A copy's pixels, as rows from the top. The copy is closed once it is read.
 *
 * @param {VideoFrame} copy Handed over, so don't use it after.
 * @returns {Promise<{ data: Uint8ClampedArray, width: number, height: number } | null>}
 *   null when it can't be read here. canReadCopies says so from then on.
 */
export function pixelsOfCopy(copy) {
  lastId += 1;
  const id = lastId;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    try {
      worker ??= startWorker();
      worker.postMessage({ id, copy }, [copy]);
    } catch (error) {
      copy.close();
      giveUp(error);
    }
  });
}

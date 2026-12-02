/**
 * Hands compressed frames to a few workers that decode them
 * (frameDecoder.worker.js), so decoding never holds the page up.
 *
 * The workers are started when the first compressed frame comes, as many
 * as there is work for up to MOST_WORKERS, and let go again once nothing
 * has been asked of them for a while.
 */

// Enough to keep up with the files a browser downloads at a time, while
// leaving the page and the graphics card's thread their share.
const MOST_WORKERS = Math.max(
  1,
  Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1),
);
const LET_GO_AFTER_MS = 60_000;

/** A frame the decoders couldn't read. Carries nothing of the frame. */
export class FrameNotDecodedError extends Error {
  constructor() {
    super("The frame wasn't decoded");
    this.name = "FrameNotDecodedError";
  }
}

// Each worker and the job it is on, the jobs waiting for one, and the timer
// that lets idle workers go.
const workers = [];
const waiting = [];
let lastJobId = 0;
let letGoTimer = 0;

function stopWorker(entry) {
  entry.worker.terminate();
  const index = workers.indexOf(entry);
  if (index !== -1) workers.splice(index, 1);
}

function letIdleWorkersGo() {
  clearTimeout(letGoTimer);
  letGoTimer = setTimeout(() => {
    const isIdle = waiting.length === 0 && workers.every((entry) => !entry.job);
    if (isIdle) [...workers].forEach(stopWorker);
  }, LET_GO_AFTER_MS);
}

function finish(entry, answer) {
  const { job } = entry;
  entry.job = null;
  if (job && answer.id === job.id) {
    if (answer.failed) job.reject(new FrameNotDecodedError());
    else job.resolve({ bytes: answer.decoded, facts: answer.facts });
  }
  giveOutWork();
}

// A worker that broke takes its job with it, and is replaced by the next
// job that needs one.
function giveUpOn(entry) {
  const { job } = entry;
  entry.job = null;
  stopWorker(entry);
  job?.reject(new FrameNotDecodedError());
  giveOutWork();
}

function startWorker() {
  const worker = new Worker(
    new URL("./frameDecoder.worker.js", import.meta.url),
  );
  const entry = { worker, job: null };
  worker.onmessage = ({ data }) => finish(entry, data);
  worker.onerror = (event) => {
    // Handled here: it must not reach the page as an error of its own.
    event.preventDefault();
    giveUpOn(entry);
  };
  worker.onmessageerror = () => giveUpOn(entry);
  workers.push(entry);
  return entry;
}

const freeWorker = () =>
  workers.find((entry) => !entry.job) ??
  (workers.length < MOST_WORKERS ? startWorker() : null);

// The next job nobody has given up on.
function nextWanted() {
  while (waiting.length > 0) {
    const job = waiting.shift();
    if (!job.signal?.aborted) return job;
    job.reject(job.signal.reason);
  }
  return null;
}

function giveOutWork() {
  for (let entry = freeWorker(); entry; entry = freeWorker()) {
    const job = nextWanted();
    if (!job) break;
    entry.job = job;
    entry.worker.postMessage(job.message, [job.message.encoded]);
  }
  letIdleWorkersGo();
}

/**
 * Decode one compressed frame.
 *
 * @param {object} frame
 * @param {string} frame.codec "jpeg", "jpegLs", "jpeg2000", "htJpeg2000" or
 *   "jpegXl".
 * @param {object} frame.facts What the file says of the frame: columns,
 *   rows, bitsAllocated, bitsStored, samplesPerPixel, pixelRepresentation,
 *   planarConfiguration, photometricInterpretation.
 * @param {object} [frame.parameters] The decoder's own options.
 * @param {Uint8Array} frame.encoded The frame's compressed bytes.
 * @param {AbortSignal} [signal] Gives the frame up if it is still waiting.
 * @returns {Promise<{ bytes: ArrayBuffer, facts: object }>} The samples as
 *   the decoder gives them, and what it says of them.
 * @throws {FrameNotDecodedError}
 */
export function decodeFrame({ codec, facts, parameters, encoded }, signal) {
  return new Promise((resolve, reject) => {
    lastJobId += 1;
    waiting.push({
      id: lastJobId,
      // The bytes go to the worker as a copy of their own, so the file they
      // came from keeps its own.
      message: {
        id: lastJobId,
        codec,
        facts,
        parameters,
        encoded: encoded.slice().buffer,
      },
      signal,
      resolve,
      reject,
    });
    giveOutWork();
  });
}

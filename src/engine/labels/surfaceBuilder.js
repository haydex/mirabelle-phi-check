/**
 * Works out a block's surface (surfaceNets.js) off the page's thread, in a
 * worker (surfaceNets.worker.js), so a SEG's shapes never hold the page up
 * while they are built.
 *
 * The worker is started with the first block and let go again once nothing
 * has been asked of it for a while. Where there is no worker to be had, or
 * it breaks, the blocks are worked out on the page instead: the page is
 * held up for a moment, but the shapes come.
 */
import { surfaceOfBlock } from "./surfaceNets";

const LET_GO_AFTER_MS = 60_000;

/** A block the worker couldn't work out. Carries nothing of the block. */
export class SurfaceNotBuiltError extends Error {
  constructor() {
    super("The surface wasn't built");
    this.name = "SurfaceNotBuiltError";
  }
}

let worker = null;
// False once a worker couldn't be started, or broke.
let hasWorkers = typeof Worker !== "undefined";
// The blocks the worker has been given, by job number.
const jobs = new Map();
let lastJobId = 0;
let letGoTimer = 0;

function stopWorker() {
  worker?.terminate();
  worker = null;
}

function letAnIdleWorkerGo() {
  clearTimeout(letGoTimer);
  letGoTimer = setTimeout(() => {
    if (jobs.size === 0) stopWorker();
  }, LET_GO_AFTER_MS);
}

function finish({ id, failed, points, triangles, normals }) {
  const job = jobs.get(id);
  if (!job) return;
  jobs.delete(id);
  if (failed) job.reject(new SurfaceNotBuiltError());
  else job.resolve({ points, triangles, normals });
  letAnIdleWorkerGo();
}

function buildOnThePage({ voxels, size, place, resolve, reject }) {
  try {
    resolve(surfaceOfBlock(voxels, size, place));
  } catch (error) {
    reject(error);
  }
}

// The worker broke: what it was given is worked out here, and so is
// everything after it.
function takeOverFrom(broken) {
  if (worker !== broken) return;
  console.warn("[engine] the surface worker broke: building on the page");
  hasWorkers = false;
  stopWorker();
  const left = [...jobs.values()];
  jobs.clear();
  left.forEach(buildOnThePage);
}

function startWorker() {
  const started = new Worker(
    new URL("./surfaceNets.worker.js", import.meta.url),
  );
  started.onmessage = ({ data }) => finish(data);
  started.onerror = (event) => {
    // Handled here: it must not reach the page as an error of its own.
    event.preventDefault();
    takeOverFrom(started);
  };
  started.onmessageerror = () => takeOverFrom(started);
  return started;
}

// The worker, started if need be, or null when there is none to be had.
function workerToUse() {
  if (!hasWorkers) return null;
  try {
    worker ??= startWorker();
  } catch (error) {
    console.warn(
      "[engine] no surface worker: building on the page",
      error?.name,
    );
    hasWorkers = false;
  }
  return worker;
}

/**
 * The surface of a block of voxels, as surfaceNets.js works it out.
 *
 * @param {Uint8Array} voxels The block: 1 (or more) inside, 0 outside.
 * @param {number[]} size Its voxels along each axis.
 * @param {object} place Where the block lies in the patient: origin,
 *   spacing and direction.
 * @returns {Promise<{ points: Float32Array, triangles: Uint32Array,
 *   normals: Float32Array }>}
 * @throws {SurfaceNotBuiltError}
 */
export function buildSurface(voxels, size, place) {
  return new Promise((resolve, reject) => {
    const job = { voxels, size, place, resolve, reject };
    const builder = workerToUse();
    if (!builder) {
      buildOnThePage(job);
      return;
    }
    lastJobId += 1;
    jobs.set(lastJobId, job);
    // The block goes as a copy, so it is still here should the worker break.
    builder.postMessage({ id: lastJobId, voxels, size, place });
  });
}

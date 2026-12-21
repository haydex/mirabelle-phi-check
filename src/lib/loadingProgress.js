/**
 * Feeds the percentage shown in the app-wide loading indicator.
 *
 * A load asks for a reporter with `startLoadingProgress()` and calls it with
 * whole-number percentages. Only the newest reporter reaches the indicator,
 * and every reporter goes quiet once the spinner comes down or goes up again:
 * a volume abandoned by navigation keeps streaming in the background, and must
 * not drive the next exam's indicator.
 *
 * A reporter may also say what it loads and how much has arrived ("126 of 300
 * slices"), for the hover card of the progress line along the top of the
 * window (TopProgressLine). That detail lives here, outside the store, since
 * it changes with every slice.
 */

import store from "@/store";
import { setLoadingProgress } from "@/features/optionSlice";

/**
 * @typedef {object} LoadingDetail
 * @property {string | null} what   What is loading, e.g. "Exam volume".
 * @property {string | null} unit   What `done` and `total` count, e.g.
 *   "slices", or "bytes".
 * @property {number | null} done
 * @property {number | null} total
 * @property {number} percent
 */

let generation = 0;
let wasLoading = store.getState().options.loading;
/** @type {LoadingDetail | null} */
let detail = null;
const detailListeners = new Set();

function setDetail(next) {
  detail = next;
  detailListeners.forEach((listener) => listener());
}

store.subscribe(() => {
  const { loading } = store.getState().options;
  if (loading === wasLoading) return;
  wasLoading = loading;
  generation++;
  setDetail(null);
});

/**
 * Start reporting progress for a load. Call it after the load's
 * `setLoading(true)`, which would otherwise silence it.
 *
 * @param {object} [about]
 * @param {string} [about.what] What is loading, e.g. "Exam volume".
 * @param {string} [about.unit] What the counts count, e.g. "slices".
 * @returns {(percent: number, counts?: {done: number, total: number}) => void}
 */
export function startLoadingProgress({ what = null, unit = null } = {}) {
  const reporterGeneration = ++generation;
  let lastPercent = null;
  let lastDone = null;
  return (percent, counts) => {
    if (reporterGeneration !== generation) return;
    const done = counts?.done ?? null;
    if (percent === lastPercent && done === lastDone) return;
    if (percent !== lastPercent) store.dispatch(setLoadingProgress(percent));
    lastPercent = percent;
    lastDone = done;
    setDetail({ what, unit, done, total: counts?.total ?? null, percent });
  };
}

/** @returns {LoadingDetail | null} */
export function getLoadingDetail() {
  return detail;
}

/**
 * @param {() => void} listener
 * @returns {() => void} Stops listening.
 */
export function subscribeLoadingDetail(listener) {
  detailListeners.add(listener);
  return () => detailListeners.delete(listener);
}

/**
 * Whole-number percentage of `done` out of `total`, clamped to 0–100.
 *
 * @param {number} done
 * @param {number} total
 * @returns {number}
 */
export function toPercent(done, total) {
  return Math.min(Math.max(Math.floor((done / total) * 100), 0), 100);
}

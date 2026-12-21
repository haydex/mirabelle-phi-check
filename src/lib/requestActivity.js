/**
 * Keeps the API requests still waiting for an answer, for the progress line
 * along the top of the window (TopProgressLine) and its hover card.
 * Background checks, such as the server status poll, are left out by
 * `requestJSON`'s `quiet` option.
 */

/**
 * @typedef {object} PendingRequest
 * @property {number} id
 * @property {string} label    What the request fetches, in plain words.
 * @property {number} startedAt `performance.now()` when it was sent.
 */

// First match names the request. Ids never show: only what kind it is.
const REQUEST_LABELS = [
  [/\/iecs\/\d+\/files/, "Exam file list"],
  [/\/iecs\/\d+\/info/, "Exam details"],
  [/\/other_iecs_in_for/, "Other exams in the review"],
  [/\/masking\/visualreview\//, "Masking list"],
  [/\/masking\/\d+\/parameters/, "Mask settings"],
  [/\/masking\//, "Mask"],
  [/\/nifti\/visualreview\//, "NIfTI review"],
  [/\/nifti\//, "NIfTI file details"],
  [/\/visualreviews\/\d+\/iecs/, "Exams in the review"],
  [/\/visualreviews\/\d+\/(filter|values)/, "Review filters"],
  [/\/visualreviews\//, "Visual review"],
  [/\/vrstatus\//, "Review status"],
  [/\/activities\//, "Activities"],
];

/**
 * @param {string} url
 * @returns {string}
 */
export function labelOfRequest(url) {
  const match = REQUEST_LABELS.find(([pattern]) => pattern.test(url));
  return match ? match[1] : "Server request";
}

let nextId = 1;
/** @type {PendingRequest[]} */
let pending = [];
const listeners = new Set();

function setPending(next) {
  pending = next;
  listeners.forEach((listener) => listener());
}

/**
 * Count one request as started.
 *
 * @param {string} url
 * @returns {() => void} Call once the request has ended, however it ended.
 */
export function countRequest(url) {
  const request = {
    id: nextId++,
    label: labelOfRequest(url),
    startedAt: performance.now(),
  };
  setPending([...pending, request]);
  let ended = false;
  return function requestEnded() {
    if (ended) return;
    ended = true;
    setPending(pending.filter(({ id }) => id !== request.id));
  };
}

/** @returns {PendingRequest[]} The same array until a request starts or ends. */
export function getPendingRequests() {
  return pending;
}

/**
 * @param {() => void} listener
 * @returns {() => void} Stops listening.
 */
export function subscribeRequests(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

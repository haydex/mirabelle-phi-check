/**
 * The Native viewer's one home, above the pages: ViewerHost (in AppLayout)
 * draws it, and an exam page lends it its place on screen (HeldViewer).
 *
 * So the viewer outlives the page. Going from Mask to Review, back through
 * the exam history, or on to the next exam, the same panes stay on screen and
 * only take in the new images; they are never taken away and built again.
 *
 * What is kept here is the last viewer a page showed, and whether it is
 * waiting: held, with its picture hidden, while the next exam loads.
 */

let hosted = { element: null, waiting: false };
let container = null;
let releaseTimer = 0;
const listeners = new Set();

function setHosted(next) {
  if (next.element === hosted.element && next.waiting === hosted.waiting) {
    return;
  }
  hosted = next;
  listeners.forEach((listener) => listener());
}

function cancelRelease() {
  clearTimeout(releaseTimer);
  releaseTimer = 0;
}

/**
 * The element the viewer is drawn into. A page moves it into its own place
 * (HeldViewer); it holds no box of its own (`display: contents`).
 */
export function hostContainer() {
  if (!container) {
    container = document.createElement("div");
    container.className = "viewer-host";
  }
  return container;
}

/** The viewer to draw, and whether it is waiting. Changes only by a call below. */
export function hostedViewer() {
  return hosted;
}

/** The kind of viewer kept (its component), or null. */
export function hostedViewerType() {
  return hosted.element?.type ?? null;
}

export function subscribeHostedViewer(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Show this viewer, for the exam on screen. */
export function showViewer(element) {
  cancelRelease();
  setHosted({ element, waiting: false });
}

/** Keep the viewer there is, with its picture hidden, while an exam loads. */
export function holdViewer() {
  cancelRelease();
  setHosted({ element: hosted.element, waiting: true });
}

/** No Native viewer on this page: the one kept goes. */
export function dropViewer() {
  cancelRelease();
  setHosted({ element: null, waiting: false });
}

/**
 * A page gave its place up. The viewer goes too, unless a page takes it
 * straight away: the next page mounts in the same step as this one leaves,
 * and its HeldViewer calls showViewer or holdViewer before the timer runs.
 */
export function releaseViewer() {
  cancelRelease();
  releaseTimer = setTimeout(dropViewer, 0);
}

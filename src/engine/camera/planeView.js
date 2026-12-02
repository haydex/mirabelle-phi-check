/**
 * The view a flat pane has of what it shows: a parallel camera fitted to a
 * box, with zoom and pan measured from that fit, in Cornerstone's terms.
 * Shared by the 2D panes (a volume's planes, a stack's images), which each
 * say what is looked at and draw it.
 */
import {
  cameraAxes,
  canvasToWorld,
  changedCamera,
  fittedCamera,
  shiftedCamera,
  worldToCanvas,
} from "./orthoCamera";

// Cornerstone keeps a 2D pane's camera this many radii of what it shows
// from what it looks at. A parallel view looks the same from any distance.
const CAMERA_DISTANCE_IN_RADII = 1;

/**
 * @param {object} options
 * @param {() => { width: number, height: number }} options.getSize The
 *   pane's size, in CSS pixels.
 * @param {(previousCamera: object, camera: object) => void} options.onChange
 *   Called after the camera has changed, with it as it was and as it is.
 * @returns {object} The view.
 */
export function createPlaneView({ getSize, onChange }) {
  // What the camera fits itself to (volumeGrid.fitTarget).
  let target = null;
  let camera = null;
  // The view the last reset fitted, which zoom and pan are measured from.
  let fitted = null;

  const aspect = () => {
    const { width, height } = getSize();
    return height > 0 ? width / height : 1;
  };
  const fitTo = (direction) =>
    fittedCamera(target, direction, aspect(), CAMERA_DISTANCE_IN_RADII);
  const fitScale = () => fitTo(fitted).parallelScale;

  function getCamera() {
    if (!camera) return null;
    return {
      position: [...camera.position],
      focalPoint: [...camera.focalPoint],
      viewUp: [...camera.viewUp],
      viewPlaneNormal: [...camera.viewPlaneNormal],
      parallelScale: camera.parallelScale,
      parallelProjection: true,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
    };
  }

  function replaceCamera(next) {
    const previousCamera = getCamera();
    camera = next;
    onChange(previousCamera, getCamera());
  }

  /** Replace some of the camera's parts (see orthoCamera.changedCamera). */
  function setCamera(changes) {
    if (camera) replaceCamera(changedCamera(camera, changes));
  }

  /**
   * Look at something new from one side, fitted to the pane. Nothing is
   * announced: the pane is about to draw it and says so itself.
   *
   * @param {object} nextTarget What to fit (volumeGrid.fitTarget).
   * @param {{ viewPlaneNormal: number[], viewUp: number[] }} orientation
   */
  function lookAt(nextTarget, orientation) {
    target = nextTarget;
    camera = fitTo(orientation);
    fitted = camera;
  }

  /**
   * Fit what is shown to the pane again. Zoom and pan are measured from
   * this view afterwards.
   */
  function resetCamera({ resetPan = true, resetZoom = true } = {}) {
    if (!camera) return false;
    const fit = fitTo(camera);
    fitted = fit;
    const kept = shiftedCamera(fit, [
      camera.focalPoint[0] - fit.focalPoint[0],
      camera.focalPoint[1] - fit.focalPoint[1],
      camera.focalPoint[2] - fit.focalPoint[2],
    ]);
    replaceCamera({
      ...(resetPan ? fit : kept),
      parallelScale: resetZoom ? fit.parallelScale : camera.parallelScale,
    });
    return true;
  }

  const getZoom = () => (camera ? fitScale() / camera.parallelScale : 1);

  function setZoom(zoom) {
    if (!camera || !(zoom > 0)) return;
    const parallelScale = fitScale() / zoom;
    if (parallelScale === camera.parallelScale) return;
    replaceCamera({ ...camera, parallelScale });
  }

  // The fitted view's centre and the camera's differ in depth once the view
  // has been scrolled, which pan isn't about: only what shows on screen.
  function getPan() {
    if (!camera) return [0, 0];
    const size = getSize();
    const [x, y] = worldToCanvas(camera, size, fitted.focalPoint);
    return [x - size.width / 2, y - size.height / 2];
  }

  function setPan([x, y]) {
    if (!camera) return;
    const [nowX, nowY] = getPan();
    const { right, up } = cameraAxes(camera);
    const perPixel = (2 * camera.parallelScale) / getSize().height;
    const offset = [0, 1, 2].map(
      (axis) => (-(x - nowX) * right[axis] + (y - nowY) * up[axis]) * perPixel,
    );
    replaceCamera(shiftedCamera(camera, offset));
  }

  function getViewPresentation() {
    const zoom = getZoom();
    return { zoom, pan: getPan().map((distance) => distance / zoom) };
  }

  function setViewPresentation(presentation) {
    if (!presentation) return;
    const { zoom = getZoom(), pan } = presentation;
    setZoom(zoom);
    if (pan) setPan(pan.map((distance) => distance * zoom));
  }

  /**
   * Change the pane's size (`resize` makes getSize give the new one) and
   * keep the zoom: it is measured against the old size's fit, then put back
   * against the new. Nothing is announced.
   */
  function keepZoomThrough(resize) {
    const zoom = camera ? getZoom() : null;
    resize();
    if (zoom) camera = { ...camera, parallelScale: fitScale() / zoom };
  }

  return {
    hasCamera: () => Boolean(camera),
    /** The camera as it is held: read it, never change it. */
    held: () => camera,
    getCamera,
    setCamera,
    replaceCamera,
    lookAt,
    resetCamera,
    getZoom,
    setZoom,
    getPan,
    setPan,
    getViewPresentation,
    setViewPresentation,
    keepZoomThrough,
    worldToCanvas: (world) =>
      camera ? worldToCanvas(camera, getSize(), world) : [0, 0],
    canvasToWorld: (point) =>
      camera ? canvasToWorld(camera, getSize(), point) : [0, 0, 0],
  };
}

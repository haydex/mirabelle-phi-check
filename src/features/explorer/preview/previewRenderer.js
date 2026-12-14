/**
 * The Explorer's 3D pictures (its preview and the cards that turn in 3D)
 * drawn by the renderer Settings > Viewing > Viewer names, as the viewer's
 * own 3D pane is: Native (nativePreview.js) or Cornerstone
 * (cornerstonePreview.js). Both answer to the same calls.
 */
import { createCornerstonePreview } from "./cornerstonePreview";
import { createNativePreview } from "./nativePreview";

/**
 * @param {HTMLElement} element where the renderer puts its canvas
 * @param {object} options
 * @param {boolean} options.native true for the Native renderer
 * @param {(edges: object) => void} [options.onOrientation]
 * @param {boolean} [options.zoom] false for a card: it only turns
 * @returns {Promise<object>} the preview; rejects when the renderer can't
 *   start here (no WebGL 2, or Cornerstone wouldn't load)
 */
export async function createPreviewRenderer(element, { native, ...options }) {
  if (native) return createNativePreview(element, options);
  return createCornerstonePreview(element, options);
}

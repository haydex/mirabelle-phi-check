/**
 * Mirabelle's own panes on the page (2D and 3D), for the code that works on
 * every pane (the mask boxes, the PHI readout, the shortcuts) and finds
 * Cornerstone's own through its rendering engine. A native pane isn't one of
 * those, so it is listed here. `pane.type` tells a 3D pane ("volume3d") from
 * a 2D one ("orthographic"), in Cornerstone's words.
 */

const panes = new Set();
const volumeListeners = new Set();
const paneListeners = new Set();

const tellPaneListeners = () => paneListeners.forEach((listener) => listener());

/**
 * @param {object} pane A native pane (volume3d/volumePane, slice/slicePane).
 * @returns {() => void} Takes it off the list.
 */
export function registerNativePane(pane) {
  panes.add(pane);
  tellPaneListeners();
  return () => {
    panes.delete(pane);
    tellPaneListeners();
  };
}

/**
 * Run `listener` whenever the native panes on the page change: one added,
 * one gone, or one given a volume.
 * @returns {() => void} Stops.
 */
export function watchNativePanes(listener) {
  paneListeners.add(listener);
  return () => paneListeners.delete(listener);
}

export const nativePanes = () => [...panes];

/** Whether a pane is one of Mirabelle's own, and not a Cornerstone viewport. */
export const isNativePane = (pane) => panes.has(pane);

/**
 * A rendering engine's viewports, and after them the native 3D pane when it
 * is the one drawing 3D.
 */
export function viewportsWithNative(renderingEngine) {
  return [...(renderingEngine?.getViewports() ?? []), ...panes];
}

/** Tell the watchers that a native pane has just been given a volume. */
export function announceNativeVolume() {
  volumeListeners.forEach((listener) => listener());
  tellPaneListeners();
}

/**
 * Run `listener` whenever a native pane is given a volume: the moment its
 * boxes and marks can be drawn on it.
 * @returns {() => void} Stops.
 */
export function watchNativeVolumes(listener) {
  volumeListeners.add(listener);
  return () => volumeListeners.delete(listener);
}

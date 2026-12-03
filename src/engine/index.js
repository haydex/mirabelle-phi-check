/**
 * What the app asks an imaging engine for, answered by whichever engine
 * holds it: Mirabelle's own first, then Cornerstone if it is loaded.
 *
 * The names are Cornerstone's (cache.getVolume, metaData.get, eventTarget,
 * Enums), so code written against Cornerstone moves over by changing where it
 * imports from. Nothing here imports Cornerstone: it is reached through
 * cornerstoneLink.js, and until something loads it the app runs on
 * Mirabelle's own engine alone.
 */
import {
  cornerstoneIfStarted,
  cornerstonePackagesIfLoaded,
  whenCornerstoneLoads,
} from "./cornerstoneLink";
import { nativeMetadata } from "./dicom/volumeLoader";
import { Enums } from "./enums";
import { EVENTS, nativeEventTarget } from "./events";
import { isMadeImage, madeImage } from "./madeImages";
import { extraMetadata, setExtraMetadata } from "./metadataStore";
import { getHeader, getImage, getVolume } from "./nativeStore";
import { nativePanes } from "./panes";
import { isNativeStackImage, nativeStackImage } from "./stack/stackLoader";

export { EVENTS, Enums };
export { isCornerstoneStarted } from "./cornerstoneLink";

// Cornerstone's core, and its DICOM loader (which keeps the files' headers
// it has read), while Cornerstone is loaded.
const core = () => cornerstonePackagesIfLoaded()?.core;
const dicomLoader = () => cornerstonePackagesIfLoaded()?.dicomLoader;

// What has been asked to hear the engines' announcements, kept so Cornerstone
// can be told of them when it is loaded later.
const listeners = [];
whenCornerstoneLoads(() =>
  listeners.forEach(([type, listener]) =>
    core().eventTarget.addEventListener(type, listener),
  ),
);

export const cache = Object.freeze({
  getVolume: (volumeId) =>
    getVolume(volumeId) ?? core()?.cache.getVolume(volumeId),
  getImage: (imageId) => getImage(imageId) ?? core()?.cache.getImage(imageId),
});

/**
 * A stack's image once it is held, by whichever engine loads its exam. One
 * the app makes for Mirabelle's own engine (madeImages.js) is made. One of
 * a stack Mirabelle's own loader holds or is fetching is waited for. Any
 * other is Cornerstone's to fetch, which has to be loaded for it.
 */
export const imageLoader = Object.freeze({
  async loadAndCacheImage(imageId) {
    if (isMadeImage(imageId)) return madeImage(imageId);
    if (isNativeStackImage(imageId)) return nativeStackImage(imageId);
    // Only while Cornerstone is running: shut down, it is still in the
    // page, and would load and keep the image with nothing to show it.
    const cornerstone = cornerstoneIfStarted()?.core;
    if (!cornerstone) throw new ImageOfNoEngineError();
    return cornerstone.imageLoader.loadAndCacheImage(imageId);
  },
});

/** An image asked for that neither engine is loading. */
export class ImageOfNoEngineError extends Error {
  constructor() {
    super("No engine is loading this image");
    this.name = "ImageOfNoEngineError";
  }
}

export const metaData = Object.freeze({
  get: (type, imageId) =>
    nativeMetadata(type, imageId) ?? core()?.metaData.get(type, imageId),
});

/**
 * Facts the app itself sets for an image, such as the window a NIfTI volume
 * is given while it loads. They are kept where each engine looks first:
 * Mirabelle's own store, and Cornerstone's generic provider when it is loaded.
 */
export const imageMetadata = Object.freeze({
  set(imageId, type, metadata) {
    setExtraMetadata(imageId, type, metadata);
    core()?.utilities.genericMetadataProvider.add(imageId, { type, metadata });
  },
  get: (type, imageId) =>
    extraMetadata(type, imageId) ??
    core()?.utilities.genericMetadataProvider.get(type, imageId),
});

/** The header of a DICOM file an engine has read, by the file's address. */
export const dataSets = Object.freeze({
  get(url) {
    const own = getHeader(url);
    if (own) return own;
    const held = dicomLoader()?.wadouri.dataSetCacheManager;
    return held?.isLoaded(url) ? held.get(url) : undefined;
  },
});

/** Hears what isn't about one pane (an image arriving, a volume loaded). */
export const eventTarget = Object.freeze({
  addEventListener(type, listener) {
    listeners.push([type, listener]);
    nativeEventTarget.addEventListener(type, listener);
    core()?.eventTarget.addEventListener(type, listener);
  },
  removeEventListener(type, listener) {
    const index = listeners.findIndex(
      ([heldType, held]) => heldType === type && held === listener,
    );
    if (index !== -1) listeners.splice(index, 1);
    nativeEventTarget.removeEventListener(type, listener);
    core()?.eventTarget.removeEventListener(type, listener);
  },
});

/**
 * Announce something of the app's own (an exam has loaded, a selection can
 * be drawn on) to everything that listens for it, however it listens: on
 * Cornerstone's target once Cornerstone is loaded, where its own panes
 * listen and the listeners above are too, and on Mirabelle's own until then.
 */
export function announceToApp(type, detail) {
  const target = core()?.eventTarget ?? nativeEventTarget;
  target.dispatchEvent(new CustomEvent(type, { detail, cancelable: true }));
}

/** Every pane on the page: Cornerstone's viewports, then Mirabelle's own. */
export function getViewports() {
  const engines = core()?.getRenderingEngines() ?? [];
  return [
    ...engines.flatMap((engine) => engine.getViewports()),
    ...nativePanes(),
  ];
}

/** The pane with this id, in either engine. */
export function getViewport(id) {
  return (
    nativePanes().find((pane) => pane.id === id) ??
    core()
      ?.getRenderingEngines()
      .map((engine) => engine.getViewport(id))
      .find(Boolean)
  );
}

/** The pane drawn in this element, in either engine. */
export function viewportOfElement(element) {
  return (
    nativePanes().find((pane) => pane.element === element) ??
    core()?.getEnabledElement(element)?.viewport
  );
}

/**
 * Where a 2D volume pane is among its slices, as Cornerstone's
 * getVolumeViewportScrollInfo gives it: `sliceRangeInfo.sliceRange` holds
 * the first and last slice's place along the line of sight, and the pane's
 * own, in millimetres.
 */
export function volumeScrollInfo(viewport, volumeId) {
  if (typeof viewport.getSliceRange === "function") {
    return {
      sliceRangeInfo: {
        sliceRange: viewport.getSliceRange(),
        camera: viewport.getCamera(),
      },
    };
  }
  return core().utilities.getVolumeViewportScrollInfo(viewport, volumeId);
}

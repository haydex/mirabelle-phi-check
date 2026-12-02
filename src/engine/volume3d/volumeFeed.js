/**
 * Hands a loaded volume to the native 3D pane, slice by slice: the slices
 * already here first, then each one as it arrives. It works the same on a
 * volume loaded by Mirabelle's own engine or by Cornerstone, because it
 * reads both through the engine's front (engine/index).
 */
import { EVENTS, cache, eventTarget } from "..";
import { scalingOfImage } from "../volume/imageScaling";

// Slices are handed over a few at a time, so opening an exam that is
// already loaded doesn't freeze the page while hundreds are sent.
const FEED_MS_PER_FRAME = 10;

// Kinds of values that need more than a half float can hold.
const WIDE_VALUE_TYPES = new Set([
  "Float32Array",
  "Float64Array",
  "Int32Array",
  "Uint32Array",
]);

/**
 * @param {string} volumeId A loaded volume, in either engine.
 * @param {object} pane A native 3D pane (volumePane.js). Its volume is set
 *   here, so the pane has one as soon as this returns.
 * @returns {() => void} Stops feeding. Does nothing if there is no such
 *   volume.
 */
export function feedVolume(volumeId, pane) {
  const volume = cache.getVolume(volumeId);
  if (!volume?.imageIds?.length) return () => {};
  // A colour volume has three numbers a voxel, and the 3D view is built
  // from one: it is given none of it, and the pane says so.
  if (volume.isColour) return () => {};

  pane.setVolume({
    volumeId,
    dimensions: volume.dimensions,
    spacing: volume.spacing,
    origin: volume.origin,
    direction: volume.direction,
    wideValues: WIDE_VALUE_TYPES.has(volume.dataType),
  });

  const sliceOfImage = new Map(
    volume.imageIds.map((imageId, slice) => [imageId, slice]),
  );
  const sent = new Uint8Array(volume.imageIds.length);
  // Slices to look for: all of them at first. The next one is taken off the
  // end, so the first slice sits last.
  const waiting = volume.imageIds.map((_, slice) => slice).reverse();
  let frame = 0;
  let stopped = false;

  function sendSlice(slice) {
    if (sent[slice]) return;
    const image = cache.getImage(volume.imageIds[slice]);
    const pixels = image?.getPixelData?.();
    // Not loaded yet: its arrival is announced, which brings it back.
    if (!pixels) return;
    pane.addSlice(slice, pixels, scalingOfImage(image));
    sent[slice] = 1;
  }

  function sendSome() {
    frame = 0;
    if (stopped) return;
    const deadline = performance.now() + FEED_MS_PER_FRAME;
    while (waiting.length > 0 && performance.now() < deadline) {
      sendSlice(waiting.pop());
    }
    if (waiting.length > 0) frame = requestAnimationFrame(sendSome);
  }

  function onImageCached(event) {
    const slice = sliceOfImage.get(event.detail?.image?.imageId);
    if (slice === undefined || sent[slice]) return;
    waiting.push(slice);
    if (!frame) frame = requestAnimationFrame(sendSome);
  }

  eventTarget.addEventListener(EVENTS.IMAGE_CACHE_IMAGE_ADDED, onImageCached);
  frame = requestAnimationFrame(sendSome);

  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
    eventTarget.removeEventListener(
      EVENTS.IMAGE_CACHE_IMAGE_ADDED,
      onImageCached,
    );
  };
}

/**
 * Hands a loaded volume to the native 3D pane, slice by slice: the slices
 * already here first, then each one as it arrives. It works the same on a
 * volume loaded by Mirabelle's own engine or by Cornerstone, because it
 * reads both through the engine's front (engine/index).
 *
 * The two are handed over differently. Slices already in memory (an exam
 * kept from an earlier visit, all of it or the part that had arrived) go in
 * back to back, with the volume kept off the screen until they are all in:
 * the picture appears once, as far as the exam had got. Slices that arrive
 * after that go in a few a frame, each batch drawn, so the rest is seen
 * filling in.
 *
 * Both used to go a few a frame, with the whole 3D picture drawn between
 * each few. An exam that was already loaded then took as many frames to
 * come back as it has slices to send, each frame as slow as the graphics
 * card draws the volume, and looked as if it were loading again from zero.
 */
import { EVENTS, cache, eventTarget } from "..";
import { scalingOfImage } from "../volume/imageScaling";

// Arriving slices are handed over this long a frame, which leaves the frame
// time to draw them.
const ARRIVING_MS_PER_FRAME = 10;
// Slices already in memory are handed over this long at a time, with a
// breath between for the page to answer a click: hundreds sent in one go
// would freeze it.
const HELD_MS_PER_TURN = 30;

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
  // Off the screen until the slices already here are in.
  const showPicture = pane.holdPicture();

  const sliceOfImage = new Map(
    volume.imageIds.map((imageId, slice) => [imageId, slice]),
  );
  const sent = new Uint8Array(volume.imageIds.length);
  // Slices to look for: all of them at first. The next one is taken off the
  // end, so the first slice sits last.
  const waiting = volume.imageIds.map((_, slice) => slice).reverse();
  let catchingUp = true;
  let turn = 0;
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

  function sendFor(milliseconds) {
    const deadline = performance.now() + milliseconds;
    while (waiting.length > 0 && performance.now() < deadline) {
      sendSlice(waiting.pop());
    }
  }

  // The slices already in memory, and any that arrive meanwhile: one turn
  // after another, not waiting for the screen's frames.
  function catchUp() {
    turn = 0;
    if (stopped) return;
    sendFor(HELD_MS_PER_TURN);
    if (waiting.length > 0) {
      turn = setTimeout(catchUp, 0);
      return;
    }
    catchingUp = false;
    showPicture();
  }

  function sendArrived() {
    frame = 0;
    if (stopped) return;
    sendFor(ARRIVING_MS_PER_FRAME);
    if (waiting.length > 0) frame = requestAnimationFrame(sendArrived);
  }

  function onImageCached(event) {
    const slice = sliceOfImage.get(event.detail?.image?.imageId);
    if (slice === undefined || sent[slice]) return;
    waiting.push(slice);
    // While catching up, the next turn takes it with the others.
    if (!catchingUp && !frame) frame = requestAnimationFrame(sendArrived);
  }

  eventTarget.addEventListener(EVENTS.IMAGE_CACHE_IMAGE_ADDED, onImageCached);
  turn = setTimeout(catchUp, 0);

  return () => {
    stopped = true;
    clearTimeout(turn);
    cancelAnimationFrame(frame);
    eventTarget.removeEventListener(
      EVENTS.IMAGE_CACHE_IMAGE_ADDED,
      onImageCached,
    );
    // A pane that goes on to show something else must not stay blank.
    showPicture();
  };
}

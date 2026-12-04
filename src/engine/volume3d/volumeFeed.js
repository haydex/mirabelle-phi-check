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
 *
 * An exam of Mirabelle's own engine keeps its texture on the graphics card
 * for as long as it is in memory (paneRenderers.js). Shown again, the pane
 * already holds its slices: none is handed over, and the picture is there at
 * once.
 */
import { EVENTS, cache, eventTarget } from "..";
import { scalingOfImage } from "../volume/imageScaling";
import { recordShowing } from "./paneSpeed";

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

  // For the Memory panel's Graphics tab: how long the picture takes from here.
  const started = performance.now();
  pane.setVolume({
    volumeId,
    // What the pane works out from the slices is kept beside the volume, for
    // the next time it is shown.
    owner: volume,
    // So is its texture, for a volume of Mirabelle's own engine: that engine
    // says when it lets a volume go, which is when the texture is freed.
    keepTexture: Boolean(volume.isNative),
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
  // Slices to look for: at first, every one the pane doesn't hold already
  // (it holds those of a texture it kept). The next one is taken off the
  // end, so the first slice sits last.
  const waiting = [];
  for (let slice = volume.imageIds.length - 1; slice >= 0; slice -= 1) {
    if (pane.needsSlice(slice)) waiting.push(slice);
    else sent[slice] = 1;
  }
  let catchingUp = true;
  let turn = 0;
  let frame = 0;
  let stopped = false;
  // Slices handed to the pane, of those it didn't hold already.
  let handedOver = 0;
  // Slices the pane still lacks.
  let remaining = waiting.length;
  // For the Memory panel's Graphics tab, on an exam that is still downloading
  // when its picture first shows: how long its last slice took to get here,
  // and what changes the note made of the showing (paneSpeed.js).
  let loadedMs = null;
  let changeShowing = null;

  function sendSlice(slice) {
    if (sent[slice]) return;
    const image = cache.getImage(volume.imageIds[slice]);
    const pixels = image?.getPixelData?.();
    // Not loaded yet: its arrival is announced, which brings it back.
    if (!pixels) return;
    pane.addSlice(slice, pixels, scalingOfImage(image));
    sent[slice] = 1;
    handedOver += 1;
    remaining -= 1;
  }

  // What the picture about to show took: noted once it is on the screen.
  function noteShowing() {
    const sentSlices = handedOver;
    const missingSlices = remaining;
    pane.whenPictureDrawn(() => {
      if (stopped) return;
      changeShowing = recordShowing({
        readyMs: performance.now() - started,
        slices: sent.length,
        sentSlices,
        missingSlices,
        // Some may have arrived while the graphics card drew the picture.
        waitingSlices: remaining,
        loadedMs,
      });
    });
  }

  // The rest of a downloading exam is arriving: the note of its showing
  // follows it to the last slice, so the readout doesn't go on saying
  // "downloading" about an exam that has finished.
  function noteArrivals() {
    if (remaining === 0 && loadedMs === null) {
      loadedMs = performance.now() - started;
    }
    changeShowing?.({ waitingSlices: remaining, loadedMs });
  }

  function sendFor(milliseconds) {
    const deadline = performance.now() + milliseconds;
    while (waiting.length > 0 && performance.now() < deadline) {
      sendSlice(waiting.pop());
    }
  }

  // The pane holds everything that was in memory: the picture can show.
  function showWhatIsHere() {
    catchingUp = false;
    showPicture();
    noteShowing();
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
    showWhatIsHere();
  }

  function sendArrived() {
    frame = 0;
    if (stopped) return;
    sendFor(ARRIVING_MS_PER_FRAME);
    noteArrivals();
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
  // With nothing to hand over, the picture is there on the pane's next frame.
  if (waiting.length === 0) showWhatIsHere();
  else turn = setTimeout(catchUp, 0);

  return () => {
    stopped = true;
    // The curator moved on before the rest arrived, which the readout says
    // in place of "downloading".
    if (remaining > 0) changeShowing?.({ left: true });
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

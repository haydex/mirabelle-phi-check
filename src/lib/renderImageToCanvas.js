/**
 * Renders one image into a canvas, for the stack's slice browser thumbnails.
 *
 * An exam the Native renderer loads is painted by its own engine
 * (engine/image/paintImage). The rest of this is about Cornerstone's.
 *
 * Cornerstone's loadImageToCanvas does this, but it doesn't pass a render
 * error on: the error escapes as an uncaught rejection (an error toast) and
 * the promise it returned never settles. And rendering throws for some PT
 * series: renderToCanvasGPU reads `image.preScale.scaled` for every PT image,
 * while the DICOM loader only records `preScale` when it rescaled the pixels,
 * which it skips when the rescale is the identity (slope 1, intercept 0).
 *
 * So the image is loaded through the cache (a frame already loaded or loading
 * isn't fetched again) and a copy of it that always has `preScale` is
 * rendered, which also leaves the cached image as it is.
 *
 * A frame that can't be downloaded or decoded rejects here, for the caller to
 * handle, and again from the cache's own promise, which nothing awaits. That
 * second copy is marked handled, or every broken thumbnail would raise a
 * "Something went wrong" toast.
 */

import {
  cornerstone,
  isCornerstoneStarted,
  needCornerstone,
} from "@/engine/cornerstoneLink";
import { paintImageToCanvas } from "@/engine/image/paintImage";
import {
  ImageNotLoadedError,
  isNativeStackImage,
  nativeStackImage,
} from "@/engine/stack/stackLoader";

import { usesNativeEngine } from "@/features/settings/settingsStore";
import { markErrorHandled } from "@/lib/installGlobalErrorHandlers";
import { messages } from "@/lib/messages";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { imageLoader, metaData, utilities } = cornerstone;

/**
 * @param {HTMLCanvasElement} canvas drawn at its width and height
 * @param {string} imageId
 * @returns {Promise<void>} rejects if the image can't be loaded or drawn
 */
export async function renderImageToCanvas(canvas, imageId) {
  // An image of a stack the Native renderer loads is painted by it, once it
  // has arrived, with no Cornerstone.
  if (isNativeStackImage(imageId)) {
    paintImageToCanvas(canvas, await nativeStackImage(imageId));
    return;
  }
  // With the Native renderer chosen a thumbnail never brings Cornerstone in:
  // an image its stack no longer holds (the exam was just let go) isn't
  // drawn. Cornerstone draws one only where it is already running, for an
  // exam the curator opened with it.
  if (usesNativeEngine() && !isCornerstoneStarted()) {
    throw new ImageNotLoadedError();
  }
  // Otherwise Cornerstone loads and draws the image, so it has to be there.
  await needCornerstone(messages.engine.neededFor.thumbnails);
  let image;
  try {
    image = await imageLoader.loadAndCacheImage(imageId);
  } catch (error) {
    markErrorHandled(error);
    throw error;
  }
  const { modality } = metaData.get("generalSeriesModule", imageId) ?? {};
  // Not rescaled is exactly what a missing preScale means.
  const renderable = {
    ...image,
    preScale: image.preScale ?? { scaled: false },
  };
  await utilities.renderToCanvasGPU(canvas, renderable, modality);
}

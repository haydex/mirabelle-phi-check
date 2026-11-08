/**
 * Runs the burned-in text detector off the main thread, so scanning a long exam
 * never stutters the viewer. Takes one frame at a time and answers with its
 * boxes.
 */

import {
  detectBurnedInText,
  detectBurnedInTextAndWeakerLines,
} from "./burnedInText";

self.onmessage = ({
  data: { id, pixels, width, height, samplesPerPixel, isRendered, withWeaker },
}) => {
  try {
    const image = { pixels, width, height, samplesPerPixel, isRendered };
    const found = withWeaker
      ? detectBurnedInTextAndWeakerLines(image)
      : { boxes: detectBurnedInText(image) };
    self.postMessage({ id, ...found });
  } catch (error) {
    // The message only: a frame's pixels must never travel in an error.
    self.postMessage({ id, boxes: [], error: String(error?.message ?? error) });
  }
};

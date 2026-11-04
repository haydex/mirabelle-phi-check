/**
 * Runs the burned-in text detector off the main thread, so scanning a long exam
 * never stutters the viewer. Takes one frame at a time and answers with its
 * boxes.
 */

import { detectBurnedInText } from "./burnedInText";

self.onmessage = ({ data: { id, pixels, width, height, samplesPerPixel } }) => {
  try {
    const boxes = detectBurnedInText({
      pixels,
      width,
      height,
      samplesPerPixel,
    });
    self.postMessage({ id, boxes });
  } catch (error) {
    // The message only: a frame's pixels must never travel in an error.
    self.postMessage({ id, boxes: [], error: String(error?.message ?? error) });
  }
};

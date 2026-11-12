/**
 * Runs the burned-in text detector off the main thread, so scanning a long exam
 * never stutters the viewer. Takes one frame at a time and answers with its
 * boxes.
 */

import {
  detectBurnedInText,
  detectBurnedInTextAndWeakerLines,
  detectBurnedInTextSidewaysToo,
} from "./burnedInText";

function detect(image, { withWeaker, withSideways }) {
  if (withWeaker) return detectBurnedInTextAndWeakerLines(image);
  return {
    boxes: withSideways
      ? detectBurnedInTextSidewaysToo(image)
      : detectBurnedInText(image),
  };
}

self.onmessage = ({ data }) => {
  const { id, pixels, width, height, samplesPerPixel, isRendered } = data;
  const { shownRange, withSoftLooks } = data;
  try {
    const image = {
      pixels,
      width,
      height,
      samplesPerPixel,
      isRendered,
      shownRange,
      withSoftLooks,
    };
    self.postMessage({ id, ...detect(image, data) });
  } catch (error) {
    // The message only: a frame's pixels must never travel in an error.
    self.postMessage({ id, boxes: [], error: String(error?.message ?? error) });
  }
};

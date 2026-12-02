/**
 * How an image's pixels become the volume's units. A loader that has already
 * turned them says so (Mirabelle's own always has). Otherwise the image's
 * own slope and intercept do it.
 */
export function scalingOfImage(image) {
  if (image.preScale?.scaled === true) return { slope: 1, intercept: 0 };
  return { slope: image.slope ?? 1, intercept: image.intercept ?? 0 };
}

// Scaled copies of the images that needed one, kept while the image is.
const scaledCopies = new WeakMap();

/**
 * An image's pixels in the volume's units: the image's own array when it
 * holds them that way, else a scaled copy.
 *
 * @param {object} image An image of either engine.
 * @returns {ArrayLike<number>}
 */
export function valuesOfImage(image) {
  const pixels = image.getPixelData();
  const { slope, intercept } = scalingOfImage(image);
  if (slope === 1 && intercept === 0) return pixels;
  let scaled = scaledCopies.get(image);
  if (!scaled) {
    scaled = Float32Array.from(pixels, (value) => value * slope + intercept);
    scaledCopies.set(image, scaled);
  }
  return scaled;
}

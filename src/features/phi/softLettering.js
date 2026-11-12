/**
 * A look for soft lettering: the shadows of lead markers on a radiograph, or
 * captions with a glow round them. Such letters stand only a little above the
 * glow they sit in, and the glow joins them up, so the detector's shapes are
 * blobs. Taking out everything coarser than the letters and strengthening what's
 * left parts them again. On a curator's screenshot of a radiograph (a clock
 * marker, "PM > AM", "PORTABLE") the detector found neither line as shown, and
 * both this way at four sizes.
 *
 * The same step makes noise and fine anatomy look like lettering: on public CT
 * slices with no text, one picture in three gets a box from it. So what only
 * this look finds is text only once the reader has read it (textRegions.js).
 */

// What's left is made this many times stronger.
const SOFT_GAIN = 4;
const MID_GREY = 128;

// The sum of everything above and to the left of each pixel, one row and one
// column larger than the picture, for box means in constant time.
function summedTable(values, width, height) {
  const stride = width + 1;
  const sums = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    for (let x = 0; x < width; x += 1) {
      rowSum += values[y * width + x];
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + rowSum;
    }
  }
  return sums;
}

// Each pixel less the mean of the square of `radius` round it.
function aboveSurroundings(values, width, height, radius) {
  const stride = width + 1;
  const sums = summedTable(values, width, height);
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const top = Math.max(y - radius, 0);
    const bottom = Math.min(y + radius + 1, height);
    for (let x = 0; x < width; x += 1) {
      const left = Math.max(x - radius, 0);
      const right = Math.min(x + radius + 1, width);
      const total =
        sums[bottom * stride + right] -
        sums[top * stride + right] -
        sums[bottom * stride + left] +
        sums[top * stride + left];
      out[y * width + x] =
        values[y * width + x] - total / ((bottom - top) * (right - left));
    }
  }
  return out;
}

/**
 * An 8-bit picture with everything coarser than `radius` taken out.
 *
 * @param {Uint8Array} gray
 * @param {number} width
 * @param {number} height
 * @param {number} radius about 0.4 of the letters' height suits them
 * @returns {Uint8Array} mid grey where the picture is even
 */
export function localContrast(gray, width, height, radius) {
  const above = aboveSurroundings(gray, width, height, radius);
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < out.length; i += 1) {
    const value = MID_GREY + SOFT_GAIN * above[i];
    out[i] = value < 0 ? 0 : value > 255 ? 255 : value;
  }
  return out;
}

/**
 * The part of a picture round a box, softened the same way, for the reader:
 * with the glow gone it can tell the strokes from what they sit in.
 *
 * @param {{pixels: ArrayLike<number>, width: number, height: number,
 *   samplesPerPixel?: number}} picture
 * @param {{x: number, y: number, width: number, height: number}} box
 * @param {number} radius in the picture's pixels
 * @returns {{picture: object, box: object}} the part as a picture of its own,
 *   and the box's place in it
 */
export function softenedRound(picture, box, radius) {
  const { pixels, width, height, samplesPerPixel = 1 } = picture;
  const margin = Math.ceil(2 * radius + box.height);
  const x0 = Math.max(Math.floor(box.x - margin), 0);
  const y0 = Math.max(Math.floor(box.y - margin), 0);
  const x1 = Math.min(Math.ceil(box.x + box.width + margin), width);
  const y1 = Math.min(Math.ceil(box.y + box.height + margin), height);
  const partWidth = x1 - x0;
  const partHeight = y1 - y0;
  const channels = Math.min(samplesPerPixel, 3);
  const part = new Float32Array(partWidth * partHeight);
  for (let y = 0; y < partHeight; y += 1) {
    for (let x = 0; x < partWidth; x += 1) {
      const from = ((y0 + y) * width + x0 + x) * samplesPerPixel;
      let value = pixels[from];
      for (let s = 1; s < channels; s += 1) {
        if (pixels[from + s] > value) value = pixels[from + s];
      }
      part[y * partWidth + x] = value;
    }
  }
  return {
    picture: {
      pixels: aboveSurroundings(
        part,
        partWidth,
        partHeight,
        Math.round(radius),
      ),
      width: partWidth,
      height: partHeight,
      samplesPerPixel: 1,
    },
    box: { ...box, x: box.x - x0, y: box.y - y0 },
  };
}

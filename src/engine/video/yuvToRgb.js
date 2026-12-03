/**
 * A decoded picture's three planes as red, green and blue for each pixel.
 *
 * A video keeps a picture as light (a sample for every pixel) and two
 * planes of colour with fewer samples: one for every two pixels across,
 * and for every two lines down unless the picture says every line. Light
 * runs from 16 to 235 and colour from 16 to 240, as video keeps them. Each
 * pixel takes the colour sample it lies in, as FFmpeg's own plain
 * conversion does.
 */

// How much red, green and blue the two colour planes add, by the standard
// the picture's colours follow: one for standard-definition pictures
// (BT.601), one for high-definition ones (BT.709).
const WEIGHTS = Object.freeze({
  bt601: {
    redOfV: 1.596027,
    greenOfU: -0.391762,
    greenOfV: -0.812968,
    blueOfU: 2.017232,
  },
  bt709: {
    redOfV: 1.792741,
    greenOfU: -0.213249,
    greenOfV: -0.532909,
    blueOfU: 2.112402,
  },
});
const LIGHT_GAIN = 255 / 219;
const DARKEST = 16;
const NO_COLOUR = 128;

// What each sample value adds, worked out once for each standard.
const tablesMade = new Map();

function tablesFor(standard) {
  if (tablesMade.has(standard)) return tablesMade.get(standard);
  const { redOfV, greenOfU, greenOfV, blueOfU } = WEIGHTS[standard];
  const tables = {
    light: new Float32Array(256),
    redOfV: new Float32Array(256),
    greenOfU: new Float32Array(256),
    greenOfV: new Float32Array(256),
    blueOfU: new Float32Array(256),
  };
  for (let value = 0; value < 256; value += 1) {
    tables.light[value] = LIGHT_GAIN * (value - DARKEST);
    tables.redOfV[value] = redOfV * (value - NO_COLOUR);
    tables.greenOfU[value] = greenOfU * (value - NO_COLOUR);
    tables.greenOfV[value] = greenOfV * (value - NO_COLOUR);
    tables.blueOfU[value] = blueOfU * (value - NO_COLOUR);
  }
  tablesMade.set(standard, tables);
  return tables;
}

/**
 * @param {object} picture
 * @param {Uint8Array} picture.data The three planes, one after another.
 * @param {Array<{ offset: number, stride: number }>} picture.layout Where
 *   each plane begins in `data`, and how many bytes one of its lines takes.
 * @param {number} picture.width
 * @param {number} picture.height
 * @param {boolean} picture.colourOnEveryLine Whether the colour planes have
 *   a line for every line of the picture (4:2:2), not for every two (4:2:0).
 * @param {"bt601" | "bt709"} standard
 * @returns {Uint8Array} Red, green and blue for each pixel.
 */
export function rgbOfPlanes(picture, standard) {
  const { data, layout, width, height, colourOnEveryLine } = picture;
  const [lightPlane, uPlane, vPlane] = layout;
  const { light, redOfV, greenOfU, greenOfV, blueOfU } = tablesFor(standard);
  // A clamped array rounds what it is given and keeps it within 0 to 255.
  const rgb = new Uint8ClampedArray(width * height * 3);
  // The last line of a picture with an odd number of lines takes the colour
  // line above its own, which the decoder's copy may not hold.
  const lastColourLine = (colourOnEveryLine ? height : height >> 1) - 1;
  let out = 0;
  for (let y = 0; y < height; y += 1) {
    const colourLine = Math.min(colourOnEveryLine ? y : y >> 1, lastColourLine);
    const lightAt = lightPlane.offset + y * lightPlane.stride;
    const uAt = uPlane.offset + colourLine * uPlane.stride;
    const vAt = vPlane.offset + colourLine * vPlane.stride;
    for (let x = 0; x < width; x += 1) {
      const lit = light[data[lightAt + x]];
      const u = data[uAt + (x >> 1)];
      const v = data[vAt + (x >> 1)];
      rgb[out] = lit + redOfV[v];
      rgb[out + 1] = lit + greenOfU[u] + greenOfV[v];
      rgb[out + 2] = lit + blueOfU[u];
      out += 3;
    }
  }
  return new Uint8Array(rgb.buffer);
}

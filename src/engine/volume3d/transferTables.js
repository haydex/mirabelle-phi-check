/**
 * A 3D preset as the two tables the ray march looks values up in: colour and
 * opacity. They are sampled the way vtk.js samples them for Cornerstone (the
 * same number of entries, over the same range, with the same rounding), so a
 * preset looks the same in either renderer.
 *
 * A preset is Cornerstone's own kind: `colorTransfer` and `scalarOpacity` are
 * a count followed by points, and the shading values are strings.
 */

export const TABLE_SIZE = 1024;
// The ray march ignores a sample fainter than this, as vtk.js does.
export const FAINTEST_SHOWN = 0.001;
// A curve's opacity is "per this many millimetres" in vtk.js, and nothing in
// Mirabelle changes it.
const OPACITY_UNIT_MM = 1;
const COLOUR_POINT_WIDTH = 4;

const numbersOf = (text) => text.trim().split(/\s+/).slice(1).map(parseFloat);

function pointsOf(numbers, width) {
  const points = [];
  for (let start = 0; start + width <= numbers.length; start += width) {
    points.push(numbers.slice(start, start + width));
  }
  return points;
}

// Rising by value. Of two points at one value the later stays, as in vtk.js.
function inOrder(points) {
  const byValue = new Map(points.map((point) => [point[0], point]));
  return [...byValue.values()].sort((a, b) => a[0] - b[0]);
}

// A curve's components at a value: straight lines between its points, and
// flat beyond its ends.
function curveAt(points, value) {
  const next = points.findIndex(([pointValue]) => pointValue >= value);
  if (next === -1) return points.at(-1).slice(1);
  if (next === 0) return points[0].slice(1);
  const low = points[next - 1];
  const high = points[next];
  const share = (value - low[0]) / (high[0] - low[0]);
  return low
    .slice(1)
    .map((component, i) => component + (high[i + 1] - component) * share);
}

// TABLE_SIZE samples of a curve, evenly spaced from its first point to its
// last, with `components` numbers each.
function sampleCurve(points, components) {
  const sorted = inOrder(points);
  const low = sorted[0][0];
  const high = sorted.at(-1)[0];
  const values = new Float32Array(TABLE_SIZE * components);
  for (let entry = 0; entry < TABLE_SIZE; entry += 1) {
    const value = low + (entry / (TABLE_SIZE - 1)) * (high - low);
    values.set(curveAt(sorted, value), entry * components);
  }
  return { values, low, high };
}

/**
 * @param {object} preset
 * @returns {{ bytes: Uint8Array, low: number, high: number }} Red, green,
 *   blue and a spare byte per entry, for values from `low` to `high`.
 */
export function colourTable(preset) {
  const points = pointsOf(numbersOf(preset.colorTransfer), COLOUR_POINT_WIDTH);
  const { values, low, high } = sampleCurve(points, 3);
  const bytes = new Uint8Array(TABLE_SIZE * 4).fill(255);
  for (let entry = 0; entry < TABLE_SIZE; entry += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      // A byte array drops the fraction, which is how vtk.js stores it too.
      bytes[entry * 4 + channel] = 255 * values[entry * 3 + channel];
    }
  }
  return { bytes, low, high };
}

/**
 * @param {number[][]} curve [value, opacity per millimetre] points.
 * @param {number} stepMm How far apart the ray march takes its samples.
 * @returns {{ values: Float32Array, low: number, high: number }} What one
 *   sample covers of what is behind it, for values from `low` to `high`.
 */
export function opacityTable(curve, stepMm) {
  const { values, low, high } = sampleCurve(curve, 1);
  for (let entry = 0; entry < TABLE_SIZE; entry += 1) {
    const perUnit = Math.min(1, Math.max(0, values[entry]));
    values[entry] = opacityOfStep(perUnit, stepMm);
  }
  return { values, low, high };
}

/**
 * What one sample covers of what is behind it, when it stands for `stepMm`
 * of something that covers `perUnit` of it per unit of the curve.
 */
export function opacityOfStep(perUnit, stepMm) {
  return 1 - (1 - perUnit) ** (stepMm / OPACITY_UNIT_MM);
}

/** A preset's light, as numbers. */
export function shadingOf(preset) {
  return {
    shade: preset.shade === "1",
    ambient: parseFloat(preset.ambient),
    diffuse: parseFloat(preset.diffuse),
    specular: parseFloat(preset.specular),
    specularPower: parseFloat(preset.specularPower),
  };
}

const clampEntry = (entry) => Math.min(TABLE_SIZE - 1, Math.max(0, entry));

/**
 * Answers "does any value from `lowest` to `highest` show?" for one opacity
 * table, from a running count of the entries that do. A lookup blends two
 * neighbouring entries, so both ends reach out to the neighbour.
 *
 * @param {{ values: Float32Array, low: number, high: number }} table
 * @returns {(lowest: number, highest: number) => boolean}
 */
export function shownRangeTest({ values, low, high }) {
  const shownBefore = new Uint32Array(TABLE_SIZE + 1);
  for (let entry = 0; entry < TABLE_SIZE; entry += 1) {
    const shows = values[entry] >= FAINTEST_SHOWN ? 1 : 0;
    shownBefore[entry + 1] = shownBefore[entry] + shows;
  }
  const entriesPerValue = TABLE_SIZE / (high - low || 1);
  const entryAt = (value) => (value - low) * entriesPerValue - 0.5;
  return (lowest, highest) => {
    const first = clampEntry(Math.floor(entryAt(lowest)));
    const last = clampEntry(Math.ceil(entryAt(highest)));
    return shownBefore[last + 1] - shownBefore[first] > 0;
  };
}

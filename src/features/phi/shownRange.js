/**
 * The range of an image's values that the viewer spreads from black to white:
 * its window, or the part of its VOI LUT that isn't flat. On a radiograph stored
 * at 12 bits that's often a small part of what the pixels hold, so text that's
 * bright on screen is only a few grey levels when the detector scales the whole
 * range to 8 bits. The detector takes a second look over this range
 * (burnedInText).
 */

// From whichever engine loaded the image (src/engine).
import { metaData } from "@/engine";

// The slices of a CT, MR or PET series keep the one look their text rules were
// measured with on the public benchmarks: a soft-tissue window would double the
// work on every slice and show the scanner table brighter.
const SLICE_MODALITIES = new Set(["CT", "MR", "PT"]);
// A picture saved under one of those modalities isn't always such a slice: a
// rotating MIP with its captions, a screen save, a scout, a dose sheet. Those
// are told by their storage class (Secondary Capture, and .7.1 to .7.4), by an
// image type that says so, or by an exam too short to be a series of slices.
const CAPTURE_SOP_CLASS = "1.2.840.10008.5.1.4.1.1.7";
const NOT_A_SLICE =
  /SECONDARY|MIP|PROJECTION|SCREEN|LOCALIZER|SCOUT|DOSE|REPORT/;
const FEWEST_SLICES_OF_A_SERIES = 6;
// The part of a VOI LUT that counts as shown: between these shares of its rise.
const LUT_FOOT = 0.05;
const LUT_SHOULDER = 0.95;

function lutRange(voiLUT) {
  const { lut, firstValueMapped = 0 } = voiLUT;
  if (!lut?.length) return null;
  let bottom = Infinity;
  let top = -Infinity;
  for (const value of lut) {
    if (value < bottom) bottom = value;
    if (value > top) top = value;
  }
  if (!(top > bottom)) return null;
  const foot = bottom + LUT_FOOT * (top - bottom);
  const shoulder = bottom + LUT_SHOULDER * (top - bottom);
  // The LUT can run either way, so its shown part is wherever it's between them.
  let first = -1;
  let last = -1;
  lut.forEach((value, index) => {
    if (value < foot || value > shoulder) return;
    if (first < 0) first = index;
    last = index;
  });
  if (first < 0 || last <= first) return null;
  return { low: firstValueMapped + first, high: firstValueMapped + last };
}

function windowRange({ windowCenter, windowWidth }) {
  const center = Number(windowCenter);
  const width = Number(windowWidth);
  if (!Number.isFinite(center) || !(width > 1)) return null;
  return { low: center - width / 2, high: center + width / 2 };
}

// Windows and LUTs are in modality values; the pixels are too once the loader
// has rescaled them, and otherwise they're the stored values.
function inPixelUnits(range, { preScale, slope = 1, intercept = 0 }) {
  if (preScale?.scaled || !slope) return range;
  const ends = [range.low, range.high].map((v) => (v - intercept) / slope);
  return { low: Math.min(...ends), high: Math.max(...ends) };
}

function isSeriesSlice(image, imageId, examImageCount) {
  const modality = metaData.get("generalSeriesModule", imageId)?.modality;
  if (!SLICE_MODALITIES.has(String(modality ?? "").toUpperCase())) return false;
  if (examImageCount < FEWEST_SLICES_OF_A_SERIES) return false;
  const sopClass = metaData.get("sopCommonModule", imageId)?.sopClassUID ?? "";
  if (sopClass.startsWith(CAPTURE_SOP_CLASS)) return false;
  const imageType = image.data?.string?.("x00080008") ?? "";
  return !NOT_A_SLICE.test(imageType.toUpperCase());
}

/**
 * Whether an image is also looked at for soft lettering (softLettering.js): a
 * grey image of an exam with only a few, such as a radiograph or a capture.
 * Those looks cost four more passes an image, too much for a long stack.
 *
 * @param {object} image a Cornerstone image
 * @param {number} examImageCount how many images the exam has
 * @returns {boolean}
 */
export function takesSoftLooks(image, examImageCount) {
  return !image.color && examImageCount < FEWEST_SLICES_OF_A_SERIES;
}

/**
 * @param {object} image a Cornerstone image
 * @param {string} imageId
 * @param {number} examImageCount how many images the exam has
 * @returns {{low: number, high: number} | null} in the units of
 *   `image.getPixelData()`, or null for a colour image, a slice of a CT, MR or
 *   PET series, or an image with no window of its own
 */
export function shownRangeOf(image, imageId, examImageCount) {
  if (image.color || isSeriesSlice(image, imageId, examImageCount)) return null;
  // With no window in the header the loader makes one from the smallest and
  // largest values, so a LUT, where there is one, is then the narrower.
  const candidates = [
    image.voiLUT ? lutRange(image.voiLUT) : null,
    windowRange(image),
  ].filter(Boolean);
  if (candidates.length === 0) return null;
  const narrowest = candidates.reduce((a, b) =>
    b.high - b.low < a.high - a.low ? b : a,
  );
  return inPixelUnits(narrowest, image);
}

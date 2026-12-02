/**
 * A numbers-only readout of the 2D image on screen, for finding out why the PHI
 * check missed text on an exam nobody but its curator may see.
 *
 * A curator zooms the stack pane so the missed text fills most of it, and runs
 * this from the browser's console:
 *
 *   copy(await mirabelleSliceNumbers())
 *
 * It says how the image's values are stored and shown, what the scan kept, and
 * how the detector fares on the part of the image in the pane when that part is
 * handed to it in other ways: as stored, as shown, smaller, larger, sharpened and
 * as the pane drew it. What comes back is sizes in pixels, value levels, counts
 * and scores. No pixel, no picture and no word is in it, the text is never read,
 * and nothing leaves the page but what the curator pastes.
 *
 * Development builds only: see index.js.
 */

import { cornerstone, isCornerstoneStarted } from "@/engine/cornerstoneLink";

const NEEDS_CORNERSTONE =
  "The readout reads Cornerstone's panes, and Cornerstone isn't loaded. Set Settings > Viewing > Viewer to Cornerstone, open the exam again, then copy it again.";
import { Enums } from "@/engine/enums";

import { detectBurnedInText, weighedLineFacts } from "./burnedInText";
import { getPhiSnapshot } from "./phiStore";
import { shownRangeOf, takesSoftLooks } from "./shownRange";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { cache, getRenderingEngines, metaData } = cornerstone;

const READOUT_VERSION = 1;
const PERCENTILES = [0, 1, 5, 25, 50, 75, 95, 99, 100];
const MAX_LINES_TOLD = 4;
const MAX_BOXES_TOLD = 4;
const SHRINK_FACTORS = [2, 3, 4, 6];
const ENLARGE_FACTORS = [2, 3];
const SHARPEN_RADII = [2, 4, 8];
const SHARPEN_AMOUNT = 2;
// The steepest edges in the part looked at: this share of its pixels.
const EDGE_SHARE = 0.01;

const round = (value, digits = 2) =>
  Number.isFinite(value) ? Number(value.toFixed(digits)) : null;

function percentilesOf(values, digits = 1) {
  const sorted = Float32Array.from(values).filter(Number.isFinite).sort();
  if (sorted.length === 0) return null;
  const at = (percent) =>
    sorted[
      Math.min(sorted.length - 1, Math.floor((percent / 100) * sorted.length))
    ];
  return Object.fromEntries(
    PERCENTILES.map((percent) => [`p${percent}`, round(at(percent), digits)]),
  );
}

function findStackPane() {
  const panes = (getRenderingEngines() ?? [])
    .flatMap((engine) => engine.getViewports())
    .filter(
      (viewport) =>
        viewport.type === Enums.ViewportType.STACK &&
        viewport.canvas?.clientWidth > 2 &&
        viewport.getCurrentImageId?.(),
    );
  const area = ({ canvas }) => canvas.clientWidth * canvas.clientHeight;
  return panes.sort((a, b) => area(b) - area(a))[0] ?? null;
}

// The part of the image the pane shows, in image pixels.
function regionInPane(viewport, { columns, rows }) {
  const imageData = viewport.getImageData()?.imageData;
  if (!imageData?.worldToIndex) return null;
  const { clientWidth, clientHeight } = viewport.canvas;
  const corners = [
    [0, 0],
    [clientWidth, 0],
    [0, clientHeight],
    [clientWidth, clientHeight],
  ].map((corner) => imageData.worldToIndex(viewport.canvasToWorld(corner)));
  const within = (value, most) =>
    Math.min(Math.max(Math.round(value), 0), most);
  const x0 = within(Math.min(...corners.map((c) => c[0])), columns - 1);
  const x1 = within(Math.max(...corners.map((c) => c[0])), columns - 1);
  const y0 = within(Math.min(...corners.map((c) => c[1])), rows - 1);
  const y1 = within(Math.max(...corners.map((c) => c[1])), rows - 1);
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

// One value a pixel, the brightest channel of a colour image, as the detector
// takes it.
function cropOf(pixels, columns, samplesPerPixel, region) {
  const channels = Math.min(samplesPerPixel, 3);
  const out = new Float32Array(region.width * region.height);
  for (let y = 0; y < region.height; y += 1) {
    for (let x = 0; x < region.width; x += 1) {
      const from = ((region.y + y) * columns + region.x + x) * samplesPerPixel;
      let value = pixels[from];
      for (let s = 1; s < channels; s += 1) {
        if (pixels[from + s] > value) value = pixels[from + s];
      }
      out[y * region.width + x] = value;
    }
  }
  return { pixels: out, width: region.width, height: region.height };
}

function asShown({ pixels, width, height }, { lower, upper }) {
  const out = new Uint8Array(pixels.length);
  const scale = 255 / (upper - lower);
  for (let i = 0; i < out.length; i += 1) {
    const value = (pixels[i] - lower) * scale;
    out[i] = value < 0 ? 0 : value > 255 ? 255 : value;
  }
  return { pixels: out, width, height };
}

function shrunk({ pixels, width, height }, factor) {
  const outWidth = Math.floor(width / factor);
  const outHeight = Math.floor(height / factor);
  const out = new Uint8Array(outWidth * outHeight);
  for (let y = 0; y < outHeight; y += 1) {
    for (let x = 0; x < outWidth; x += 1) {
      let sum = 0;
      for (let dy = 0; dy < factor; dy += 1) {
        const row = (y * factor + dy) * width + x * factor;
        for (let dx = 0; dx < factor; dx += 1) sum += pixels[row + dx];
      }
      out[y * outWidth + x] = sum / (factor * factor);
    }
  }
  return { pixels: out, width: outWidth, height: outHeight };
}

function enlarged({ pixels, width, height }, factor) {
  const out = new Uint8Array(width * factor * height * factor);
  for (let y = 0; y < height * factor; y += 1) {
    const row = Math.floor(y / factor) * width;
    for (let x = 0; x < width * factor; x += 1) {
      out[y * width * factor + x] = pixels[row + Math.floor(x / factor)];
    }
  }
  return { pixels: out, width: width * factor, height: height * factor };
}

// The mean of the square of `radius` round each pixel, from a summed table.
function boxMeans({ pixels, width, height }, radius) {
  const sums = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    for (let x = 0; x < width; x += 1) {
      rowSum += pixels[y * width + x];
      sums[(y + 1) * (width + 1) + x + 1] =
        sums[y * (width + 1) + x + 1] + rowSum;
    }
  }
  const means = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const top = Math.max(y - radius, 0);
    const bottom = Math.min(y + radius + 1, height);
    for (let x = 0; x < width; x += 1) {
      const left = Math.max(x - radius, 0);
      const right = Math.min(x + radius + 1, width);
      const total =
        sums[bottom * (width + 1) + right] -
        sums[top * (width + 1) + right] -
        sums[bottom * (width + 1) + left] +
        sums[top * (width + 1) + left];
      means[y * width + x] = total / ((bottom - top) * (right - left));
    }
  }
  return means;
}

function sharpened(picture, radius) {
  const means = boxMeans(picture, radius);
  const out = new Uint8Array(picture.pixels.length);
  for (let i = 0; i < out.length; i += 1) {
    const value =
      picture.pixels[i] + SHARPEN_AMOUNT * (picture.pixels[i] - means[i]);
    out[i] = value < 0 ? 0 : value > 255 ? 255 : value;
  }
  return { ...picture, pixels: out };
}

// How many pixels the steepest edges take to cross the part's own contrast:
// about 1 for drawn text, several for a shadow or anything out of focus.
function edgeFacts({ pixels, width, height }) {
  const steepness = new Float32Array(Math.max((width - 2) * (height - 2), 0));
  let at = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const across = (pixels[i + 1] - pixels[i - 1]) / 2;
      const down = (pixels[i + width] - pixels[i - width]) / 2;
      steepness[at] = Math.hypot(across, down);
      at += 1;
    }
  }
  if (steepness.length === 0) return null;
  const sorted = steepness.sort();
  const steep = sorted[Math.floor(sorted.length * (1 - EDGE_SHARE))];
  const levels = percentilesOf(pixels);
  const contrast = levels.p99 - levels.p25;
  return {
    steepestLevelsPerPixel: round(steep),
    contrastLevels: round(contrast),
    edgeWidthPixels: steep > 0 ? round(contrast / steep) : null,
  };
}

function panePicture(viewport) {
  const { canvas } = viewport;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return {
    pixels: data,
    width: canvas.width,
    height: canvas.height,
    samplesPerPixel: 4,
  };
}

const overlaps = (a, b) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

function lineFacts(lines) {
  return [...lines]
    .sort((a, b) => b.evidence - a.evidence)
    .slice(0, MAX_LINES_TOLD)
    .map((line) => ({
      evidence: round(line.evidence),
      width: Math.round(line.width),
      height: Math.round(line.height),
      characterHeight: round(line.characterHeight, 1),
      shapes: line.shapes,
      isDrawn: line.isDrawn,
    }));
}

function boxFacts(boxes) {
  return boxes.slice(0, MAX_BOXES_TOLD).map((box) => ({
    score: box.score,
    width: Math.round(box.width),
    height: Math.round(box.height),
    characters: box.characters,
    lines: box.lines,
    characterHeight: round(box.characterHeight, 1),
  }));
}

// One way of handing the detector a picture, and what it made of it. `within`
// keeps to the part of a larger picture that's in the pane.
function lookFacts(name, picture, within = null) {
  const isInside = (box) => !within || overlaps(box, within);
  const boxes = detectBurnedInText(picture).filter(isInside);
  const lines = weighedLineFacts(picture).filter(isInside);
  return {
    look: name,
    size: [picture.width, picture.height],
    boxCount: boxes.length,
    boxes: boxFacts(boxes),
    lineCount: lines.length,
    lines: lineFacts(lines),
  };
}

function looksAt(crop, shown, viewport) {
  const looks = [
    lookFacts("part in the pane, as stored", crop),
    lookFacts("part in the pane, as shown", shown),
    ...SHRINK_FACTORS.map((factor) =>
      lookFacts(`as shown, ${factor}x smaller`, shrunk(shown, factor)),
    ),
    ...ENLARGE_FACTORS.map((factor) =>
      lookFacts(`as shown, ${factor}x larger`, enlarged(shown, factor)),
    ),
    ...SHARPEN_RADII.map((radius) =>
      lookFacts(`as shown, sharpened over ${radius}`, sharpened(shown, radius)),
    ),
    ...SHARPEN_RADII.map((radius) =>
      lookFacts(
        `as shown, 3x smaller, sharpened over ${radius}`,
        sharpened(shrunk(shown, 3), radius),
      ),
    ),
  ];
  const pane = panePicture(viewport);
  if (pane) looks.push(lookFacts("the pane as drawn", pane));
  return looks;
}

function imageFacts(image, imageId) {
  const pixelModule = metaData.get("imagePixelModule", imageId) ?? {};
  return {
    columns: image.columns,
    rows: image.rows,
    dataType: image.getPixelData().constructor.name,
    samplesPerPixel: image.getPixelData().length / (image.rows * image.columns),
    isColour: Boolean(image.color),
    photometric: pixelModule.photometricInterpretation ?? null,
    bitsStored: pixelModule.bitsStored ?? null,
    modality: metaData.get("generalSeriesModule", imageId)?.modality ?? null,
    isInverted: Boolean(image.invert),
    isRescaled: Boolean(image.preScale?.scaled),
    slope: image.slope,
    intercept: image.intercept,
    windowCenter: round(Number(image.windowCenter)),
    windowWidth: round(Number(image.windowWidth)),
    hasVoiLut: Boolean(image.voiLUT),
  };
}

// The pane's range, in the units of the stored pixels.
function paneRange(viewport, image) {
  const { voiRange } = viewport.getProperties();
  if (!voiRange) return null;
  const { slope = 1, intercept = 0 } = image;
  if (image.preScale?.scaled || !slope) return voiRange;
  const ends = [voiRange.lower, voiRange.upper].map(
    (value) => (value - intercept) / slope,
  );
  return { lower: Math.min(...ends), upper: Math.max(...ends) };
}

function storedFacts(imageId, region) {
  const snapshot = getPhiSnapshot();
  const slice = snapshot.sliceOfImage.get(imageId);
  const flags = snapshot.findings.filter(
    (finding) => finding.sliceBoxes?.has(slice) && !finding.isMaskBox,
  );
  return {
    phase: snapshot.phase,
    sliceKnown: slice !== undefined,
    textFlagsOnSlice: flags.length,
    inPane: flags.filter((finding) =>
      overlaps(finding.sliceBoxes.get(slice), region),
    ).length,
    kinds: flags.map((finding) => `${finding.kind}:${finding.severity}`),
  };
}

export async function readSliceNumbers() {
  // The readout takes its numbers from Cornerstone's panes and cache.
  if (!isCornerstoneStarted()) return NEEDS_CORNERSTONE;
  const viewport = findStackPane();
  const imageId = viewport?.getCurrentImageId();
  const image = imageId ? cache.getImage(imageId) : null;
  if (!image?.getPixelData)
    return "No 2D stack pane with an image is on screen.";
  const region = regionInPane(viewport, image);
  if (!region) return "The pane isn't showing any part of the image.";
  const pixels = image.getPixelData();
  const samplesPerPixel = pixels.length / (image.rows * image.columns);
  const whole = {
    pixels,
    width: image.columns,
    height: image.rows,
    samplesPerPixel,
  };
  const examImageCount = getPhiSnapshot().imageIds.length;
  const shownRange = shownRangeOf(image, imageId, examImageCount);
  const crop = cropOf(pixels, image.columns, samplesPerPixel, region);
  const range = paneRange(viewport, image);
  const shown = range ? asShown(crop, range) : null;
  return JSON.stringify({
    sliceReadout: READOUT_VERSION,
    image: imageFacts(image, imageId),
    values: percentilesOf(pixels),
    scanRange: shownRange && {
      low: round(shownRange.low),
      high: round(shownRange.high),
    },
    scanTakesSoftLooks: takesSoftLooks(image, examImageCount),
    pane: {
      range: range && { lower: round(range.lower), upper: round(range.upper) },
      isInverted: Boolean(viewport.getProperties().invert),
      canvas: [viewport.canvas.width, viewport.canvas.height],
      part: [region.width, region.height],
      shareOfImage: round(
        (region.width * region.height) / (image.columns * image.rows),
        3,
      ),
    },
    valuesInPane: percentilesOf(crop.pixels),
    edges: shown && edgeFacts(shown),
    check: storedFacts(imageId, region),
    looks: [
      lookFacts("whole image, as the scan does", whole, region),
      lookFacts(
        "whole image, with the scan's second look",
        { ...whole, shownRange },
        region,
      ),
      lookFacts(
        "whole image, with the soft-lettering looks",
        { ...whole, shownRange, withSoftLooks: true },
        region,
      ),
      ...(shown ? looksAt(crop, shown, viewport) : []),
    ],
  });
}

window.mirabelleSliceNumbers = readSliceNumbers;

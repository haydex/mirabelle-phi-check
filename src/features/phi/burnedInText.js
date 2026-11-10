/**
 * Finds burned-in text in an image's pixels, without reading it.
 *
 * Geometry alone can't tell text from anatomy, which lines up small bright shapes
 * by chance. So on top of the geometry this asks of each shape whether it looks like
 * a letter or a digit:
 *
 *   1. Scale the image to 8 bits, and down to at most 1024 pixels a side.
 *   2. Keep pixels clearly brighter than their surroundings, at several contrast
 *      levels, since a letter's shape only comes out clean at around half its own
 *      contrast (textShapes).
 *   3. Find the connected shapes, cutting wide ones where letters have run together.
 *   4. Ask a small network, trained offline on glyphs in many fonts and on real
 *      anatomy's shapes, how much each shape looks like a character (textLines).
 *   5. Link the character-like shapes into lines, and weigh the evidence for each
 *      line with a second small model (textModels has both models' numbers).
 *   6. Merge lines stacked on one another into blocks.
 *
 * It runs once for bright text and once for dark text on a light background. It
 * never reads a character, only scores its shape, and it knows nothing about what
 * the text says. Scores: 0.6 is the least reported, and 0.85 and above is rarely
 * false. docs/phi-check.md has what this was measured on.
 */

import { anatomyMap, anatomyShare, ANATOMY_LINE_SHARE } from "./patientMap";
import {
  boundsOf,
  clamp01,
  hasDeepRange,
  hasDrawnPlateau,
  hasRoomForPlateau,
  lineFeatureVector,
  linesInFrame,
} from "./textLines";
import {
  CHARACTER_MODEL,
  FULL_EVIDENCE,
  LINE_MODEL,
  MIN_EVIDENCE,
  STRONG_EVIDENCE,
} from "./textModels";
import { prepareFrames } from "./textShapes";

// Below this evidence a line isn't reported; at STRONG_EVIDENCE it scores LIKELY_SCORE, and at FULL_EVIDENCE 1.
const MIN_SCORE = 0.6;
const LIKELY_SCORE = 0.85;
const COMPANION_EVIDENCE = -2;
const COMPANION_GAP_HEIGHTS = 3;
const NEXT_ROW_GAP_HEIGHTS = 1.5;

function logisticEvidence(features) {
  const f = lineFeatureVector(features);
  let z = LINE_MODEL.b;
  for (let i = 0; i < f.length; i += 1)
    z += LINE_MODEL.w[i] * ((f[i] - LINE_MODEL.mu[i]) / LINE_MODEL.sd[i]);
  return z;
}

function scoreFromEvidence(z) {
  if (z >= STRONG_EVIDENCE)
    return (
      LIKELY_SCORE +
      (1 - LIKELY_SCORE) *
        clamp01((z - STRONG_EVIDENCE) / (FULL_EVIDENCE - STRONG_EVIDENCE))
    );
  return (
    MIN_SCORE +
    (LIKELY_SCORE - MIN_SCORE) *
      clamp01((z - MIN_EVIDENCE) / (STRONG_EVIDENCE - MIN_EVIDENCE))
  );
}

const boxArea = (b) => (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1);
function overlapOfSmaller(a, b) {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1;
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1;
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.min(boxArea(a), boxArea(b));
}

// One line of text turns up at several contrast levels, and sometimes in both passes. They're one line: the surest
// speaks for it, and its box covers what any of them saw.
function oneLinePerText(lines) {
  const kept = [];
  for (const line of [...lines].sort((a, b) => b.evidence - a.evidence)) {
    const same = kept.find(
      (other) => overlapOfSmaller(line.bounds, other.bounds) > 0.5,
    );
    if (same) {
      same.bounds = boundsOf([same.bounds, line.bounds]);
      same.units = Math.max(same.units, line.units);
      same.shapeCount = Math.max(same.shapeCount, line.shapeCount);
      same.plateau = same.plateau || line.plateau;
    } else {
      kept.push(line);
    }
  }
  return kept;
}

function boxesTouch(a, b, margin) {
  return (
    a.x0 - margin <= b.x1 &&
    b.x0 - margin <= a.x1 &&
    a.y0 - margin <= b.y1 &&
    b.y0 - margin <= a.y1
  );
}

// Merges lines that sit together into one block: a block of text is one thing for the curator to look at, however
// many lines it has.
function mergeIntoBlocks(lines) {
  const blocks = [];
  for (const line of [...lines].sort((a, b) => b.score - a.score)) {
    const margin = Math.ceil(1.4 * line.typical);
    const block = blocks.find((other) =>
      boxesTouch(other.bounds, line.bounds, margin),
    );
    if (block) {
      block.bounds = boundsOf([block.bounds, line.bounds]);
      block.units += line.units;
      block.shapeCount += line.shapeCount;
      block.onAnatomy = block.onAnatomy && line.onAnatomy;
      block.plateau = block.plateau || line.plateau;
      block.lines += 1;
      block.score = Math.min(block.score + 0.02, 1);
    } else {
      blocks.push({
        bounds: { ...line.bounds },
        score: line.score,
        units: line.units,
        typical: line.typical,
        shapeCount: line.shapeCount,
        onAnatomy: line.onAnatomy,
        plateau: line.plateau,
        isVertical: line.isVertical,
        lines: 1,
      });
    }
  }
  return blocks;
}

function toImageBox(block, factor, width, height) {
  const pad = Math.ceil(block.typical * 0.3);
  const x0 = Math.max((block.bounds.x0 - pad) * factor, 0);
  const y0 = Math.max((block.bounds.y0 - pad) * factor, 0);
  const x1 = Math.min((block.bounds.x1 + pad + 1) * factor, width) - 1;
  const y1 = Math.min((block.bounds.y1 + pad + 1) * factor, height) - 1;
  return {
    x: x0,
    y: y0,
    width: x1 - x0 + 1,
    height: y1 - y0 + 1,
    score: Number(block.score.toFixed(3)),
    characters: block.units,
    lines: block.lines,
    shapeCount: block.shapeCount,
    onAnatomy: block.onAnatomy,
    isDrawn: block.plateau,
    isVertical: block.isVertical,
    characterHeight: block.typical * factor,
  };
}

function overlapShare(a, b) {
  const overlapWidth =
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const overlapHeight =
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (overlapWidth <= 0 || overlapHeight <= 0) return 0;
  return (
    (overlapWidth * overlapHeight) /
    Math.min(a.width * a.height, b.width * b.height)
  );
}

// The bright and dark passes can find the same text. The higher score stays.
function dropOverlaps(boxes) {
  const kept = [];
  for (const box of [...boxes].sort((a, b) => b.score - a.score)) {
    if (!kept.some((other) => overlapShare(box, other) > 0.5)) kept.push(box);
  }
  return kept;
}

// Takes in the shapes beside an accepted line that the classifier didn't vouch for (an I, a dash, a letter a
// stray pixel spoiled), so the box covers the whole line. They sit on its baseline or under its cap line.
function grownBounds(line) {
  const { axis, group, typical } = line;
  const tolerance = Math.max(1, Math.round(0.35 * typical));
  let bounds = line.bounds;
  const members = new Set(line.shapes);
  const aligned = group.filter((s) => {
    if (members.has(s)) return false;
    const across = axis.acrossEnd(s) - axis.acrossStart(s) + 1;
    if (across > 1.4 * typical) return false;
    return (
      Math.abs(axis.acrossStart(s) - axis.acrossStart(line.bounds)) <=
        tolerance ||
      Math.abs(axis.acrossEnd(s) - axis.acrossEnd(line.bounds)) <= tolerance
    );
  });
  const ordered = aligned.sort((a, b) => axis.start(a) - axis.start(b));
  let extra = 0;
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = ordered.length - 1; i >= 0; i -= 1) {
      const s = ordered[i];
      const gap = Math.max(
        axis.start(s) - axis.end(bounds),
        axis.start(bounds) - axis.end(s),
      );
      if (gap > 1.5 * typical + 2) continue;
      bounds = boundsOf([bounds, s]);
      ordered.splice(i, 1);
      extra += 1;
      changed = true;
    }
  }
  return { bounds, extra };
}

const spanOverlap = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0) + 1;

// Further along the row: the rest of a long label.
function isAlongRow(line, other) {
  const a = line.bounds;
  const b = other.bounds;
  const smaller = Math.min(a.y1 - a.y0, b.y1 - b.y0) + 1;
  const gap = Math.max(b.x0 - a.x1, a.x0 - b.x1);
  return (
    spanOverlap(a.y0, a.y1, b.y0, b.y1) >= 0.6 * smaller &&
    gap <= COMPANION_GAP_HEIGHTS * line.typical
  );
}

// Just above or below, the same size: the next line of a block.
function isNextRow(line, other) {
  const a = line.bounds;
  const b = other.bounds;
  const gap = Math.max(b.y0 - a.y1, a.y0 - b.y1);
  const isSameSize =
    other.typical <= 1.5 * line.typical && line.typical <= 1.5 * other.typical;
  return (
    isSameSize &&
    gap > 0 &&
    gap <= NEXT_ROW_GAP_HEIGHTS * line.typical &&
    spanOverlap(a.x0, a.x1, b.x0, b.x1) > 0
  );
}

// A line sure enough to report vouches for weaker lines beside it, whose words might not each make the grade alone.
function withCompanions(accepted, weaker) {
  const taken = [];
  for (const line of accepted) {
    for (const other of weaker) {
      if (other.taken || !(isAlongRow(line, other) || isNextRow(line, other)))
        continue;
      other.taken = true;
      other.score = Math.min(other.score, line.score);
      taken.push(other);
    }
  }
  return [...accepted, ...taken];
}

function linesWorthReporting(frame, anatomy) {
  const lines = [];
  linesInFrame(frame, CHARACTER_MODEL, (line) => {
    const plateau = hasDrawnPlateau(frame, line.contrast, line.bounds);
    const features = {
      ...line.features,
      plateau: plateau ? 1 : 0,
      deep: frame.isDeepData ? 1 : 0,
      polarity: frame.isDark ? 1 : 0,
    };
    const evidence = logisticEvidence(features);
    if (evidence < COMPANION_EVIDENCE) return;
    const { bounds, extra } = grownBounds(line);
    lines.push({
      evidence,
      score: scoreFromEvidence(evidence),
      bounds,
      typical: line.typical,
      units: line.shapes.length + extra,
      shapeCount: line.shapes.length + extra,
      plateau,
      isVertical: line.features.vertical === 1,
      onAnatomy:
        !frame.isRendered &&
        anatomyShare(anatomy, bounds) >= ANATOMY_LINE_SHARE,
    });
  });
  return lines;
}

// The lines the model weighed in an image, from both passes, but for those too weak
// even to be a companion (COMPANION_EVIDENCE): they aren't kept.
function weighedLines({
  pixels,
  width,
  height,
  samplesPerPixel = 1,
  isRendered = false,
}) {
  const prepared = prepareFrames({ pixels, width, height, samplesPerPixel });
  if (!prepared) return null;
  const { range, factor, bright, dark, hasNaN } = prepared;
  const anatomy = isRendered ? null : anatomyMap(bright);
  const passes = [bright, dark];
  passes.forEach((frame, index) => {
    frame.plateauMeaningful = hasRoomForPlateau(range);
    frame.isDeepData = hasDeepRange(range);
    frame.isRendered = isRendered;
    frame.isDark = index === 1;
  });
  // NaN is background in both passes, so with it the dark pass isn't the mirror.
  if (factor === 1 && !hasNaN) dark.mirrorOf = bright;
  return {
    factor,
    lines: [
      ...linesWorthReporting(bright, anatomy),
      ...linesWorthReporting(dark, anatomy),
    ],
  };
}

function reportedBoxes(lines, factor, width, height) {
  const accepted = lines.filter((line) => line.evidence >= MIN_EVIDENCE);
  const weaker = lines.filter((line) => line.evidence < MIN_EVIDENCE);
  const blocks = mergeIntoBlocks(
    oneLinePerText(withCompanions(accepted, weaker)),
  );
  return dropOverlaps(
    blocks.map((block) => toImageBox(block, factor, width, height)),
  );
}

// A box for every line weighedLines kept, however weak. Reporting changes lines as it
// goes, so this works on copies.
function boxesOfEveryLine(lines, factor, width, height) {
  const copies = lines.map((line) => ({ ...line, bounds: { ...line.bounds } }));
  return mergeIntoBlocks(oneLinePerText(copies)).map((block) =>
    toImageBox(block, factor, width, height),
  );
}

/**
 * Regions of the image that look like burned-in text.
 *
 * @param {object} image
 * @param {ArrayLike<number>} image.pixels
 * @param {number} image.width
 * @param {number} image.height
 * @param {number} [image.samplesPerPixel]
 * @param {boolean} [image.isRendered] a 3D rendering rather than a slice
 * @returns {{x: number, y: number, width: number, height: number, score: number, characters: number, lines: number,
 *   shapeCount: number, onAnatomy: boolean, isDrawn: boolean, isVertical: boolean,
 *   characterHeight: number}[]} in image pixels, best first. `isVertical` is a line running down the
 *   image, its letters lying on their sides
 */
export function detectBurnedInText(image) {
  const weighed = weighedLines(image);
  if (!weighed) return [];
  return reportedBoxes(
    weighed.lines,
    weighed.factor,
    image.width,
    image.height,
  );
}

// An image turned a quarter, so text lying on its side stands upright.
function turnedQuarter(image, isClockwise) {
  const { pixels, width, height, samplesPerPixel = 1 } = image;
  const turned = new pixels.constructor(pixels.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const toX = isClockwise ? height - 1 - y : y;
      const toY = isClockwise ? x : width - 1 - x;
      const from = (y * width + x) * samplesPerPixel;
      const to = (toY * height + toX) * samplesPerPixel;
      for (let s = 0; s < samplesPerPixel; s += 1) {
        turned[to + s] = pixels[from + s];
      }
    }
  }
  return { ...image, pixels: turned, width: height, height: width };
}

// A box found on a turned image, back where it lies on the image itself: a line
// running down it.
function turnedBack(box, { width, height }, isClockwise) {
  return {
    ...box,
    x: isClockwise ? box.y : width - box.y - box.height,
    y: isClockwise ? height - box.x - box.width : box.x,
    width: box.height,
    height: box.width,
    isVertical: true,
  };
}

/**
 * detectBurnedInText, with two more looks at the image turned a quarter each way.
 * Text lying on its side, as on a label sewn along a hem, is found much less often
 * as it lies than stood upright. Three times the work, so it's for the few pictures
 * of the 3D checks, not for every slice.
 *
 * @param {object} image as for detectBurnedInText
 * @returns {object[]} as detectBurnedInText returns
 */
export function detectBurnedInTextSidewaysToo(image) {
  const sideways = [true, false].flatMap((isClockwise) =>
    detectBurnedInText(turnedQuarter(image, isClockwise))
      // A line running down the turned image lies level on the image itself,
      // where the upright look has it already.
      .filter((box) => !box.isVertical)
      .map((box) => turnedBack(box, image, isClockwise)),
  );
  return dropOverlaps([...detectBurnedInText(image), ...sideways]);
}

/**
 * detectBurnedInText, and also what it weighed and turned down. A black-out wants
 * those too: a box over nothing costs little there, and a name left showing can't be
 * taken back. See features/safe-screenshot.
 *
 * @param {object} image as for detectBurnedInText
 * @returns {{boxes: object[], weakerBoxes: object[]}} `boxes` is what
 *   detectBurnedInText returns, and `weakerBoxes` covers every line weighed down to
 *   COMPANION_EVIDENCE. Lines weaker than that aren't in either.
 */
export function detectBurnedInTextAndWeakerLines(image) {
  const weighed = weighedLines(image);
  if (!weighed) return { boxes: [], weakerBoxes: [] };
  const { lines, factor } = weighed;
  const { width, height } = image;
  const weakerBoxes = boxesOfEveryLine(lines, factor, width, height);
  return { boxes: reportedBoxes(lines, factor, width, height), weakerBoxes };
}

/**
 * What the marks on the 2D and 3D panes share: which flags have a place in the
 * volume, where that place is in voxels, and what its label says.
 */

import { messages } from "@/lib/messages";

import { DECISION } from "./phiDecisions";

// On invented images, the bare box left letters showing on one image in twenty of
// those it found text on, and half this margin left none. This is double that, as
// real images are harder: the detector has only been measured as weaker on them.
const BLACKOUT_LINES_SIDEWAYS = 2;
const BLACKOUT_LINES_UP_DOWN = 1;
const BLACKOUT_FACE_MARGIN = 0.15;

export function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * A box on a slice, or through a range of slices, in voxels.
 *
 * @param {{x: number, y: number, width: number, height: number}} box
 * @param {number} kMin
 * @param {number} [kMax]
 * @returns {{i: object, j: object, k: object}} each with `min` and `max`
 */
export function pixelCoords(box, kMin, kMax = kMin) {
  return {
    i: { min: box.x, max: box.x + box.width - 1 },
    j: { min: box.y, max: box.y + box.height - 1 },
    k: { min: kMin, max: kMax },
  };
}

/**
 * What to black out for one of the detector's boxes. It goes well past the box, in
 * lines of the box's own text, because the detector can drop a letter from the end
 * of a line or miss a short line beside it.
 *
 * @param {{x: number, y: number, width: number, height: number, lines?: number}} box
 * @returns {{x: number, y: number, width: number, height: number}} may run past
 *   the image's edge, which does no harm
 */
export function blackoutBox({ x, y, width, height, lines = 1 }) {
  const line = height / Math.max(lines, 1);
  const sideways = BLACKOUT_LINES_SIDEWAYS * line;
  const upDown = BLACKOUT_LINES_UP_DOWN * line;
  return {
    x: x - sideways,
    y: y - upDown,
    width: width + 2 * sideways,
    height: height + 2 * upDown,
  };
}

function paddedRange({ min, max }) {
  const pad = (max - min + 1) * BLACKOUT_FACE_MARGIN;
  return { min: min - pad, max: max + pad };
}

/**
 * A face zone is an estimate of where a face is, in voxels, so it's blacked out
 * with room around it. May run past the volume's edge.
 *
 * @param {{i: object, j: object, k: object}} coords
 * @returns {{i: object, j: object, k: object}}
 */
export const paddedVoxelBox = ({ i, j, k }) => ({
  i: paddedRange(i),
  j: paddedRange(j),
  k: paddedRange(k),
});

function withBlackoutMargin(finding) {
  if (finding.box) return { ...finding, box: blackoutBox(finding.box) };
  return finding.voxelBox
    ? { ...finding, voxelBox: paddedVoxelBox(finding.voxelBox) }
    : finding;
}

// Text read as a marker or caption keeps its label only while the curator has
// those labels on. A safe screenshot covers everything, whatever's decided.
function isMarked(finding, snapshot) {
  if (snapshot.blackingOut) return true;
  if (finding.decision === DECISION.NOT_PHI) return false;
  return !finding.isEverydayText || snapshot.everydayTextLabeled;
}

// A caption gets no mask box, so in the auto-mask mode its label is shown beside
// the boxes, or it would be the only text on the image left unmarked.
function labeledEverydayText(snapshot) {
  if (!snapshot.everydayTextLabeled) return [];
  return snapshot.findings.filter(
    (finding) =>
      finding.isEverydayText &&
      finding.decision !== DECISION.NOT_PHI &&
      (finding.sliceBoxes || finding.voxelBox),
  );
}

/**
 * The flags with a place in the volume that the curator hasn't ruled out, or all
 * of them, with their margins, while they're being blacked out. In the auto-mask
 * mode, the mask boxes instead, with the Non-PHI text labels: a safe screenshot
 * still blacks out the flags. Non-PHI text is left out while its labels are off.
 * Nothing at all while the marks are off (the Mask page's Single mode), short of
 * a safe screenshot.
 *
 * @param {object} snapshot
 * @returns {object[]}
 */
export function shownFindings(snapshot) {
  if (snapshot.flagMarksOff && !snapshot.blackingOut) return [];
  if (snapshot.maskBoxes && !snapshot.blackingOut) {
    const boxes = snapshot.maskBoxes.filter(
      (box) => !box.removed && !box.hidden,
    );
    return [...boxes, ...labeledEverydayText(snapshot)];
  }
  const shown = snapshot.findings.filter(
    (finding) =>
      isMarked(finding, snapshot) && (finding.sliceBoxes || finding.voxelBox),
  );
  return snapshot.blackingOut ? shown.map(withBlackoutMargin) : shown;
}

/**
 * Where a flag sits in the volume, in voxels. A text region runs from its first
 * slice to its last.
 *
 * @param {object} finding from shownFindings
 * @returns {{i: object, j: object, k: object}}
 */
export function volumeCoordsOf(finding) {
  if (finding.voxelBox) return finding.voxelBox;
  const { sliceIndices, box } = finding;
  return pixelCoords(
    box,
    sliceIndices[0],
    sliceIndices[sliceIndices.length - 1],
  );
}

/**
 * A box the curator drew has a colour of its own, in place of its tone's.
 *
 * @param {HTMLElement | SVGElement} element one of the box's marks
 * @param {object} finding
 */
export function applyOwnColor(element, finding) {
  if (finding.color) element.style.setProperty("--phi-tone", finding.color);
}

const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * The colour a mark is drawn in, as the 3D renderers take one. It is read off
 * the mark itself, so a tone's colour stays written in one place, the CSS.
 *
 * @param {HTMLElement | SVGElement} element one of the box's marks
 * @returns {number[] | null} red, green and blue, each 0 to 1, or null when
 *   the mark's colour isn't a hex one
 */
export function toneRgbOf(element) {
  const tone = getComputedStyle(element).getPropertyValue("--phi-tone").trim();
  const [, digits] = HEX_COLOR.exec(tone) ?? [];
  if (!digits) return null;
  const pairs =
    digits.length === 3
      ? [...digits].map((digit) => digit + digit)
      : digits.match(/../g);
  return pairs.map((pair) => parseInt(pair, 16) / 255);
}

/**
 * @param {object} finding
 * @returns {string} what the flag's mark on the image says
 */
export function labelFor(finding) {
  const { marks } = messages.phi;
  // A box the curator drew has a name of its own.
  if (finding.isMaskBox) {
    return finding.name ?? messages.autoMask.labels[finding.kind];
  }
  if (finding.decision === DECISION.PHI) return marks.textConfirmed;
  if (finding.isEverydayText) return marks.everydayText;
  if (finding.kind === "object") return marks.object;
  return finding.kind === "face" ? marks.face : marks.text;
}

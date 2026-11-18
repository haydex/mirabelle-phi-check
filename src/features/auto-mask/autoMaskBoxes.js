/**
 * What each flag on the image becomes in the auto-mask mode: a box in voxels, with
 * room around it for what the detector can miss, and what it does to the pixels.
 *
 * Pure, and worked out again whenever the flags change, so a box follows its flag
 * as the scan finds more of it.
 */

import { Enums } from "@/features/presentationSlice";
import { DECISION } from "@/features/phi/phiDecisions";
import {
  blackoutBox,
  paddedVoxelBox,
  pixelCoords,
} from "@/features/phi/phiMarkGeometry";

export const BOX_KIND = Object.freeze({
  TEXT: "text",
  FACE: "face",
  ADDED: "added",
});

// A box the curator draws gets a colour of its own, to tell it from the others on
// every pane and in the panel's list. They keep clear of the colours that already
// mean something on the image: a flag's rose, orange and sky, and the submitted
// mask's amber.
export const DRAWN_BOX_COLORS = Object.freeze([
  "#4ade80",
  "#a78bfa",
  "#2dd4bf",
  "#e879f9",
  "#bef264",
  "#60a5fa",
]);

const { BLACKOUT, MASK } = Enums.FunctionOptions;
const { CUBOID, CYLINDER } = Enums.FormOptions;

// Text is blacked out. A face is masked as a curator would by hand: blacking out
// a head-sized box would take the brain with it.
const TEXT_MASKING = { maskFunction: BLACKOUT, maskForm: CUBOID };
const FACE_MASKING = { maskFunction: MASK, maskForm: CYLINDER };

// Text found on a slice can also be on the slices either side, and a box one
// slice thick isn't one the server can apply to a volume.
const TEXT_SLICE_MARGIN = 1;

// Region boxes and merged slice boxes keep no line count, and a block of several
// lines would otherwise count as one tall line, with a margin to match.
function lineCount(region) {
  const counts = [...region.sliceBoxes.values()].map((box) => box.lines ?? 1);
  return Math.max(1, ...counts);
}

function textCoords(region, volumetric) {
  const margin = volumetric ? TEXT_SLICE_MARGIN : 0;
  const { sliceIndices } = region;
  return pixelCoords(
    blackoutBox({ ...region.box, lines: lineCount(region) }),
    sliceIndices[0] - margin,
    sliceIndices[sliceIndices.length - 1] + margin,
  );
}

function fitRange({ min, max }, size) {
  return {
    min: Math.max(Math.floor(min), 0),
    max: size ? Math.min(Math.ceil(max), size - 1) : Math.ceil(max),
  };
}

// Margins can run past the image, which the server would be asked to mask.
function fitToImage({ i, j, k }, { imageSize, sliceCount }) {
  return {
    i: fitRange(i, imageSize?.width),
    j: fitRange(j, imageSize?.height),
    k: fitRange(k, sliceCount),
  };
}

function textBoxes(finding, frame) {
  const regions = finding.restRegions ?? [finding];
  return regions.map((region, index) => ({
    id: finding.restRegions ? `${finding.id}:${index}` : finding.id,
    kind: BOX_KIND.TEXT,
    coords: fitToImage(textCoords(region, frame.volumetric), frame),
    ...TEXT_MASKING,
  }));
}

// A hit on the flattened views is text too, and a face zone is its own kind.
function voxelBoxes(finding, frame) {
  const isFace = finding.kind === "face";
  return [
    {
      id: finding.id,
      kind: isFace ? BOX_KIND.FACE : BOX_KIND.TEXT,
      coords: fitToImage(paddedVoxelBox(finding.voxelBox), frame),
      ...(isFace ? FACE_MASKING : TEXT_MASKING),
    },
  ];
}

function boxesOfFinding(finding, frame) {
  if (finding.kind === "burned-in-text") return textBoxes(finding, frame);
  const hasVolumePlace =
    (finding.kind === "face" || finding.kind === "projection-text") &&
    finding.voxelBox;
  return hasVolumePlace ? voxelBoxes(finding, frame) : [];
}

/**
 * @param {object[]} findings from the PHI store
 * @param {{volumetric: boolean, imageSize: object | null, sliceCount: number}} frame
 * @returns {object[]} a box for each flag with a place on the image, whether or not
 *   it's been ruled out. Text that reads as a marker or caption gets none.
 */
export function boxesFromFindings(findings, frame) {
  return findings
    .filter((finding) => finding.severity !== "note")
    .flatMap((finding) =>
      boxesOfFinding(finding, frame).map((box) => ({
        ...box,
        findingId: finding.id,
        severity: finding.severity,
        removed: finding.decision === DECISION.NOT_PHI,
      })),
    );
}

/**
 * Whether a box has no depth on some axis, which the server can't apply to a
 * volume: its size in millimetres would be zero.
 *
 * @param {{i: object, j: object, k: object}} coords
 * @returns {boolean}
 */
export function isFlatBox({ i, j, k }) {
  return i.min === i.max || j.min === j.max || k.min === k.max;
}

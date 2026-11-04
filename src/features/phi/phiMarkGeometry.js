/**
 * What the marks on the 2D and 3D panes share: which flags have a place in the
 * volume, where that place is in voxels, and what its label says.
 */

import { messages } from "@/lib/messages";

import { DECISION } from "./phiDecisions";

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
 * The flags with a place in the volume that the curator hasn't ruled out.
 *
 * @param {object} snapshot
 * @returns {object[]}
 */
export function shownFindings(snapshot) {
  return snapshot.findings.filter(
    (finding) =>
      finding.decision !== DECISION.NOT_PHI &&
      (finding.sliceBoxes || finding.voxelBox),
  );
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
 * @param {object} finding
 * @returns {string} what the flag's mark on the image says
 */
export function labelFor(finding) {
  const { marks } = messages.phi;
  if (finding.decision === DECISION.PHI) return marks.textConfirmed;
  return finding.kind === "face" ? marks.face : marks.text;
}

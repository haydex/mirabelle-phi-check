/**
 * The mask selections of exams Mirabelle's own engine shows.
 *
 * A selection is one box of voxels: { i, j, k }, each with a `min` and a
 * `max` voxel, or nothing. With Cornerstone the box is the bounds of a
 * painted labelmap volume. The box is all the Mask page ever reads of it,
 * so here it is kept as itself, with no labelmap behind it.
 *
 * A selection is known by the id the page gave it (the "segmentation id",
 * in Cornerstone's words), and every change is announced under the name
 * Cornerstone's selections use (selectionEvents.SELECTION_CHANGED_EVENT).
 */
import { announce } from "../events";
import { SELECTION_CHANGED_EVENT } from "./selectionEvents";

const AXES = Object.freeze(["i", "j", "k"]);

// id → { dimensions, volumeId, bounds }. A stack's selection has neither
// dimensions nor a volume: its images needn't share a size.
const selections = new Map();

const copyOf = (bounds) =>
  Object.fromEntries(
    AXES.map((axis) => [
      axis,
      { min: bounds[axis].min, max: bounds[axis].max },
    ]),
  );

// Held to the voxels the volume has. A stack's selection is taken as it
// is: each rectangle was held to the image it was drawn on.
function withinVolume(bounds, dimensions) {
  if (!dimensions) return copyOf(bounds);
  const held = (voxel, count) => Math.max(0, Math.min(voxel, count - 1));
  return Object.fromEntries(
    AXES.map((axis, index) => [
      axis,
      {
        min: held(bounds[axis].min, dimensions[index]),
        max: held(bounds[axis].max, dimensions[index]),
      },
    ]),
  );
}

function unionOf(a, b) {
  return Object.fromEntries(
    AXES.map((axis) => [
      axis,
      {
        min: Math.min(a[axis].min, b[axis].min),
        max: Math.max(a[axis].max, b[axis].max),
      },
    ]),
  );
}

const announceChanged = (segmentationId) =>
  announce(SELECTION_CHANGED_EVENT, { segmentationId });

/**
 * Start an empty selection, for a volume or for a stack.
 *
 * @param {string} segmentationId
 * @param {object} exam
 * @param {number[]} [exam.dimensions] A volume's voxels along each axis.
 *   Left out for a stack.
 * @param {string} [exam.volumeId] The volume's id.
 */
export function createSelection(segmentationId, { dimensions, volumeId }) {
  selections.set(segmentationId, {
    dimensions: dimensions ? [...dimensions] : null,
    volumeId,
    bounds: null,
  });
}

/** Forget a selection. Nothing is announced: the page is done with it. */
export function removeSelection(segmentationId) {
  selections.delete(segmentationId);
}

export function removeAllSelections() {
  selections.clear();
}

export const hasSelection = (segmentationId) => selections.has(segmentationId);

/** The selected box, or null when nothing is selected (or it isn't known). */
export function selectionBounds(segmentationId) {
  const bounds = selections.get(segmentationId)?.bounds;
  return bounds ? copyOf(bounds) : null;
}

/**
 * The voxels along each axis of the volume a selection is on. Undefined for
 * a stack's selection, or one that isn't known.
 */
export function selectionDimensions(segmentationId) {
  const dimensions = selections.get(segmentationId)?.dimensions;
  return dimensions ? [...dimensions] : undefined;
}

/** The volume a selection is on. */
export const selectionVolumeId = (segmentationId) =>
  selections.get(segmentationId)?.volumeId;

/**
 * Make the selection this box, or empty it with null.
 *
 * @returns {boolean} Whether there was such a selection to change.
 */
export function setSelectionBounds(segmentationId, bounds) {
  const selection = selections.get(segmentationId);
  if (!selection) return false;
  selection.bounds = bounds ? withinVolume(bounds, selection.dimensions) : null;
  announceChanged(segmentationId);
  return true;
}

/**
 * Grow the selection to take in a newly drawn box, as painting more voxels
 * grows a labelmap's bounds.
 *
 * @returns {boolean} Whether there was such a selection to grow.
 */
export function addToSelection(segmentationId, drawn) {
  const selection = selections.get(segmentationId);
  if (!selection) return false;
  const held = withinVolume(drawn, selection.dimensions);
  selection.bounds = selection.bounds ? unionOf(selection.bounds, held) : held;
  announceChanged(segmentationId);
  return true;
}

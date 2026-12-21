/**
 * The auto-mask mode's edits: the boxes curators added and the ones they reshaped,
 * per exam, with undo and redo.
 *
 * A detected box isn't stored. It's worked out from the PHI check's flags (see
 * autoMaskBoxes), so boxes appear as the scan finds them, and removing one is that
 * flag's own "Not PHI" decision, which shows everywhere the flag does and survives
 * a reload. Added boxes and reshaped ones last as long as the tab, like the drafts
 * in lib/maskDrafts, and share its slice numbering so a change of Decimate doesn't
 * move them.
 */

import { useSyncExternalStore } from "react";

import { DECISION } from "@/features/phi/phiDecisions";
import {
  decideFinding,
  getPhiSnapshot,
  refreshMaskBoxes,
  selectFindingInPlace,
  setMaskBoxSource,
} from "@/features/phi/phiStore";
import { isCheckRunning } from "@/features/phi/phiStatus";
import { fromSeriesSlices, toSeriesSlices } from "@/lib/maskDrafts";
import { messages } from "@/lib/messages";

import {
  BOX_KIND,
  DRAWN_BOX_COLORS,
  boxesFromFindings,
  isFlatBox,
} from "./autoMaskBoxes";

// A rectangle drawn on one slice has no depth. Each side of it gets this much, so
// it's a box the server can apply; the other panes can stretch it from there.
const DRAWN_BOX_HALF_DEPTH = 1;

const AXES = ["i", "j", "k"];

// The longest name a curator can give a box: its label has to fit over the box.
export const BOX_NAME_MAX_LENGTH = 24;

// Per exam: { added: [box], edits: Map(box id -> coords) }, where an added box is
// {id, coords, color, drawnAxis, number, name?, hiddenByCurator?}.
const drafts = new Map();
const historyListeners = new Set();
let exam = null;
let view = { visible: true, opacity: 0.5, editable: false, effect: null };
// Whether the PHI check's flags get boxes (the Auto PHI masks switch). Off, the
// boxes are only the ones the curator drew.
let detects = true;
// The box being dragged: every pane follows it, and nothing is saved until release.
let liveEdit = null;
let past = [];
let future = [];
// The exam the undo steps belong to. They outlast a switch to Single and back,
// as the boxes themselves do, and go when another exam opens.
let historyIec = null;
let history = { canUndo: false, canRedo: false, undoSteps: 0, redoSteps: 0 };
let nextAddedId = 1;

function publishHistory() {
  const undoSteps = past.length;
  const redoSteps = future.length;
  if (undoSteps === history.undoSteps && redoSteps === history.redoSteps) {
    return;
  }
  history = {
    canUndo: undoSteps > 0,
    canRedo: redoSteps > 0,
    undoSteps,
    redoSteps,
  };
  historyListeners.forEach((listener) => listener());
}

function draftOf(iec) {
  if (!drafts.has(iec)) drafts.set(iec, { added: [], edits: new Map() });
  return drafts.get(iec);
}

const toLoadedSlices = (coords) => fromSeriesSlices(coords, exam.sourceIndices);
const toStoredSlices = (coords) => toSeriesSlices(coords, exam.sourceIndices);

function displayedCoords(box) {
  if (liveEdit?.id === box.id) return liveEdit.coords;
  const edited = draftOf(exam.iec).edits.get(box.id);
  return edited ? toLoadedSlices(edited) : box.coords;
}

// The stack's marks place a box by slice, as they do the detector's.
function stackPlacement({ i, j, k }) {
  const box = {
    x: i.min,
    y: j.min,
    width: i.max - i.min + 1,
    height: j.max - j.min + 1,
  };
  const sliceIndices = [];
  for (let slice = k.min; slice <= k.max; slice += 1) sliceIndices.push(slice);
  return {
    sliceIndices,
    sliceBoxes: new Map(sliceIndices.map((slice) => [slice, box])),
  };
}

// What the Result preview paints in a box: the panel's settings, except that a
// detected box brings its own function and shape, as it does on Accept.
function effectOf(box) {
  if (!view.effect) return null;
  return {
    ...view.effect,
    fn: box.maskFunction ?? view.effect.fn,
    form: box.maskForm ?? view.effect.form,
  };
}

function toShownBox(box, scanning) {
  const coords = displayedCoords(box);
  const isAdded = box.kind === BOX_KIND.ADDED;
  return {
    ...box,
    isMaskBox: true,
    coords,
    voxelBox: coords,
    ...(exam.volumetric ? null : stackPlacement(coords)),
    // Moving a detected box mid-scan would be undone by the next slice's results.
    editable: view.editable && (isAdded || !scanning),
    hidden: !view.visible || Boolean(box.hiddenByCurator),
    fillOpacity: view.opacity,
    effect: effectOf(box),
  };
}

function addedBoxes() {
  return draftOf(exam.iec).added.map(({ coords, ...box }) => ({
    ...box,
    name: box.name ?? messages.autoMask.addedName(box.number),
    kind: BOX_KIND.ADDED,
    severity: BOX_KIND.ADDED,
    coords: toLoadedSlices(coords),
    removed: false,
  }));
}

/** Everything the marks and the Accept button need to know about the boxes. */
function maskBoxesFor(findings, { imageSize, sliceCount, scanning }) {
  if (!exam) return [];
  const frame = { imageSize, sliceCount, volumetric: exam.volumetric };
  const detected = detects ? boxesFromFindings(findings, frame) : [];
  return [...detected, ...addedBoxes()].map((box) => toShownBox(box, scanning));
}

function runStep(step) {
  step.apply();
  past.push(step);
  future = [];
  publishHistory();
  refreshMaskBoxes();
}

function forgetHistory() {
  past = [];
  future = [];
  publishHistory();
}

/** Start the mode on the exam being loaded, or on going back to Multi. */
export function startAutoMask({ iec, volumetric, sourceIndices }) {
  exam = { iec: String(iec), volumetric, sourceIndices };
  liveEdit = null;
  if (historyIec !== exam.iec) {
    historyIec = exam.iec;
    forgetHistory();
  }
  setMaskBoxSource(maskBoxesFor);
}

export function stopAutoMask() {
  exam = null;
  liveEdit = null;
  setMaskBoxSource(null);
}

/**
 * How the boxes look, and whether they can be moved (only under the selection tool).
 *
 * @param {{visible: boolean, opacity: number, editable: boolean,
 *   effect: {fn: string, form: string, noise: number, fill: number} | null}} next
 *   `effect` is the Mask panel's Result preview, or null while it's off
 */
export function setAutoMaskView(next) {
  view = next;
  refreshMaskBoxes();
}

/**
 * Say whether the PHI check's flags get boxes too (Auto PHI masks), or only the
 * rectangles the curator draws.
 *
 * @param {boolean} on
 */
export function setMaskBoxDetection(on) {
  if (detects === on) return;
  detects = on;
  refreshMaskBoxes();
}

/** Drop what the curator added and reshaped on an exam they've finished with. */
export function forgetAutoMaskDraft(iec) {
  if (iec == null) return;
  drafts.delete(String(iec));
  // Its steps would act on the boxes just dropped.
  if (historyIec === String(iec)) forgetHistory();
}

/** Whether any exam has boxes the curator added or reshaped and hasn't accepted. */
export function hasAutoMaskDrafts() {
  return [...drafts.values()].some(
    ({ added, edits }) => added.length > 0 || edits.size > 0,
  );
}

function withDepth(bounds, dimensions) {
  if (!dimensions) return bounds;
  const deepen = (range, size) =>
    range.min === range.max
      ? {
          min: Math.max(range.min - DRAWN_BOX_HALF_DEPTH, 0),
          max: Math.min(range.max + DRAWN_BOX_HALF_DEPTH, size - 1),
        }
      : range;
  return {
    i: deepen(bounds.i, dimensions[0]),
    j: deepen(bounds.j, dimensions[1]),
    k: deepen(bounds.k, dimensions[2]),
  };
}

// The first colour no box on the exam is using, so removing a box frees its colour.
function unusedColor(added) {
  const used = new Set(added.map(({ color }) => color));
  return (
    DRAWN_BOX_COLORS.find((color) => !used.has(color)) ??
    DRAWN_BOX_COLORS[added.length % DRAWN_BOX_COLORS.length]
  );
}

// The lowest number no box on the exam has, so "Box 2" comes back after it's removed.
function unusedNumber(added) {
  const used = new Set(added.map(({ number }) => number));
  let number = 1;
  while (used.has(number)) number += 1;
  return number;
}

// The slice direction of the pane a rectangle was drawn on.
const flatAxisOf = (bounds) =>
  AXES.find((axis) => bounds[axis].min === bounds[axis].max);

const overlaps = (a, b) =>
  AXES.every(
    (axis) => a[axis].min <= b[axis].max && b[axis].min <= a[axis].max,
  );

function unionOf(a, b) {
  const span = (axis) => ({
    min: Math.min(a[axis].min, b[axis].min),
    max: Math.max(a[axis].max, b[axis].max),
  });
  return { i: span("i"), j: span("j"), k: span("k") };
}

// Still only as deep as it was drawn, so the other panes show it as a line.
function isStillFlat(box, coords) {
  const { min, max } = coords[box.drawnAxis];
  return max - min <= 2 * DRAWN_BOX_HALF_DEPTH;
}

// A rectangle drawn across that line from another pane is the curator giving the
// box its depth, as two rectangles make one selection outside this mode. Once a
// box has depth its handles are easy to reach, and a rectangle is a new box again.
function flatBoxCrossedBy(bounds) {
  // A stack has one pane, so there's no other side to draw a box from.
  if (!exam.volumetric) return undefined;
  const drawnAxis = flatAxisOf(bounds);
  return addedBoxes()
    .reverse()
    .map((box) => ({ box, coords: displayedCoords(box) }))
    .find(
      ({ box, coords }) =>
        box.drawnAxis &&
        box.drawnAxis !== drawnAxis &&
        isStillFlat(box, coords) &&
        overlaps(bounds, coords),
    );
}

/**
 * Add a box for a rectangle the curator drew, or give depth to the flat box it
 * was drawn across.
 *
 * @param {{i: object, j: object, k: object}} bounds
 * @param {number[]} [dimensions] the volume's, to give a flat rectangle some depth
 */
export function addDrawnBox(bounds, dimensions) {
  const crossed = flatBoxCrossedBy(bounds);
  if (crossed) {
    commitMaskBoxEdit(crossed.box, unionOf(crossed.coords, bounds));
    selectFindingInPlace(crossed.box.id);
    return;
  }
  const draft = draftOf(exam.iec);
  const box = {
    id: `added:${nextAddedId}`,
    coords: toStoredSlices(withDepth(bounds, dimensions)),
    color: unusedColor(draft.added),
    number: unusedNumber(draft.added),
    drawnAxis: flatAxisOf(bounds),
  };
  nextAddedId += 1;
  runStep({
    apply: () => draft.added.push(box),
    revert: () => {
      draft.added = draft.added.filter(({ id }) => id !== box.id);
    },
  });
  selectFindingInPlace(box.id);
}

// Undoing a step acts on the flag's decision, which the panel can also change, so
// each direction looks at where the flag stands now.
function setFlagRemoved(findingId, removed) {
  const flag = getPhiSnapshot().findings.find(({ id }) => id === findingId);
  if (!flag) return;
  if ((flag.decision === DECISION.NOT_PHI) !== removed) {
    decideFinding(findingId, DECISION.NOT_PHI, { advance: false });
  }
}

function removeAddedBox(box) {
  const draft = draftOf(exam.iec);
  const index = draft.added.findIndex(({ id }) => id === box.id);
  if (index < 0) return;
  const [stored] = draft.added.slice(index, index + 1);
  runStep({
    apply: () => draft.added.splice(index, 1),
    revert: () => draft.added.splice(index, 0, stored),
  });
}

/** Remove every box the curator drew, in one step. Detected boxes stay. */
export function removeAddedBoxes() {
  if (!exam) return;
  const draft = draftOf(exam.iec);
  const { added } = draft;
  if (added.length === 0) return;
  runStep({
    apply: () => {
      draft.added = [];
    },
    revert: () => {
      draft.added = added;
    },
  });
}

/**
 * Move an added box to another place in the list, beside another added box.
 * One step to undo.
 *
 * @param {string} movedId the box being moved
 * @param {string} targetId the box it's dropped on
 * @param {boolean} after below the target, not above it
 */
export function moveAddedBox(movedId, targetId, after) {
  if (!exam || movedId === targetId) return;
  const draft = draftOf(exam.iec);
  const before = draft.added;
  const moved = before.find(({ id }) => id === movedId);
  if (!moved) return;
  const reordered = before.filter((box) => box !== moved);
  const targetIndex = reordered.findIndex(({ id }) => id === targetId);
  if (targetIndex < 0) return;
  reordered.splice(after ? targetIndex + 1 : targetIndex, 0, moved);
  if (reordered.every((box, index) => box === before[index])) return;
  runStep({
    apply: () => {
      draft.added = reordered;
    },
    revert: () => {
      draft.added = before;
    },
  });
}

const storedAddedBox = (box) =>
  draftOf(exam.iec).added.find(({ id }) => id === box.id);

/**
 * Give an added box the name the curator typed. An empty name, or its numbered
 * one typed back, returns it to "Mask N".
 *
 * @param {object} box from the snapshot's maskBoxes
 * @param {string} typedName
 */
export function renameAddedBox(box, typedName) {
  const stored = storedAddedBox(box);
  if (!stored) return;
  const trimmed = typedName.trim().slice(0, BOX_NAME_MAX_LENGTH);
  const numbered = messages.autoMask.addedName(stored.number);
  const before = stored.name;
  const after = trimmed && trimmed !== numbered ? trimmed : undefined;
  if (after === before) return;
  runStep({
    apply: () => {
      stored.name = after;
    },
    revert: () => {
      stored.name = before;
    },
  });
}

/**
 * Hide one added box on the image, or show it again. The box is still there: it
 * stays in the list and still counts for Accept. Not a step to undo, like the
 * mask's own show and hide.
 *
 * @param {object} box from the snapshot's maskBoxes
 * @param {boolean} hidden
 */
export function setAddedBoxHidden(box, hidden) {
  const stored = storedAddedBox(box);
  if (!stored) return;
  stored.hiddenByCurator = hidden;
  refreshMaskBoxes();
}

/**
 * Take a box away: an added box goes, a detected one's flag becomes "Not PHI".
 *
 * @param {object} box from the snapshot's maskBoxes
 */
export function removeMaskBox(box) {
  if (box.kind === BOX_KIND.ADDED) {
    removeAddedBox(box);
    return;
  }
  runStep({
    apply: () => setFlagRemoved(box.findingId, true),
    revert: () => setFlagRemoved(box.findingId, false),
  });
}

/** For the Delete key: remove the box the curator last chose. */
export function removeSelectedMaskBox() {
  const { selectedId, maskBoxes } = getPhiSnapshot();
  const box = maskBoxes?.find(({ id }) => id === selectedId);
  if (box && !box.removed) removeMaskBox(box);
}

// A stack's panes work on one image, so they keep the box's own slices.
function withBoxSlices(box, coords) {
  return exam.volumetric ? coords : { ...coords, k: box.coords.k };
}

/** Show a box where it's being dragged to, in every pane. */
export function previewMaskBoxEdit(box, coords) {
  liveEdit = { id: box.id, coords: withBoxSlices(box, coords) };
  refreshMaskBoxes();
}

/** Keep a dragged box where it was let go. */
export function commitMaskBoxEdit(box, coords) {
  const { edits } = draftOf(exam.iec);
  const before = edits.get(box.id);
  const after = toStoredSlices(withBoxSlices(box, coords));
  liveEdit = null;
  runStep({
    apply: () => edits.set(box.id, after),
    revert: () => (before ? edits.set(box.id, before) : edits.delete(box.id)),
  });
}

export function cancelMaskBoxEdit() {
  liveEdit = null;
  refreshMaskBoxes();
}

/**
 * Remove the boxes the curator added and put reshaped boxes back as detected.
 * Boxes removed as not PHI stay removed: that's a decision about the flag.
 */
export function clearCuratorBoxes() {
  // The C key can land before the exam's frames are in.
  if (!exam) return;
  const draft = draftOf(exam.iec);
  const { added, edits } = draft;
  if (added.length === 0 && edits.size === 0) return;
  runStep({
    apply: () => {
      draft.added = [];
      draft.edits = new Map();
    },
    revert: () => {
      draft.added = added;
      draft.edits = edits;
    },
  });
}

export function undoAutoMask() {
  const step = past.pop();
  if (!step) return;
  step.revert();
  future.unshift(step);
  publishHistory();
  refreshMaskBoxes();
}

export function redoAutoMask() {
  const step = future.shift();
  if (!step) return;
  step.apply();
  past.push(step);
  publishHistory();
  refreshMaskBoxes();
}

function subscribeHistory(listener) {
  historyListeners.add(listener);
  return () => historyListeners.delete(listener);
}

/**
 * @returns {{canUndo: boolean, canRedo: boolean, undoSteps: number,
 *   redoSteps: number}}
 */
export function useAutoMaskHistory() {
  return useSyncExternalStore(subscribeHistory, () => history);
}

/**
 * What Accept can do with the boxes as they stand.
 *
 * @param {boolean} volumetric
 * @returns {{box: object} | {problem: string}} `problem` is what to tell the curator
 */
export function boxToAccept(volumetric) {
  const snapshot = getPhiSnapshot();
  // Only a scan that can still add boxes has to be waited for.
  if (detects && isCheckRunning(snapshot)) {
    return { problem: messages.autoMask.scanStillRunning };
  }
  const kept = (snapshot.maskBoxes ?? []).filter((box) => !box.removed);
  if (kept.length === 0) {
    return { problem: messages.maskValidation.emptySelection };
  }
  if (kept.length > 1) {
    return { problem: messages.autoMask.oneBoxOnly(kept.length) };
  }
  const [box] = kept;
  if (volumetric && isFlatBox(box.coords)) {
    return { problem: messages.maskValidation.notABox };
  }
  return { box };
}

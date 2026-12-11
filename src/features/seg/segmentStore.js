/**
 * The segments of the SEG on screen, and what the curator has done to them in
 * the Segments panel: which are shown, their colours, which were removed, how
 * the overlay is drawn, and what the 3D pane shows.
 *
 * The exam's page opens it once the SEG is loaded and closes it when the exam
 * goes. The panel reads it, the slice panes are changed from here, and the 3D
 * pane draws the shapes built here (see segmentSurfaces).
 *
 * Nothing here changes the SEG itself: a removed segment is hidden everywhere
 * and off the list until it is restored or the exam is opened again.
 */

import { useSyncExternalStore } from "react";
import { cache } from "@/engine";
import { stockSegmentColour } from "@/engine/labels/segmentColours";

import { describeError } from "@/lib/describeError";
import {
  isBoolean,
  isNumberBetween,
  readSavedChoice,
  saveChoice,
} from "@/lib/savedChoice";

import {
  colorSegmentInPanes,
  scrollPanesTo,
  showSegmentInPanes,
  styleSegmentations,
  syncPane,
} from "./segmentPanes";
import {
  boxCenter,
  findSegmentBoxes,
  labelmapSlices,
  shapeOfSegment,
} from "./segmentShapes";

/** How the 3D pane draws the body around the segments. */
export const BODY = Object.freeze({
  SOLID: "solid",
  FADED: "faded",
  HIDDEN: "hidden",
});

// The share of the volume's opacity each choice leaves. Opacity is per
// millimetre of tissue a ray crosses, so a body only starts to be seen through
// near 1%: at 0.01 about a third of the light gets through 150 mm of tissue.
const BODY_OPACITY = {
  [BODY.SOLID]: 1,
  [BODY.FADED]: 0.01,
  [BODY.HIDDEN]: 0,
};

export const SHAPES = Object.freeze({
  IDLE: "idle",
  BUILDING: "building",
  READY: "ready",
  FAILED: "failed",
});

const NO_SHAPES = Object.freeze({
  status: SHAPES.IDLE,
  done: 0,
  total: 0,
  // Segment indices no shape could be built for.
  missing: [],
});

// How segments are drawn and how the body around them shows in 3D: the same
// for every exam, and kept in this browser.
const LOOK_KEY = "mirabelle.seg.look";
const BODY_KEY = "mirabelle.seg.body";
const DEFAULT_LOOK = Object.freeze({
  fillOpacity: 0.5,
  outline: true,
  shownIn3d: true,
});
const isLook = (value) =>
  isNumberBetween(0, 1)(value?.fillOpacity) &&
  isBoolean(value.outline) &&
  isBoolean(value.shownIn3d);

let look = readSavedChoice(LOOK_KEY, DEFAULT_LOOK, isLook);
let body = readSavedChoice(BODY_KEY, BODY.FADED, (value) =>
  Object.values(BODY).includes(value),
);

const closedState = () => ({
  open: false,
  segmentationIds: [],
  volumeId: null,
  segments: [],
  // Where each segment is in the patient, by segment index.
  centers: {},
  body,
  shapes: NO_SHAPES,
  look,
});

let state = closedState();
const listeners = new Set();

// Every open and close starts a new run; work still going on from an earlier
// run is dropped when it comes back.
let run = 0;
// Per segmentation: its slices, and the voxel box around each of its segments.
let labelmaps = null;
// The shapes built so far, by "<segmentationId>:<segmentIndex>".
const meshes = new Map();
// 3D panes on screen. Shapes are only built when one will draw them.
let viewers3d = 0;

function setState(change) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getSegmentState = () => state;

/**
 * The shapes built so far, each `{ index, points, normals }` with its
 * triangles as shapeOfSegment gives them (`triangles` or `polys`).
 */
export const getSegmentMeshes = () => meshes;

export function useSegments() {
  return useSyncExternalStore(subscribe, getSegmentState);
}

/**
 * The share of its opacity the 3D volume is drawn at. The body stays solid
 * until there is a segment inside it to see, so a SEG whose shapes can't be
 * built looks like any other exam.
 */
function bodyOpacity() {
  const shapesDrawn = state.shapes.done - state.shapes.missing.length;
  const fadesBody = state.open && state.look.shownIn3d && shapesDrawn > 0;
  return fadesBody ? BODY_OPACITY[state.body] : 1;
}

export function useBodyOpacity() {
  return useSyncExternalStore(subscribe, bodyOpacity);
}

// Cornerstone's stock colours, which the engine keeps a copy of so the list
// reads the same whichever engine draws the SEG.
const stockColor = (index) => [...stockSegmentColour(index)];

// The SEG's segments as the panel lists them. The loader marks the empty
// entries a SEG can start with to be skipped.
function listedSegments(loaded) {
  const byIndex = new Map();
  for (const segment of loaded) {
    if (segment.skip || byIndex.has(segment.segmentIndex)) continue;
    byIndex.set(segment.segmentIndex, {
      index: segment.segmentIndex,
      label: segment.label,
      color: stockColor(segment.segmentIndex),
      recolored: false,
      visible: true,
      removed: false,
    });
  }
  return [...byIndex.values()];
}

const isDrawn = (segment) => segment.visible && !segment.removed;

function setShapes(change) {
  setState({ shapes: { ...state.shapes, ...change } });
}

function shapeJobs() {
  const listed = new Set(state.segments.map((segment) => segment.index));
  return labelmaps.flatMap(({ segmentationId, slices, boxes }) =>
    [...boxes]
      .filter(([index]) => listed.has(index))
      .map(([index, box]) => ({ segmentationId, slices, index, box })),
  );
}

async function buildShape(volume, job) {
  try {
    return await shapeOfSegment(volume, job.slices, job.index, job.box);
  } catch (error) {
    console.warn(
      "[segmentStore] no 3D shape for a segment:",
      describeError(error),
    );
    return null;
  }
}

async function buildShapes(thisRun) {
  const volume = cache.getVolume(state.volumeId);
  const jobs = volume ? shapeJobs() : [];
  setShapes({
    status: SHAPES.BUILDING,
    done: 0,
    total: jobs.length,
    missing: [],
  });

  for (const job of jobs) {
    const mesh = await buildShape(volume, job);
    if (thisRun !== run) return;
    if (mesh) {
      meshes.set(`${job.segmentationId}:${job.index}`, {
        index: job.index,
        ...mesh,
      });
    }
    setShapes({
      done: state.shapes.done + 1,
      missing: mesh
        ? state.shapes.missing
        : [...state.shapes.missing, job.index],
    });
  }
  const builtAny = meshes.size > 0 || jobs.length === 0;
  setShapes({ status: builtAny ? SHAPES.READY : SHAPES.FAILED });
}

function buildShapesIfWanted() {
  const wanted =
    state.open &&
    state.look.shownIn3d &&
    viewers3d > 0 &&
    labelmaps !== null &&
    state.shapes.status === SHAPES.IDLE;
  if (!wanted) return;

  const thisRun = run;
  buildShapes(thisRun).catch((error) => {
    if (thisRun !== run) return;
    console.warn(
      "[segmentStore] building the 3D shapes stopped:",
      describeError(error),
    );
    setShapes({ status: SHAPES.FAILED });
  });
}

// Finds each segment in the volume: where the panes go for it, and the box its
// shape is built from.
async function locateSegments(thisRun) {
  const volume = cache.getVolume(state.volumeId);
  if (!volume) return;

  const found = [];
  const centers = {};
  for (const segmentationId of state.segmentationIds) {
    const slices = labelmapSlices(segmentationId, volume);
    if (!slices) continue;
    const boxes = await findSegmentBoxes(slices, volume.dimensions[0]);
    if (thisRun !== run) return;
    found.push({ segmentationId, slices, boxes });
    boxes.forEach((box, index) => {
      centers[index] ??= boxCenter(volume, box);
    });
  }

  labelmaps = found;
  setState({ centers });
  buildShapesIfWanted();
}

/**
 * Starts the panel for a SEG that has just loaded.
 * @param {object} seg
 * @param {string[]} seg.segmentationIds the SEG's Cornerstone segmentations
 * @param {object[]} seg.segments its segments, as loadSEGSegmentation lists them
 * @param {string} seg.volumeId the volume the SEG is drawn over
 */
export function openSegments({ segmentationIds, segments, volumeId }) {
  run += 1;
  labelmaps = null;
  meshes.clear();
  setState({
    ...closedState(),
    open: true,
    segmentationIds,
    volumeId,
    segments: listedSegments(segments),
  });
  styleSegmentations(segmentationIds, look);

  const thisRun = run;
  locateSegments(thisRun).catch((error) => {
    if (thisRun !== run) return;
    console.warn(
      "[segmentStore] couldn't find the segments in the volume:",
      describeError(error),
    );
    setShapes({ status: SHAPES.FAILED });
  });
}

/** The exam is going: forget its segments and free their shapes. */
export function closeSegments() {
  if (!state.open) return;
  run += 1;
  labelmaps = null;
  meshes.clear();
  setState(closedState());
}

/**
 * A 3D pane is on screen and will draw the shapes.
 * @returns {() => void} call when that pane goes
 */
export function watchShapes() {
  viewers3d += 1;
  buildShapesIfWanted();
  return () => {
    viewers3d -= 1;
  };
}

/** A slice pane has set up its segmentations: give it the panel's choices. */
export function syncSegmentPane(viewportId) {
  if (state.open) syncPane(viewportId, state);
}

function changeSegments(change) {
  const before = state.segments;
  const segments = before.map((segment) => ({
    ...segment,
    ...change(segment),
  }));
  setState({ segments });
  segments.forEach((segment, at) => {
    if (isDrawn(segment) !== isDrawn(before[at])) {
      showSegmentInPanes(
        state.segmentationIds,
        segment.index,
        isDrawn(segment),
      );
    }
  });
}

const only = (index, change) => (segment) =>
  segment.index === index ? change : {};

export function setSegmentVisible(index, visible) {
  changeSegments(only(index, { visible }));
}

/** Shows or hides every segment on the list. */
export function setAllSegmentsVisible(visible) {
  changeSegments(() => ({ visible }));
}

/** Shows this segment and hides the others. */
export function showOnlySegment(index) {
  changeSegments((segment) => ({ visible: segment.index === index }));
}

/** Takes a segment out of the panes and off the list, for this visit. */
export function removeSegment(index) {
  changeSegments(only(index, { removed: true }));
}

export function restoreRemovedSegments() {
  changeSegments(() => ({ removed: false }));
}

/** @param {number[]} color [r, g, b], 0-255 */
export function setSegmentColor(index, color) {
  setState({
    segments: state.segments.map((segment) =>
      segment.index === index
        ? { ...segment, color, recolored: true }
        : segment,
    ),
  });
  colorSegmentInPanes(state.segmentationIds, index, color);
}

/** @param {{fillOpacity?: number, outline?: boolean, shownIn3d?: boolean}} change */
export function setSegmentLook(change) {
  look = { ...look, ...change };
  saveChoice(LOOK_KEY, look);
  setState({ look });
  styleSegmentations(state.segmentationIds, look);
  buildShapesIfWanted();
}

export function setBody(chosen) {
  body = chosen;
  saveChoice(BODY_KEY, body);
  setState({ body });
}

/** Scrolls the slice panes to a segment. */
export function goToSegment(index) {
  const center = state.centers[index];
  if (center) scrollPanesTo(center);
}

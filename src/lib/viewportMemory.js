/**
 * What each exam's viewport panes are showing, remembered per exam, and the
 * resets that put the panes back the way they open.
 *
 * Moving to another exam tears the panes down. As each one goes, it files what
 * the curator changed (slice, zoom, pan, 3D rotation, window, full size) under
 * its exam, and gets it back when that exam is shown again. The slice is kept
 * as a position through the image and the zoom and pan relative to the pane,
 * so they still fit after a change of layout or Decimate. A pane left as it
 * opened files nothing, so its exam opens at its default again.
 *
 * Kept for the lifetime of the tab (a plain Map, like lib/maskViewPrefs). The
 * views are numbers only. The keys hold exam and image ids, so they are never
 * logged.
 */

import {
  cornerstoneTools,
  isCornerstoneStarted,
} from "@/engine/cornerstoneLink";
import { Enums, ToolsEnums } from "@/engine/enums";
import { describeError } from "@/lib/describeError";
import { sameRange } from "@/features/nifti-review/niftiLoadingWindow";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { CrosshairsTool, ToolGroupManager } = cornerstoneTools;

const { BlendModes, ViewportType } = Enums;

const FIRST_SLICE = 0;

// viewKey → what the curator changed: { presentation, direction,
// sliceFraction, window }, each present only if it did change.
const savedViews = new Map();
// The panes on screen, which the reset buttons act on.
const attachedPanes = new Set();
// examKey → the viewKey of the pane the curator left full size on that exam.
const expandedPanes = new Map();

const isStack = (viewport) => viewport.type === ViewportType.STACK;
const is3d = (viewport) => viewport.type === ViewportType.VOLUME_3D;
const isProjection = (viewport) =>
  !isStack(viewport) &&
  !is3d(viewport) &&
  viewport.getBlendMode() !== BlendModes.COMPOSITE;

// Zoom and pan, relative to the pane, so they still fit a resized pane.
function readPresentation(viewport) {
  if (isStack(viewport)) return viewport.getViewPresentation();
  return viewport.getViewPresentation({ zoom: true, pan: true });
}

// Only the 3D pane's direction is kept. A 2D pane's plane comes from its
// place on screen, and Crosshairs keeps the three planes in step.
function readDirection(viewport) {
  const { viewPlaneNormal, viewUp } = viewport.getCamera();
  return { viewPlaneNormal, viewUp };
}

// A projection shows the whole slab, so it has no slice of its own.
function readSlice(viewport) {
  if (isStack(viewport)) {
    return {
      index: viewport.getCurrentImageIdIndex(),
      count: viewport.getImageIds().length,
    };
  }
  if (is3d(viewport) || isProjection(viewport)) return undefined;
  return {
    index: viewport.getSliceIndex(),
    count: viewport.getNumberOfSlices(),
  };
}

const fractionOf = ({ index, count }) => (count > 1 ? index / (count - 1) : 0);

function sliceAtFraction(fraction, count) {
  if (!(count > 1)) return FIRST_SLICE;
  return Math.min(count - 1, Math.max(0, Math.round(fraction * (count - 1))));
}

function readVolumeWindow(viewport) {
  return viewport.getProperties(viewport.getVolumeId())?.voiRange;
}

// Events off: the VOI synchronizer would push this onto the sibling panes,
// which set their own and may not have a volume to apply it to yet.
function writeWindow(viewport, voiRange) {
  if (isStack(viewport)) {
    viewport.setProperties({ voiRange });
  } else {
    viewport.setProperties({ voiRange }, viewport.getVolumeId(), true);
  }
}

function defaultWindowOf(pane) {
  return pane.liveDefaultWindow?.() ?? pane.opening.voiRange;
}

// The window to remember, or nothing if it's the automatic one. Remembering an
// automatic window would pin a NIfTI's placeholder from a load left half way,
// or a stack's first per-slice window onto its other slices.
function curatorWindow(pane) {
  const { viewport } = pane;
  if (is3d(viewport)) return undefined;
  if (isStack(viewport)) {
    const { voiRange, isComputedVOI } = viewport.getProperties();
    return isComputedVOI ? undefined : voiRange;
  }
  // A projection can have a window of its own, and the exam reopens as
  // Volume, so the window saved before stays.
  if (isProjection(viewport)) {
    return savedViews.get(pane.viewKey)?.window?.voiRange;
  }
  const voiRange = readVolumeWindow(viewport);
  const defaultWindow = defaultWindowOf(pane);
  const isDefault =
    !voiRange || !defaultWindow || sameRange(voiRange, defaultWindow);
  return isDefault ? undefined : voiRange;
}

const differs = (a, b) => JSON.stringify(a) !== JSON.stringify(b);

function changesSinceOpening(pane) {
  const { viewport, opening } = pane;
  const view = {};
  const presentation = readPresentation(viewport);
  if (differs(presentation, opening.presentation)) {
    view.presentation = presentation;
  }
  if (is3d(viewport)) {
    const direction = readDirection(viewport);
    if (differs(direction, opening.direction)) view.direction = direction;
  }
  const slice = readSlice(viewport);
  // A stack opens on its saved slice, so compare with its first.
  const openingIndex = isStack(viewport) ? FIRST_SLICE : opening.slice?.index;
  if (slice && slice.index !== openingIndex) {
    view.sliceFraction = fractionOf(slice);
  }
  const voiRange = curatorWindow(pane);
  if (voiRange) view.window = { voiRange };
  return view;
}

// A slice pane whose volume has left memory: Cornerstone then answers
// nothing for its slice, which would be filed as the first one.
function cannotTellItsSlice(viewport) {
  const slice = readSlice(viewport);
  return Boolean(slice) && !Number.isInteger(slice.index);
}

function saveChanges(pane) {
  if (!pane.viewKey) return;
  // What it filed while it could still tell (fileViewsNow) stays.
  if (cannotTellItsSlice(pane.viewport)) return;
  const view = changesSinceOpening(pane);
  if (Object.keys(view).length > 0) {
    savedViews.set(pane.viewKey, view);
  } else {
    savedViews.delete(pane.viewKey);
  }
}

// Turns the 3D pane about its centre, keeping its distance and scale. A refit
// would fit the turned volume's outline, which is a different size, and the
// saved zoom would no longer mean what it did.
function turn3d(viewport, { viewPlaneNormal, viewUp }) {
  const { focalPoint, position } = viewport.getCamera();
  const distance = Math.hypot(...position.map((p, i) => p - focalPoint[i]));
  viewport.setCamera({
    viewUp,
    viewPlaneNormal,
    focalPoint,
    position: focalPoint.map((f, i) => f + viewPlaneNormal[i] * distance),
  });
}

function writeFraming(viewport, saved) {
  if (saved.direction) turn3d(viewport, saved.direction);
  if (saved.presentation) viewport.setViewPresentation(saved.presentation);
}

// The rotate tool refits a 3D pane the first time it hears the pane's size,
// which on a cached image comes just after the restore. It fits along the
// turned direction, so fit along the opening one again before turning.
// Observers run in the order they were made, so this one runs after the tool's.
function writeFramingAgainAfterFirstSize(pane, saved) {
  const observer = new ResizeObserver(() => {
    observer.disconnect();
    if (!attachedPanes.has(pane)) return;
    runForPane(pane, ({ viewport, opening }) => {
      if (saved.direction) {
        viewport.setCamera(opening.direction);
        viewport.resetCamera({ suppressEvents: true });
      }
      writeFraming(viewport, saved);
      viewport.render();
    });
  });
  observer.observe(pane.viewport.element);
}

// A stack opens on its saved slice (see savedSliceIndex), so only a volume
// pane moves here.
function writeVolumeSlice(viewport, fraction) {
  const slice = readSlice(viewport);
  if (!slice) return;
  const delta = sliceAtFraction(fraction, slice.count) - slice.index;
  if (delta !== 0) viewport.scroll(delta);
}

// Each exam keeps the pane it was left with full size, like its layout. Only
// the pane that was full size changes it, so the others tearing down in any
// order can't clear it.
function saveExpanded({ viewKey, examKey, isExpanded }) {
  if (!viewKey || !examKey || !isExpanded) return;
  if (isExpanded()) {
    expandedPanes.set(examKey, viewKey);
  } else if (expandedPanes.get(examKey) === viewKey) {
    expandedPanes.delete(examKey);
  }
}

function restoreExpanded({ viewKey, examKey, isExpanded, toggleExpanded }) {
  if (!viewKey || !examKey || !toggleExpanded) return;
  if (expandedPanes.get(examKey) !== viewKey) return;
  if (!isExpanded()) toggleExpanded();
}

function restoreSavedView(pane) {
  const { viewport } = pane;
  const saved = savedViews.get(pane.viewKey);
  if (!saved) return;
  writeFraming(viewport, saved);
  if (is3d(viewport) && (saved.direction || saved.presentation)) {
    writeFramingAgainAfterFirstSize(pane, saved);
  }
  if (saved.sliceFraction !== undefined && !isStack(viewport)) {
    writeVolumeSlice(viewport, saved.sliceFraction);
  }
  if (saved.window) {
    writeWindow(viewport, saved.window.voiRange);
  }
}

// Runs one step for a pane, so that a pane that fails can't stop the others or
// the viewer's setup and teardown.
function runForPane(pane, action) {
  try {
    action(pane);
  } catch (error) {
    console.warn("[viewportMemory] pane step failed", describeError(error));
  }
}

function fitToPane({ viewport, marginZoom, opening }) {
  // resetCamera keeps the direction it finds, so undo a 3D rotation first.
  if (is3d(viewport)) {
    const { viewPlaneNormal, viewUp } = opening.camera;
    viewport.setCamera({ viewPlaneNormal, viewUp });
  }
  // Events off: with Crosshairs active, one pane's reset event resets every
  // pane, undoing the margin already set on those done before it, and thins a
  // projection's slab to one slice.
  viewport.resetCamera({ suppressEvents: true });
  if (marginZoom) viewport.setZoom(marginZoom, false);
  viewport.render();
}

// The suppressed reset events are what would have moved the crosshairs.
function recenterActiveCrosshairs() {
  // Cornerstone's crosshairs tool. Mirabelle's own panes keep theirs in step
  // by themselves (engine/slice/sliceGroup).
  if (!isCornerstoneStarted()) return;
  const toolGroups = new Set(
    [...attachedPanes].map(({ viewport }) =>
      ToolGroupManager.getToolGroupForViewport(
        viewport.id,
        viewport.renderingEngineId,
      ),
    ),
  );
  toolGroups.forEach((toolGroup) => {
    const crosshairs = toolGroup?.getToolInstance(CrosshairsTool.toolName);
    if (crosshairs?.mode === ToolsEnums.ToolModes.Active) {
      crosshairs.computeToolCenter();
    }
  });
}

function resetPaneCamera(pane) {
  const { viewport } = pane;
  pane.onResetCamera?.();
  if (!isStack(viewport) || viewport.getCurrentImageIdIndex() === FIRST_SLICE) {
    fitToPane(pane);
    return;
  }
  viewport
    .setImageIdIndex(FIRST_SLICE)
    .then(() => {
      if (attachedPanes.has(pane)) runForPane(pane, fitToPane);
    })
    .catch((error) => {
      console.warn(
        "[viewportMemory] couldn't return to the first slice",
        describeError(error),
      );
    });
}

function resetPaneWindow(pane) {
  const { viewport } = pane;
  if (is3d(viewport)) return;
  if (isStack(viewport)) {
    // Back to each slice's own window, which a fixed range can't do.
    viewport.resetProperties();
    return;
  }
  const defaultWindow = defaultWindowOf(pane);
  if (!defaultWindow) return;
  writeWindow(viewport, defaultWindow);
  viewport.render();
}

/**
 * Open a pane the way the curator left it on this exam, and keep track of it
 * from here on. Call it once the pane is set up and at its default framing.
 *
 * @param {object} viewport
 * @param {object} options
 * @param {string} [options.viewKey] Names this pane on this exam. Without one
 *   the pane can be reset, but nothing is remembered for it.
 * @param {number} [options.marginZoom] The zoom a reset leaves a 2D pane at.
 * @param {() => object|null} [options.liveDefaultWindow] The default window,
 *   when it can change after the pane opens (a NIfTI's does as it loads).
 * @param {() => void} [options.onResetCamera] The pane's own part of a camera
 *   reset, before its camera is reset.
 * @param {() => void} [options.onResetEverything] The pane's own part of
 *   Reset everything, before its camera and window are reset.
 * @param {string} [options.examKey] Names the exam, for what each exam keeps
 *   for itself (the pane left full size).
 * @param {() => boolean} [options.isExpanded] Whether the pane fills the grid.
 * @param {() => void} [options.toggleExpanded] Makes it fill the grid, or not.
 * @returns {() => void} Stops tracking and files the view for this exam. Call
 *   it while the viewport is still enabled.
 */
export function attachViewMemory(viewport, options) {
  const pane = { viewport, ...options };
  pane.opening = { camera: viewport.getCamera() };
  runForPane(pane, () => {
    pane.opening.presentation = readPresentation(viewport);
    if (is3d(viewport)) pane.opening.direction = readDirection(viewport);
    pane.opening.slice = readSlice(viewport);
    if (!is3d(viewport) && !isStack(viewport)) {
      pane.opening.voiRange = readVolumeWindow(viewport);
    }
  });
  attachedPanes.add(pane);
  // Full size first: pan is kept in screen pixels, so the view goes back at
  // the size it was saved at.
  runForPane(pane, restoreExpanded);
  runForPane(pane, restoreSavedView);
  return () => {
    attachedPanes.delete(pane);
    runForPane(pane, saveChanges);
    runForPane(pane, saveExpanded);
  };
}

/**
 * Files what every pane on screen shows, now. For whatever is about to drop
 * an exam from memory with its panes still up (Reload, a change of viewer):
 * the panes go only after that, when they can no longer tell their slice.
 */
export function fileViewsNow() {
  attachedPanes.forEach((pane) => runForPane(pane, saveChanges));
}

/** The slice a stack opens on: where the curator left it. */
export function savedSliceIndex(viewKey, frameCount) {
  const fraction = savedViews.get(viewKey)?.sliceFraction;
  if (fraction === undefined) return FIRST_SLICE;
  return sliceAtFraction(fraction, frameCount);
}

/** Zoom, pan, slices and 3D rotation back to how the image opens. */
export function resetViewportCameras() {
  attachedPanes.forEach((pane) => runForPane(pane, resetPaneCamera));
  recenterActiveCrosshairs();
}

// A 2D pane's reset moves to the middle slice, so go back to the one it was
// on. A 3D pane's reset keeps the direction it finds, so the rotation stays.
function refitKeepingPlace({ viewport, marginZoom }) {
  const slice = isStack(viewport) ? undefined : readSlice(viewport);
  // Events off for the same reasons as fitToPane.
  viewport.resetCamera({ suppressEvents: true });
  if (marginZoom) viewport.setZoom(marginZoom, false);
  if (slice) writeVolumeSlice(viewport, fractionOf(slice));
  viewport.render();
}

function findPane(viewportId) {
  return [...attachedPanes].find(({ viewport }) => viewport.id === viewportId);
}

/**
 * Brings one pane's image back into view after it was zoomed or panned away:
 * zoom and pan as it opens, but the slice and 3D rotation are kept.
 */
export function fitViewportToPane(viewportId) {
  const pane = findPane(viewportId);
  if (!pane) return;
  runForPane(pane, refitKeepingPlace);
}

/** One pane's zoom, pan, slice and 3D rotation back to how it opens. */
export function resetViewportCamera(viewportId) {
  const pane = findPane(viewportId);
  if (!pane) return;
  runForPane(pane, resetPaneCamera);
  recenterActiveCrosshairs();
}

/** The cameras, plus the window and each pane's own opening state. */
export function resetViewportsCompletely() {
  attachedPanes.forEach((pane) =>
    runForPane(pane, () => pane.onResetEverything?.()),
  );
  attachedPanes.forEach((pane) => runForPane(pane, resetPaneWindow));
  resetViewportCameras();
}

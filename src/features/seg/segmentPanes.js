/**
 * What the Segments panel does to the slice panes: showing and hiding a
 * segment, its colour, how the overlay is drawn, and moving the panes to it.
 *
 * With Cornerstone, each pane has its own copy of a segmentation's look, so
 * every change goes to every pane. A pane can be without one of the
 * segmentations (it is still setting up, or was just torn down); that pane
 * is skipped, and takes the panel's choices when it finishes setting up (see
 * syncPane).
 *
 * With the Native renderer a segmentation is a label layer
 * (engine/labels/labelLayers) with one look, which every pane over its
 * volume draws: a change is made once, on the layer.
 */

import {
  cornerstoneIfStarted,
  cornerstoneTools,
} from "@/engine/cornerstoneLink";
import { Enums, ToolsEnums as csToolsEnums } from "@/engine/enums";
import {
  getLabelLayer,
  setLabelLayerLook,
  setSegmentColour,
  setSegmentShown,
} from "@/engine/labels/labelLayers";
import { nativePanes } from "@/engine/panes";

import { describeError } from "@/lib/describeError";

// Cornerstone's own, reached through engine/cornerstoneLink: a stand-in until
// it is loaded. Only used for the segmentations Cornerstone holds.
const { segmentation } = cornerstoneTools;
const LABELMAP = csToolsEnums.SegmentationRepresentations.Labelmap;
const { ViewportType } = Enums;

// The segmentations the Native renderer holds, as label layers.
const nativeLayers = (segmentationIds) =>
  segmentationIds.filter((id) => Boolean(getLabelLayer(id)));

// Cornerstone's slice panes: none while it isn't started.
function slicePanes() {
  const viewports = cornerstoneIfStarted()
    ?.core.getRenderingEngines()?.[0]
    ?.getViewports();
  return (viewports ?? []).filter(
    (viewport) => viewport.type !== ViewportType.VOLUME_3D,
  );
}

function hasLabelmapOf(viewportId, segmentationId) {
  return Boolean(
    segmentation.state.getSegmentationRepresentations(viewportId, {
      segmentationId,
      type: LABELMAP,
    })?.length,
  );
}

// Runs `change` for each segmentation the pane is showing.
function inPane(viewportId, segmentationIds, change) {
  for (const segmentationId of segmentationIds) {
    if (!hasLabelmapOf(viewportId, segmentationId)) continue;
    try {
      change(segmentationId);
    } catch (error) {
      console.warn(
        "[segmentPanes] a pane didn't take the change:",
        describeError(error),
      );
    }
  }
}

function showInPane(viewportId, segmentationIds, segmentIndex, visible) {
  inPane(viewportId, segmentationIds, (segmentationId) =>
    segmentation.config.visibility.setSegmentIndexVisibility(
      viewportId,
      { segmentationId, type: LABELMAP },
      segmentIndex,
      visible,
    ),
  );
}

function colorInPane(viewportId, segmentationIds, segmentIndex, color) {
  inPane(viewportId, segmentationIds, (segmentationId) =>
    segmentation.config.color.setSegmentIndexColor(
      viewportId,
      segmentationId,
      segmentIndex,
      [...color, 255],
    ),
  );
}

/** Shows or hides one segment in every slice pane. */
export function showSegmentInPanes(segmentationIds, segmentIndex, visible) {
  nativeLayers(segmentationIds).forEach((layerId) =>
    setSegmentShown(layerId, segmentIndex, visible),
  );
  for (const { id } of slicePanes()) {
    showInPane(id, segmentationIds, segmentIndex, visible);
  }
}

/** Draws one segment in `color` ([r, g, b], 0-255) in every slice pane. */
export function colorSegmentInPanes(segmentationIds, segmentIndex, color) {
  nativeLayers(segmentationIds).forEach((layerId) =>
    setSegmentColour(layerId, segmentIndex, color),
  );
  for (const { id } of slicePanes()) {
    colorInPane(id, segmentationIds, segmentIndex, color);
  }
}

/**
 * How the overlay is drawn: how strong the fill is, and whether each segment
 * has an outline. Set on these segmentations only, so nothing else that uses
 * labelmaps (the mask selection) changes. A pane shows one of its
 * segmentations as the active one and the rest as inactive; here they are
 * drawn alike.
 */
export function styleSegmentations(segmentationIds, { fillOpacity, outline }) {
  const style = {
    renderFill: fillOpacity > 0,
    renderFillInactive: fillOpacity > 0,
    fillAlpha: fillOpacity,
    fillAlphaInactive: fillOpacity,
    renderOutline: outline,
    renderOutlineInactive: outline,
  };
  for (const segmentationId of segmentationIds) {
    if (getLabelLayer(segmentationId)) {
      setLabelLayerLook(segmentationId, { fillOpacity, outline });
      continue;
    }
    segmentation.config.style.setStyle(
      { segmentationId, type: LABELMAP },
      style,
    );
    cornerstoneTools.utilities.segmentation.triggerSegmentationRenderBySegmentationId(
      segmentationId,
    );
  }
}

/**
 * Gives a pane that has just set up its segmentations the panel's choices.
 * A new pane starts with everything shown in the stock colours.
 */
export function syncPane(viewportId, { segmentationIds, segments }) {
  for (const segment of segments) {
    if (!segment.visible || segment.removed) {
      showInPane(viewportId, segmentationIds, segment.index, false);
    }
    if (segment.recolored) {
      colorInPane(viewportId, segmentationIds, segment.index, segment.color);
    }
  }
}

// The Native renderer's slice panes say so by how they are moved.
const nativeSlicePanes = () =>
  nativePanes().filter((pane) => typeof pane.scrollToWorld === "function");

/** Scrolls every slice pane to the slice through `point` (patient mm). */
export function scrollPanesTo(point) {
  nativeSlicePanes().forEach((pane) => pane.scrollToWorld(point));
  for (const viewport of slicePanes()) {
    try {
      viewport.jumpToWorld?.(point);
    } catch (error) {
      console.warn(
        "[segmentPanes] a pane couldn't go to the segment:",
        describeError(error),
      );
    }
  }
}

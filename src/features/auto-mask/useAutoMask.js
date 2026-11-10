import { useEffect } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { useSelector } from "react-redux";

import * as cornerstone from "@cornerstonejs/core";
import { Enums as csToolsEnums } from "@cornerstonejs/tools";

import { selectFindingInPlace } from "@/features/phi/phiStore";
import { Enums } from "@/features/presentationSlice";
import { ONE_PRESS } from "@/hooks/useExamAction";
import { MASK_DRAW_START_EVENT } from "@/lib/clampedRectangleScissors";
import { readMaskSelection, replaceMaskSelection } from "@/lib/maskDrafts";

import {
  addDrawnBox,
  removeSelectedMaskBox,
  setAutoMaskView,
  startAutoMask,
  stopAutoMask,
  useAutoMaskHistory,
} from "./autoMaskStore";

// Whatever is drawn while the mode is on becomes a box of its own, and the labelmap
// goes back to empty, so the next rectangle doesn't merge with it. A seed is the
// exam's stored mask being shown, not something drawn, so it's only taken away.
function useDrawnRectanglesAsBoxes({
  on,
  segmentationId,
  isInitialized,
  isUntouchedSeed,
}) {
  useEffect(() => {
    if (!on || !segmentationId || !isInitialized) return undefined;
    const moveSelectionToBox = () => {
      const bounds = readMaskSelection(segmentationId);
      if (!bounds) return;
      if (!isUntouchedSeed(bounds)) {
        const volume = cornerstone.cache.getVolume(segmentationId);
        addDrawnBox(bounds, volume?.dimensions);
      }
      replaceMaskSelection(segmentationId, null);
    };
    const onEdit = (evt) => {
      if (evt.detail?.segmentationId === segmentationId) moveSelectionToBox();
    };
    // Starting to draw lets go of the chosen box, so it stops taking the mouse.
    const onDrawStart = (evt) => {
      if (evt.detail?.segmentationId === segmentationId) {
        selectFindingInPlace(null);
      }
    };
    const modified = csToolsEnums.Events.SEGMENTATION_DATA_MODIFIED;
    cornerstone.eventTarget.addEventListener(modified, onEdit);
    cornerstone.eventTarget.addEventListener(
      MASK_DRAW_START_EVENT,
      onDrawStart,
    );
    moveSelectionToBox();
    return () => {
      cornerstone.eventTarget.removeEventListener(modified, onEdit);
      cornerstone.eventTarget.removeEventListener(
        MASK_DRAW_START_EVENT,
        onDrawStart,
      );
    };
    // isUntouchedSeed reads a ref, so a new function each render changes nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, segmentationId, isInitialized]);
}

/**
 * Shows the auto-mask mode's boxes on an exam while the mode is on.
 *
 * A `preview` is the review page's: the boxes are shown but can't be moved, and
 * they show even when the Mask page last hid its mask, as this page has no
 * control to show it again.
 *
 * @param {object} exam
 * @param {string} exam.iec
 * @param {boolean} exam.volumetric
 * @param {string[]} [exam.imageIds] a new list means a new load of the exam
 * @param {number[]} [exam.sourceIndices]
 * @param {boolean} [exam.preview]
 * @returns {boolean} whether the mode is on
 */
export function useAutoMaskBoxes({
  iec,
  volumetric,
  imageIds,
  sourceIndices,
  preview = false,
}) {
  const on = useSelector((state) => state.options.autoMask);
  const leftClickTool = useSelector((state) => state.options.leftClick);
  const maskVisible = useSelector((state) => state.options.maskVisible);
  const maskOpacity = useSelector((state) => state.options.maskOpacity);

  useEffect(() => {
    if (!on || !iec || !imageIds) return undefined;
    startAutoMask({ iec, volumetric, sourceIndices });
    return stopAutoMask;
    // sourceIndices changes only with imageIds, a new load of the exam.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, iec, volumetric, imageIds]);

  useEffect(() => {
    if (!on) return;
    setAutoMaskView({
      visible: preview || maskVisible,
      opacity: maskOpacity,
      editable: !preview && leftClickTool === Enums.LeftClickOptions.SELECTION,
    });
  }, [on, preview, maskVisible, maskOpacity, leftClickTool]);

  return on;
}

/**
 * Connects the Mask page to the auto-mask mode while it's on.
 *
 * @param {object} exam
 * @param {string} exam.iec
 * @param {boolean} exam.volumetric
 * @param {string[]} [exam.imageIds] a new list means a new load of the exam
 * @param {number[]} [exam.sourceIndices]
 * @param {string} [exam.segmentationId]
 * @param {boolean} exam.isInitialized
 * @param {(bounds: object) => boolean} exam.isUntouchedSeed
 * @returns {{on: boolean, canUndo: boolean, canRedo: boolean}}
 */
export function useAutoMask({
  iec,
  volumetric,
  imageIds,
  sourceIndices,
  segmentationId,
  isInitialized,
  isUntouchedSeed,
}) {
  const on = useAutoMaskBoxes({ iec, volumetric, imageIds, sourceIndices });
  const history = useAutoMaskHistory();

  useDrawnRectanglesAsBoxes({
    on,
    segmentationId,
    isInitialized,
    isUntouchedSeed,
  });

  useHotkeys("delete, backspace", removeSelectedMaskBox, {
    ...ONE_PRESS,
    enabled: on,
  });

  return { on, ...history };
}

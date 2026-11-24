import { useEffect, useRef } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { useSelector } from "react-redux";

import * as cornerstone from "@cornerstonejs/core";
import { Enums as csToolsEnums } from "@cornerstonejs/tools";

import { selectFindingInPlace, setFlagMarksOff } from "@/features/phi/phiStore";
import { Enums } from "@/features/presentationSlice";
import { ONE_PRESS } from "@/hooks/useExamAction";
import { MASK_DRAW_START_EVENT } from "@/lib/clampedRectangleScissors";
import {
  readMaskSelection,
  rememberMaskSelection,
  replaceMaskSelection,
  restoreMaskSelection,
} from "@/lib/maskDrafts";
import { MASK_MODE } from "@/lib/maskViewPrefs";

import {
  addDrawnBox,
  removeSelectedMaskBox,
  setAutoMaskView,
  setMaskBoxDetection,
  startAutoMask,
  stopAutoMask,
  useAutoMaskHistory,
} from "./autoMaskStore";

// A selection already on the labelmap is the Single mode's. It waits in its draft
// while the page is in Multi (useSingleSelectionBack puts it back), and the
// labelmap is emptied so the first rectangle drawn in Multi doesn't merge with it.
function setSingleSelectionAside(iec, segmentationId, sourceIndices) {
  if (!readMaskSelection(segmentationId)) return;
  rememberMaskSelection(iec, segmentationId, sourceIndices);
  replaceMaskSelection(segmentationId, null);
}

// Back in Single, the selection set aside on the way into Multi comes back.
function useSingleSelectionBack({ on, iec, segmentationId, sourceIndices }) {
  const wasOnRef = useRef(on);
  useEffect(() => {
    const leftMulti = wasOnRef.current && !on;
    wasOnRef.current = on;
    if (leftMulti) restoreMaskSelection(iec, segmentationId, sourceIndices);
  }, [on, iec, segmentationId, sourceIndices]);
}

// The Mask page shows a PHI flag on the image only as an Auto PHI masks box. Single
// has no boxes, so the PHI check's own outlines and its Non-PHI text labels stay
// off the image too. A Safe Screenshot still blacks every flag out.
function useNoFlagOutlinesInSingle(on) {
  useEffect(() => {
    if (on) return undefined;
    setFlagMarksOff(true);
    return () => setFlagMarksOff(false);
  }, [on]);
}

// Whatever is drawn in the Multi mode becomes a box of its own, and the labelmap
// goes back to empty, so the next rectangle doesn't merge with it.
function useDrawnRectanglesAsBoxes({
  on,
  iec,
  segmentationId,
  sourceIndices,
  isInitialized,
}) {
  useEffect(() => {
    if (!on || !segmentationId || !isInitialized) return undefined;
    const moveSelectionToBox = () => {
      const bounds = readMaskSelection(segmentationId);
      if (!bounds) return;
      const volume = cornerstone.cache.getVolume(segmentationId);
      addDrawnBox(bounds, volume?.dimensions);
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
    setSingleSelectionAside(iec, segmentationId, sourceIndices);
    return () => {
      cornerstone.eventTarget.removeEventListener(modified, onEdit);
      cornerstone.eventTarget.removeEventListener(
        MASK_DRAW_START_EVENT,
        onDrawStart,
      );
    };
    // iec and sourceIndices change only with a new load, which also resets
    // isInitialized.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, segmentationId, isInitialized]);
}

/**
 * Shows the mask boxes on an exam: the ones drawn in the Mask page's Multi mode,
 * and with Auto PHI masks on, one for each of the PHI check's flags.
 *
 * Auto PHI masks adds boxes, so with it on the page is in the Multi mode whatever
 * the mode switch last said.
 *
 * A `preview` is the review page's: it has no modes, only the detected boxes while
 * Auto PHI masks is on. They are shown but can't be moved, and they show even when
 * the Mask page last hid its mask, as this page has no control to show it again.
 *
 * @param {object} exam
 * @param {string} exam.iec
 * @param {boolean} exam.volumetric
 * @param {string[]} [exam.imageIds] a new list means a new load of the exam
 * @param {number[]} [exam.sourceIndices]
 * @param {boolean} [exam.preview]
 * @returns {boolean} whether the exam is showing boxes
 */
export function useAutoMaskBoxes({
  iec,
  volumetric,
  imageIds,
  sourceIndices,
  preview = false,
}) {
  const detects = useSelector((state) => state.options.autoMask);
  const maskMode = useSelector((state) => state.options.maskMode);
  const on = detects || (!preview && maskMode === MASK_MODE.MULTI);
  const leftClickTool = useSelector((state) => state.options.leftClick);
  const maskVisible = useSelector((state) => state.options.maskVisible);
  const maskOpacity = useSelector((state) => state.options.maskOpacity);
  // The Mask panel's Result preview, and what it shows in a drawn box. The
  // review page has no switch for it, so its boxes stay as they are.
  const maskPreview = useSelector((state) => state.options.maskPreview);
  const fn = useSelector((state) => state.options.function);
  const form = useSelector((state) => state.options.form);
  const noise = useSelector((state) => state.options.noise);
  const fill = useSelector((state) => state.options.fill);
  const showsEffect = maskPreview && !preview;

  // Before the boxes start, so they never show a flag's box with the switch off.
  useEffect(() => {
    if (on) setMaskBoxDetection(detects);
  }, [on, detects]);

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
      effect: showsEffect ? { fn, form, noise, fill } : null,
    });
  }, [
    on,
    preview,
    maskVisible,
    maskOpacity,
    leftClickTool,
    showsEffect,
    fn,
    form,
    noise,
    fill,
  ]);

  return on;
}

/**
 * Connects the Mask page to its boxes while it's in the Multi mode.
 *
 * @param {object} exam
 * @param {string} exam.iec
 * @param {boolean} exam.volumetric
 * @param {string[]} [exam.imageIds] a new list means a new load of the exam
 * @param {number[]} [exam.sourceIndices]
 * @param {string} [exam.segmentationId]
 * @param {boolean} exam.isInitialized
 * @returns {{on: boolean, canUndo: boolean, canRedo: boolean}}
 */
export function useAutoMask({
  iec,
  volumetric,
  imageIds,
  sourceIndices,
  segmentationId,
  isInitialized,
}) {
  const on = useAutoMaskBoxes({ iec, volumetric, imageIds, sourceIndices });
  const history = useAutoMaskHistory();

  useDrawnRectanglesAsBoxes({
    on,
    iec,
    segmentationId,
    sourceIndices,
    isInitialized,
  });
  useSingleSelectionBack({ on, iec, segmentationId, sourceIndices });
  useNoFlagOutlinesInSingle(on);

  useHotkeys("delete, backspace", removeSelectedMaskBox, {
    ...ONE_PRESS,
    enabled: on,
  });

  return { on, ...history };
}

/**
 * A stack pane drawn by Mirabelle's own engine (engine/stack/stackPane.js):
 * a stack exam's images, one at a time, read by Mirabelle's own loader.
 *
 * It takes the place of components/StackViewport and keeps what that pane
 * has: the window, pan, zoom and scrolling, drawing a mask rectangle, the
 * slice keys, the view remembered per exam, the data frame, the slice
 * scrollbar and counter, and the PHI marks. No Cornerstone viewport, tool or
 * rendering engine is used for it.
 *
 * Not here yet: the picture of a frame drawn while its file is still
 * arriving (lib/stackFramePreview). A frame shows once its file is in.
 */
import React, { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useHotkeys } from "react-hotkeys-hook";

import ViewportLabel from "@/components/ViewportLabel";
import ViewportResetButton from "@/components/ViewportResetButton";
import { setOption } from "@/features/optionSlice";
import { attachPhiMarks } from "@/features/phi";
import { Enums } from "@/features/presentationSlice";
import { subscribeAppearance } from "@/lib/appearance";
import { describeError } from "@/lib/describeError";
import { SELECTION_EDGE_COLOR } from "@/lib/maskBox";
import { messages } from "@/lib/messages";
import { useNotifyWhenShown } from "@/lib/notificationLog";
import { attachSliceCounter, attachSliceScrollbar } from "@/lib/sliceScrollbar";
import { getViewportBackground } from "@/lib/viewportBackground";
import { attachDataFrame } from "@/lib/viewportFrame";
import { attachViewMemory, savedSliceIndex } from "@/lib/viewportMemory";
import { MARGIN_ZOOM } from "@/lib/viewportView";

import { EVENTS } from "@/engine";
import { announceNativeVolume, registerNativePane } from "@/engine/panes";
import {
  PRIMARY_DRAGS,
  attachSliceControls,
} from "@/engine/slice/sliceControls";
import { createStackPane } from "@/engine/stack/stackPane";

// The box and overlays every stack pane has.
import "@/components/StackViewport.css";
import "./nativeView.css";

// Slices PageUp / PageDown step through at a time.
const PAGE_STEP = 10;

// The slice keys also scroll whichever panel has focus unless prevented.
const SLICE_KEY_OPTIONS = { preventDefault: true };

// The Tools panel's left-button choices, as the pane's drags. Select draws
// a mask rectangle, on a page that has a selection to add it to.
const PRIMARY_DRAG_OF = {
  [Enums.LeftClickOptions.WINDOW_LEVEL]: PRIMARY_DRAGS.window,
  [Enums.LeftClickOptions.SELECTION]: PRIMARY_DRAGS.selection,
};

// A rectangle is outlined in the selection's own green while it is drawn.
const SELECTION_OUTLINE = `rgb(${SELECTION_EDGE_COLOR.map((channel) =>
  Math.round(channel * 255),
).join(", ")})`;

// A stack has one plane, so there are no crosshairs to move.
const NO_CROSSHAIRS = () => {};

// The pane draws into a canvas of its own, made here and not by React: a
// pane that is closed gives its graphics context back for good, so the next
// one needs a new canvas.
function addCanvas(element) {
  const canvas = document.createElement("canvas");
  canvas.className = "native-slice-canvas";
  element.prepend(canvas);
  return canvas;
}

/**
 * @param {object} props
 * @param {string[]} props.frames The stack's images, which Mirabelle's own
 *   loader is bringing in.
 * @param {string} props.viewportId The pane's id, as in StackView.
 * @param {string} [props.segmentationId] The Mask page's selection, which a
 *   rectangle drawn with the Select tool is added to.
 * @param {(imageId: string) => void} [props.onImageChange] Called with each
 *   image as it comes on screen.
 * @param {(pane: object) => void} [props.onViewportReady] Called with the
 *   pane once its first image is up.
 * @param {string} [props.label] The pane's corner label.
 * @param {number} [props.initialImageIdIndex] The image to open on.
 * @param {boolean} [props.companion] Shown beside the exam under review
 *   rather than being it: it takes no slice keys and shows none of that
 *   exam's PHI marks.
 */
function NativeStackViewport({
  frames,
  viewportId,
  segmentationId,
  onImageChange,
  onViewportReady,
  label = "Stack",
  initialImageIdIndex = 0,
  companion = false,
}) {
  const dispatch = useDispatch();
  const elementRef = useRef(null);
  const paneRef = useRef(null);
  const [failed, setFailed] = useState(false);
  useNotifyWhenShown(failed ? messages.engine.paneFailed : null);
  const activeViewport = useSelector((state) => state.options.viewport);

  // The pane's controls read the choices as they are at each press.
  const leftClick = useSelector((state) => state.options.leftClick);
  const leftClickRef = useRef(leftClick);
  leftClickRef.current = leftClick;
  const rightClick = useSelector((state) => state.options.rightClick);
  const rightClickRef = useRef(rightClick);
  rightClickRef.current = rightClick;
  const segmentationIdRef = useRef(segmentationId);
  segmentationIdRef.current = segmentationId;
  const onImageChangeRef = useRef(onImageChange);
  onImageChangeRef.current = onImageChange;
  const onViewportReadyRef = useRef(onViewportReady);
  onViewportReadyRef.current = onViewportReady;

  // Up/Down step one slice, PageUp/PageDown ten, Home/End go to the first and
  // last (scroll() stops at the ends, so a step the stack's length lands
  // there). Left/Right stay IEC navigation. useHotkeys memoizes its callbacks
  // on the first render, so they reach the pane through the ref.
  const stepSlices = (delta) => paneRef.current?.scroll(delta);
  const stepToEnd = (direction) => {
    const pane = paneRef.current;
    pane?.scroll(direction * pane.getImageIds().length);
  };
  const keyOptions = { ...SLICE_KEY_OPTIONS, enabled: !companion };
  useHotkeys("up", () => stepSlices(-1), keyOptions);
  useHotkeys("down", () => stepSlices(1), keyOptions);
  useHotkeys("pageup", () => stepSlices(-PAGE_STEP), keyOptions);
  useHotkeys("pagedown", () => stepSlices(PAGE_STEP), keyOptions);
  useHotkeys("home", () => stepToEnd(-1), keyOptions);
  useHotkeys("end", () => stepToEnd(1), keyOptions);

  // The pane itself, for as long as this component is on the page.
  useEffect(() => {
    const element = elementRef.current;
    const canvas = addCanvas(element);
    let pane = null;
    try {
      pane = createStackPane({ element, canvas, id: viewportId });
    } catch (error) {
      console.error("[native-view] couldn't start:", describeError(error));
    }
    if (!pane) {
      canvas.remove();
      setFailed(true);
      return undefined;
    }
    paneRef.current = pane;
    const unregister = registerNativePane(pane);
    const detachControls = attachSliceControls(pane, {
      getPrimaryDrag: () => PRIMARY_DRAG_OF[leftClickRef.current],
      getSecondaryDrag: () => rightClickRef.current,
      onCrosshair: NO_CROSSHAIRS,
      getSelectionId: () => segmentationIdRef.current,
      selectionColour: SELECTION_OUTLINE,
    });
    const onNewImage = (event) =>
      onImageChangeRef.current?.(event.detail.imageId);
    element.addEventListener(EVENTS.STACK_NEW_IMAGE, onNewImage);
    return () => {
      element.removeEventListener(EVENTS.STACK_NEW_IMAGE, onNewImage);
      detachControls();
      unregister();
      pane.dispose();
      canvas.remove();
      paneRef.current = null;
    };
  }, [viewportId]);

  // The exam's images, the view it was left with, and what is drawn over it.
  useEffect(() => {
    const pane = paneRef.current;
    const element = elementRef.current;
    if (!pane || !frames?.length) return undefined;
    let cancelled = false;
    let detachAll = () => {};

    // A pane shown beside the exam under review isn't that exam's view.
    const viewKey = companion
      ? undefined
      : `${viewportId}:${frames[0]}:${frames.length}`;
    // A slice carried over from the Stack or Tomo view is the newer one.
    const openingSlice =
      initialImageIdIndex || savedSliceIndex(viewKey, frames.length);

    const setUp = async () => {
      await pane.setStack(frames, openingSlice);
      if (cancelled) return;
      // Leave a margin around the image so its edges (and the data-boundary
      // frame) are visible inside the panel.
      pane.setZoom(MARGIN_ZOOM);
      // Back to where the curator left this image, if they've been here.
      const detachViewMemory = attachViewMemory(pane, {
        viewKey,
        marginZoom: MARGIN_ZOOM,
      });
      pane.render();
      const detachFrame = attachDataFrame(pane, element);
      const detachScrollbar = attachSliceScrollbar(pane, element);
      // "N / total" in the corner; the scrollbar only shows it on hover.
      const detachCounter = attachSliceCounter(pane, element);
      // After the scrollbar: its ticks go on the scrollbar's track.
      const detachPhiMarks = companion ? null : attachPhiMarks(pane, element);
      detachAll = () => {
        detachViewMemory();
        detachFrame?.();
        detachScrollbar?.();
        detachCounter?.();
        detachPhiMarks?.();
      };
      onViewportReadyRef.current?.(pane);
      // What follows the panes (the version card, the mask boxes) hears that
      // this one has an exam now.
      announceNativeVolume();
    };
    setUp().catch((error) => {
      if (cancelled) return;
      console.error(
        "[native-view] the stack didn't open:",
        describeError(error),
      );
    });

    return () => {
      cancelled = true;
      detachAll();
    };
  }, [frames, viewportId, companion]);

  // Around the image the pane shows the background its element has in CSS,
  // which follows the theme and the "Viewport background" option.
  useEffect(() => {
    const applyBackground = () =>
      paneRef.current?.setBackground(getViewportBackground(elementRef.current));
    applyBackground();
    return subscribeAppearance(applyBackground);
  }, []);

  return (
    <div
      ref={elementRef}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDownCapture={() =>
        dispatch(setOption({ key: "viewport", value: viewportId }))
      }
      className={`stack-viewport viewport viewport--native${
        activeViewport === viewportId ? " active" : ""
      }`}
    >
      <ViewportLabel text={label} renderer="native" />
      {failed && (
        <p className="native-pane-note" role="alert">
          {messages.engine.paneFailed}
        </p>
      )}
      <ViewportResetButton viewportId={viewportId} />
    </div>
  );
}

export default NativeStackViewport;

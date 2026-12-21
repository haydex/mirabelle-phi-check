/**
 * A 2D pane drawn by Mirabelle's own engine (engine/slice/slicePane.js): one
 * plane of a volume exam that Mirabelle's own loader read.
 *
 * It takes the place of components/VolumeViewport and keeps what that pane
 * has: the window, pan, zoom and scrolling, the crosshairs, drawing a mask
 * rectangle, MIP and MinIP, the corner buttons, the view remembered per
 * exam, the data frame, the slice scrollbar and the PHI marks. No Cornerstone
 * viewport, tool or rendering engine is used for it.
 */
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useDispatch, useSelector } from "react-redux";

import ViewportExpandButton from "@/components/ViewportExpandButton";
import ViewportFitButton from "@/components/ViewportFitButton";
import ViewportResetButton from "@/components/ViewportResetButton";
import { setOption } from "@/features/optionSlice";
import { attachPhiMarks } from "@/features/phi";
import { Enums } from "@/features/presentationSlice";
import { niftiViewWindow } from "@/features/nifti-review/niftiViewWindow";
import PaneHandle from "@/features/volume-view/PaneHandle";
import { attachSlicePlane } from "@/features/volume-view/slicePlanes3d";
import { currentExamKey } from "@/features/volume-view/viewportPanes";
import { subscribeAppearance } from "@/lib/appearance";
import { describeError } from "@/lib/describeError";
import { SELECTION_EDGE_COLOR } from "@/lib/maskBox";
import { messages } from "@/lib/messages";
import { useNotifyWhenShown } from "@/lib/notificationLog";
import { attachSliceScrollbar } from "@/lib/sliceScrollbar";
import { getViewportBackground } from "@/lib/viewportBackground";
import { attachDataFrame } from "@/lib/viewportFrame";
import { attachViewMemory } from "@/lib/viewportMemory";
import {
  MARGIN_ZOOM,
  acquisitionPaneOrientation,
  toggleViewportExpanded,
} from "@/lib/viewportView";

import { cache } from "@/engine";
import { announceNativeVolume, registerNativePane } from "@/engine/panes";
import {
  PRIMARY_DRAGS,
  attachSliceControls,
} from "@/engine/slice/sliceControls";
import { createSlicePane } from "@/engine/slice/slicePane";

// The box and corner buttons every pane has.
import "@/components/VolumeViewport.css";
import "./nativeView.css";

// Badge text per pane orientation prop, as on the Cornerstone pane.
const PANE_LABELS = {
  AXIAL: "Axial",
  CORONAL: "Coronal",
  SAGITTAL: "Sagittal",
};

// The Tools panel's left-button choices, as the pane's drags. Select draws
// a mask rectangle, on a page that has a selection to add it to.
const PRIMARY_DRAG_OF = {
  [Enums.LeftClickOptions.WINDOW_LEVEL]: PRIMARY_DRAGS.window,
  [Enums.LeftClickOptions.CROSSHAIRS]: PRIMARY_DRAGS.crosshairs,
  [Enums.LeftClickOptions.SELECTION]: PRIMARY_DRAGS.selection,
};

// A rectangle is outlined in the selection's own green while it is drawn.
const SELECTION_OUTLINE = `rgb(${SELECTION_EDGE_COLOR.map((channel) =>
  Math.round(channel * 255),
).join(", ")})`;

// Cornerstone's numbers for how a pane combines what lies along its line of
// sight, which the pane keeps.
const BLEND_OF_VIEW = {
  [Enums.ViewOptions.PROJECTION]: 1,
  [Enums.ViewOptions.MIN_PROJECTION]: 2,
};
const ONE_SLICE = 0;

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
 * @param {string} props.viewportId The pane's id, as in VolumeView.
 * @param {string} props.volumeId A volume of Mirabelle's own loader.
 * @param {string} props.orientation "AXIAL", "SAGITTAL" or "CORONAL".
 * @param {object} props.group The exam's pane group (engine/slice/sliceGroup).
 * @param {string} props.lineColour The colour of this pane's plane where the
 *   other panes draw it as a crosshair line.
 * @param {string} [props.segmentationId] The Mask page's selection, which a
 *   rectangle drawn with the Select tool is added to.
 */
function NativeVolumeViewport({
  viewportId,
  volumeId,
  orientation,
  group,
  lineColour,
  segmentationId,
}) {
  const dispatch = useDispatch();
  const elementRef = useRef(null);
  const paneRef = useRef(null);
  const [failed, setFailed] = useState(false);
  useNotifyWhenShown(failed ? messages.engine.paneFailed : null);
  // The exam's volume, followed as an object and not only by its id: the
  // viewer is kept while an exam reloads (HeldViewer), and its Reload puts a
  // new volume under the same id. Followed by id, the panes kept the one let
  // go and drew black.
  const volume = cache.getVolume(volumeId);
  const [readyVolume, setReadyVolume] = useState(null);
  const [expanded, setExpanded] = useState(false);

  const viewMode = useSelector((state) => state.options.view);
  // MIP / MinIP take in the whole volume, so scrolling changes nothing.
  const isProjection = BLEND_OF_VIEW[viewMode] !== undefined;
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

  // Same full-size behaviour as the Cornerstone pane (VolumeViewport). Kept
  // in a ref too, for the view memory: by the time a pane tears down, React
  // has rewritten its classes and the "expanded" one is gone.
  const expandedRef = useRef(false);
  const handleToggleExpand = useCallback(() => {
    const nowExpanded = toggleViewportExpanded(elementRef.current);
    expandedRef.current = nowExpanded;
    setExpanded(nowExpanded);
  }, []);

  // React rewrites the class list whenever it changes, dropping the classes
  // the toggle set by hand. Put them back before the browser paints.
  useLayoutEffect(() => {
    const wrapper = elementRef.current;
    if (!wrapper?.parentElement?.classList.contains("expanded")) return;
    wrapper.classList.toggle("expanded", expandedRef.current);
    wrapper.classList.toggle("minimized", !expandedRef.current);
  });

  useEffect(() => {
    const wrapper = elementRef.current;
    wrapper.addEventListener("dblclick", handleToggleExpand);
    return () => wrapper.removeEventListener("dblclick", handleToggleExpand);
  }, [handleToggleExpand]);

  // The pane itself, for as long as this component is on the page.
  useEffect(() => {
    const element = elementRef.current;
    const canvas = addCanvas(element);
    let pane = null;
    try {
      pane = createSlicePane({ element, canvas, id: viewportId });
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
    const leaveGroup = group.add(pane, { colour: lineColour });
    const detachControls = attachSliceControls(pane, {
      getPrimaryDrag: () => PRIMARY_DRAG_OF[leftClickRef.current],
      getSecondaryDrag: () => rightClickRef.current,
      onCrosshair: (_pane, world) => group.centerOn(world),
      getSelectionId: () => segmentationIdRef.current,
      selectionColour: SELECTION_OUTLINE,
    });
    return () => {
      detachControls();
      leaveGroup();
      unregister();
      pane.dispose();
      canvas.remove();
      paneRef.current = null;
    };
  }, [viewportId, group, lineColour]);

  // The exam's volume, the view it was left with, and what is drawn over it.
  useEffect(() => {
    const pane = paneRef.current;
    const element = elementRef.current;
    const paneOrientation = acquisitionPaneOrientation(volume, orientation);
    if (!pane || !volume || !paneOrientation) return undefined;

    // A pane coming back from full size starts in the grid again. So does
    // one the last exam left full size, when the viewer was held for this
    // one (HeldViewer); the view memory below makes it full size again if
    // this exam was left that way.
    if (expandedRef.current) handleToggleExpand();
    setExpanded(false);
    pane.setVolume(volume, paneOrientation);
    // Leave a margin around the image so its edges (and the data-boundary
    // frame) are visible inside the panel.
    pane.setZoom(MARGIN_ZOOM);

    const examKey = currentExamKey();
    const detachViewMemory = attachViewMemory(pane, {
      viewKey: examKey ? `${examKey}:${viewportId}` : undefined,
      marginZoom: MARGIN_ZOOM,
      // A NIfTI file has no window of its own: the one it is given can
      // change while it loads (see niftiViewWindow).
      liveDefaultWindow: () => niftiViewWindow(volume, "volume"),
      examKey,
      isExpanded: () => expandedRef.current,
      toggleExpanded: handleToggleExpand,
      onResetEverything: () => {
        if (elementRef.current?.classList.contains("expanded")) {
          handleToggleExpand();
        }
      },
    });
    pane.render();
    const detachFrame = attachDataFrame(pane, element);
    const detachScrollbar = attachSliceScrollbar(pane, element);
    // After the scrollbar: its ticks go on the scrollbar's track.
    const detachPhiMarks = attachPhiMarks(pane, element);
    const detachSlicePlane = attachSlicePlane(pane, element);
    setReadyVolume(volume);
    // What follows the panes (the version line) hears that this one has an
    // exam now.
    announceNativeVolume();

    return () => {
      detachViewMemory();
      detachFrame?.();
      detachScrollbar?.();
      detachPhiMarks?.();
      detachSlicePlane();
    };
  }, [volume, orientation]);

  // Volume, MIP or MinIP: only how the pane combines what it looks through.
  // Again for a reloaded volume: taking it in set the pane back to one slice.
  useEffect(() => {
    const pane = paneRef.current;
    if (readyVolume !== volume || !pane || !volume) return;
    pane.setBlendMode(BLEND_OF_VIEW[viewMode] ?? ONE_SLICE);
    // A NIfTI file has no window of its own; see niftiViewWindow.
    const niftiWindow = niftiViewWindow(volume, viewMode);
    if (niftiWindow) pane.setProperties({ voiRange: niftiWindow }, volumeId);
  }, [viewMode, readyVolume, volume, volumeId]);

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
      id={viewportId}
      ref={elementRef}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDownCapture={() =>
        dispatch(setOption({ key: "viewport", value: viewportId }))
      }
      className={`volume-viewport viewport viewport--native${
        activeViewport === viewportId ? " active" : ""
      }${isProjection ? " projection" : ""}`}
    >
      <PaneHandle
        viewportId={viewportId}
        name={PANE_LABELS[orientation] ?? orientation}
        renderer="native"
      />
      {failed && (
        <p className="native-pane-note" role="alert">
          {messages.engine.paneFailed}
        </p>
      )}
      <ViewportExpandButton expanded={expanded} onToggle={handleToggleExpand} />
      <ViewportFitButton viewportId={viewportId} />
      <ViewportResetButton viewportId={viewportId} />
    </div>
  );
}

export default NativeVolumeViewport;

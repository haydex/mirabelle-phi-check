/**
 * The 3D pane drawn by Mirabelle's own renderer (volumePane.js) instead of
 * Cornerstone's, when Settings > Viewing > Viewer is the Native renderer.
 * The exam may have been loaded by Cornerstone or by Mirabelle's own engine:
 * this pane draws either.
 *
 * It takes the place of components/VolumeViewport3d and keeps everything
 * that pane has: presets and both sliders, turning, the corner buttons, the
 * view remembered per exam, the mask boxes, a SEG's shapes, and the PHI
 * marks with the check of the 3D picture.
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
import ViewportFrameRate from "@/components/ViewportFrameRate";
import ViewportResetButton from "@/components/ViewportResetButton";
import ViewportTurnButton from "@/components/ViewportTurnButton";
import ViewportTurnSpeed from "@/components/ViewportTurnSpeed";
import { setOption } from "@/features/optionSlice";
import { PhiPaneNote, attachPhi3dMarks } from "@/features/phi";
import { attachSegmentSurfaces, useBodyOpacity } from "@/features/seg";
import {
  presetForModality,
  useLeastMovingShare,
  useMovingLight,
} from "@/features/settings/settingsStore";
import PaneHandle from "@/features/volume-view/PaneHandle";
import { useAutoTurn3d } from "@/features/volume-view/useAutoTurn3d";
import { attachSlicePlanes3d } from "@/features/volume-view/slicePlanes3d";
import { currentExamKey } from "@/features/volume-view/viewportPanes";
import { subscribeAppearance } from "@/lib/appearance";
import { describeError } from "@/lib/describeError";
import { messages } from "@/lib/messages";
import { useNotifyWhenShown } from "@/lib/notificationLog";
import { getViewportBackground } from "@/lib/viewportBackground";
import { attachViewMemory } from "@/lib/viewportMemory";
import { toggleViewportExpanded } from "@/lib/viewportView";
import {
  detectModalityFromImageData,
  sampledVoxels,
  whenVolumeLoaded,
} from "@/lib/volumeModality";
import { presetNamed, thresholdedOpacityCurve } from "@/lib/volumePresets";
import { trimExamCache } from "@/utilities";

import { cache } from "@/engine";
import { announceNativeVolume, registerNativePane } from "@/engine/panes";
import { attachPaneControls } from "@/engine/volume3d/paneControls";
import { feedVolume } from "@/engine/volume3d/volumeFeed";
import { createVolumePane } from "@/engine/volume3d/volumePane";

// The box and corner buttons every pane has.
import "@/components/VolumeViewport.css";
import "./NativeVolumeViewport3d.css";

// Every exam's 3D pane moves at the size the last one's view ended on
// (the engine's movingSize.js).
const MOVING_SIZE_KIND = "viewer";

const FAILED_NOTE =
  "The Native renderer couldn't start here. Settings > Viewing > Viewer switches back to Cornerstone.";

// The pane draws into a canvas of its own, which it puts in the element and
// takes out again, and not one made by React: the canvas goes from each pane
// to the next, with the 3D textures of the exams still in memory
// (engine/volume3d/paneRenderers).
const CANVAS_CLASS = "native-3d-canvas";

function NativeVolumeViewport3d({
  viewportId,
  renderingEngine,
  volumeId,
  preset3d,
  modality,
}) {
  const dispatch = useDispatch();
  const elementRef = useRef(null);
  const paneRef = useRef(null);
  const [failed, setFailed] = useState(false);
  // A colour exam has no 3D view (engine/volume3d/volumeFeed): its 2D panes
  // show it, and this one says why it is empty.
  const [isColourExam, setIsColourExam] = useState(false);
  useNotifyWhenShown(failed ? FAILED_NOTE : null);
  useNotifyWhenShown(
    isColourExam && !failed ? messages.engine.no3dForColour : null,
    { kind: "info" },
  );
  // Counts the times the browser took the graphics context and gave it back:
  // the volume and its look have to be sent again each time.
  const [contextCount, setContextCount] = useState(0);
  // The exam's volume, followed as an object and not only by its id: the
  // viewer is kept while an exam reloads (HeldViewer), and its Reload puts a
  // new volume under the same id. Followed by id, the pane kept the one let
  // go.
  const volume = cache.getVolume(volumeId);
  const [readyVolumeId, setReadyVolumeId] = useState(null);
  const [expanded, setExpanded] = useState(false);
  // Setup runs once per volume, and has to see a choice made since it started.
  const presetRef = useRef(preset3d);
  presetRef.current = preset3d;
  // The preset this exam opens with, for Reset everything.
  const openingPresetRef = useRef(null);

  const opacity = useSelector((state) => state.options.opacity);
  const threshold = useSelector((state) => state.options.volumeThreshold);
  const activeViewport = useSelector((state) => state.options.viewport);
  const rightClick = useSelector((state) => state.options.rightClick);
  const rightClickRef = useRef(rightClick);
  rightClickRef.current = rightClick;
  // Below 1 while a SEG's segments are shown inside the body.
  const bodyOpacity = useBodyOpacity();

  const getPane = useCallback(() => paneRef.current, []);
  const {
    turning,
    toggleTurning,
    hold: holdTurning,
  } = useAutoTurn3d({
    getViewport: getPane,
    viewportId,
    elementRef,
    volumeId,
    ready: readyVolumeId === volumeId,
  });
  // Read through a ref: view memory keeps the first callback it gets.
  const holdTurningRef = useRef(holdTurning);
  holdTurningRef.current = holdTurning;

  // Same full-size behaviour as the Cornerstone pane (VolumeViewport3d).
  const expandedRef = useRef(false);
  const handleToggleExpand = useCallback(() => {
    const nowExpanded = toggleViewportExpanded(
      elementRef.current,
      renderingEngine,
    );
    expandedRef.current = nowExpanded;
    setExpanded(nowExpanded);
  }, [renderingEngine]);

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
    let pane;
    try {
      pane = createVolumePane({
        element: elementRef.current,
        id: viewportId,
        canvasClassName: CANVAS_CLASS,
        onContextRestored: () => setContextCount((count) => count + 1),
      });
    } catch (error) {
      console.error("[native-3d] couldn't start:", describeError(error));
      setFailed(true);
      return undefined;
    }
    paneRef.current = pane;
    const unregister = registerNativePane(pane);
    const detachControls = attachPaneControls(pane, {
      getSecondaryDrag: () => rightClickRef.current,
    });
    return () => {
      detachControls();
      unregister();
      pane.dispose();
      paneRef.current = null;
    };
  }, [viewportId]);

  // How small a view that moves may be drawn, and whether it is to be light
  // on the graphics card (Settings > 3D > Fastest possible renderer, and 3D
  // view while it moves with that off). After the effect above, so that a
  // new pane hears of it too.
  const leastMovingShare = useLeastMovingShare();
  const movingLight = useMovingLight();
  useEffect(() => {
    paneRef.current?.setLeastMovingShare(leastMovingShare, MOVING_SIZE_KIND, {
      light: movingLight,
    });
  }, [leastMovingShare, movingLight, viewportId]);

  // The exam's volume, its opening preset and the view it was left with.
  useEffect(() => {
    const pane = paneRef.current;
    // No volume: one let go for a reload, while the viewer is held for it.
    if (!pane || !volume) return undefined;
    // Left full size by the last exam, when the viewer was held for this one
    // (HeldViewer): back in the grid. The view memory below makes it full
    // size again if this exam was left that way.
    if (expandedRef.current) handleToggleExpand();
    setIsColourExam(Boolean(volume.isColour));
    let stopFeeding = () => {};
    try {
      stopFeeding = feedVolume(volumeId, pane);
    } catch (error) {
      console.error(
        "[native-3d] couldn't show the volume:",
        describeError(error),
      );
      setFailed(true);
      return undefined;
    }
    if (!pane.hasVolume()) return stopFeeding;
    // The exam just left keeps its 3D texture for its return, and this one's
    // is here now. Past the memory limit, the kept textures are the first
    // thing to go (utilities.js).
    trimExamCache();

    const stopWaitingForValues = choosePreset();
    const examKey = currentExamKey();
    const detachViewMemory = attachViewMemory(pane, {
      viewKey: examKey ? `${examKey}:${viewportId}` : undefined,
      examKey,
      isExpanded: () => expandedRef.current,
      toggleExpanded: handleToggleExpand,
      onResetCamera: () => holdTurningRef.current(),
      onResetEverything: () => {
        if (elementRef.current?.classList.contains("expanded")) {
          handleToggleExpand();
        }
        dispatch(setOption({ key: "preset", value: openingPresetRef.current }));
      },
    });
    // The same marks, picture check and SEG shapes as the Cornerstone pane.
    const detachPhiMarks = attachPhi3dMarks(pane, elementRef.current);
    const detachSegmentSurfaces = attachSegmentSurfaces(pane);
    const detachSlicePlanes = attachSlicePlanes3d(pane, elementRef.current);
    setReadyVolumeId(volumeId);
    // The mask boxes are drawn by the page, which has to hear that this
    // pane can carry them now.
    announceNativeVolume();

    return () => {
      stopFeeding();
      stopWaitingForValues();
      detachViewMemory();
      detachPhiMarks();
      detachSegmentSurfaces();
      detachSlicePlanes();
    };
  }, [volume, volumeId, contextCount]);

  // The exam's preset: the one already picked, else the curator's choice for
  // its modality. With no modality to go on (a NIfTI file) the values have to
  // say, and they can't until the volume has loaded: until then it opens as
  // MR. Returns what stops that wait.
  function choosePreset() {
    const volume = cache.getVolume(volumeId);
    const isLoaded = Boolean(volume?.loadStatus?.loaded);
    const detected = () => detectModalityFromImageData(sampledVoxels(volume));
    const openingModality = modality || (isLoaded ? detected() : "MR");
    const openingPreset = presetForModality(openingModality);
    openingPresetRef.current = openingPreset;
    if (!presetRef.current) {
      dispatch(setOption({ key: "preset", value: openingPreset }));
    }
    if (modality || isLoaded) return () => {};

    return whenVolumeLoaded(volumeId, () => {
      const preset = presetForModality(detected());
      openingPresetRef.current = preset;
      // The curator's own choice, made while it loaded, stands.
      const isOurs = [null, undefined, openingPreset].includes(
        presetRef.current,
      );
      if (isOurs && preset !== openingPreset) {
        dispatch(setOption({ key: "preset", value: preset }));
      }
    });
  }

  // The preset with both sliders on its curve: the threshold hides what is
  // below it, and the opacity fades what is left (as in VolumeViewport3d).
  useEffect(() => {
    const preset = presetNamed(preset3d);
    if (!paneRef.current || !preset) return;
    paneRef.current.setAppearance({
      preset,
      opacityCurve: thresholdedOpacityCurve(preset, threshold),
      opacityScale: opacity * bodyOpacity,
    });
  }, [preset3d, opacity, bodyOpacity, threshold, contextCount]);

  // The pane's own background: Appearance's "3D viewport background", black
  // unless changed. The PHI check reads its own frame on black (volumePane).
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
      className={`volume-viewport viewport viewport--3d viewport--native-3d${
        activeViewport === viewportId ? " active" : ""
      }`}
    >
      <PaneHandle viewportId={viewportId} name="3D" renderer="native" />
      <PhiPaneNote />
      {failed && (
        <p className="native-3d-note" role="alert">
          {FAILED_NOTE}
        </p>
      )}
      {isColourExam && !failed && (
        <p className="native-3d-note">{messages.engine.no3dForColour}</p>
      )}
      <ViewportExpandButton expanded={expanded} onToggle={handleToggleExpand} />
      <ViewportFitButton viewportId={viewportId} />
      <ViewportResetButton viewportId={viewportId} />
      <ViewportTurnButton turning={turning} onToggle={toggleTurning} />
      <ViewportTurnSpeed />
      <ViewportFrameRate elementRef={elementRef} turning={turning} />
    </div>
  );
}

export default NativeVolumeViewport3d;

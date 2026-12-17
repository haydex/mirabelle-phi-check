/**
 **/
import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
} from "react";

import { cornerstone, cornerstoneTools } from "@/engine/cornerstoneLink";
import { Enums, ToolsEnums as csToolsEnums } from "@/engine/enums";
import { useSelector, useDispatch } from "react-redux";
import { setPresets } from "@/features/presentationSlice";
import { setOption } from "@/features/optionSlice";
import { describeError } from "@/lib/describeError";
import { getViewportBackground } from "@/lib/viewportBackground";
import { attachViewMemory } from "@/lib/viewportMemory";
import { attachSlicePlanes3d } from "@/features/volume-view/slicePlanes3d";
import { currentExamKey } from "@/features/volume-view/viewportPanes";
import { toggleViewportExpanded } from "@/lib/viewportView";
import { presetNamed, thresholdedOpacityCurve } from "@/lib/volumePresets";
import PaneHandle from "@/features/volume-view/PaneHandle";
import ViewportExpandButton from "@/components/ViewportExpandButton";
import ViewportFitButton from "@/components/ViewportFitButton";
import ViewportFrameRate from "@/components/ViewportFrameRate";
import ViewportResetButton from "@/components/ViewportResetButton";
import ViewportTurnButton from "@/components/ViewportTurnButton";
import ViewportTurnSpeed from "@/components/ViewportTurnSpeed";
import { attachPhi3dMarks, PhiPaneNote } from "@/features/phi";
import { attachSegmentSurfaces, useBodyOpacity } from "@/features/seg";
import { useAutoTurn3d } from "@/features/volume-view/useAutoTurn3d";
import { presetForModality } from "@/features/settings/settingsStore";
import {
  detectModalityFromImageData,
  sampledVoxels,
  whenVolumeLoaded,
} from "@/lib/volumeModality";

import "./VolumeViewport3d.css";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { RenderingEngine, volumeLoader } = cornerstone;
const { eventTarget } = cornerstone;

const { Events } = Enums;

const { CONSTANTS, setVolumesForViewports } = cornerstone;

const {
  PanTool,
  WindowLevelTool,
  StackScrollTool,
  ZoomTool,
  PlanarRotateTool,
  ToolGroupManager,
  segmentation,
  utilities: cstUtils,
} = cornerstoneTools;

const { segmentation: segmentationUtils } = cstUtils;

const { ViewportType } = Enums;

// Applies the two sliders to the active preset's opacity curve: the threshold
// hides everything below it and the opacity fades what's left. The preset's curve
// spans the scalar range it was designed for, and that decides which tissues
// show, so neither slider replaces it. With the threshold off and the opacity at
// 1 the view is the preset as is.
function applyVolumeOpacity(viewport, opacity, threshold) {
  const volumeActor = viewport?.getActors()[0]?.actor;
  // Cornerstone 5 hands back the chosen preset's name (3 handed back the
  // preset itself).
  const presetName = volumeActor && viewport.getProperties()?.preset;
  const preset = presetName && presetNamed(presetName);
  if (!preset) return;

  const property = volumeActor.getProperty();
  const fn = property.getScalarOpacity(0);
  const curve = thresholdedOpacityCurve(preset, threshold);

  fn.removeAllPoints();
  for (const [value, pointOpacity] of curve) {
    fn.addPoint(value, pointOpacity * opacity);
  }

  property.setScalarOpacity(0, fn);
  viewport.render();
}

function VolumeViewport3d({
  viewportId,
  renderingEngine,
  toolGroup,
  volumeId,
  orientation,
  preset3d,
  modality,
}) {
  const dispatch = useDispatch();
  const elementRef = useRef(null);
  // Setup runs once per volume, and has to see a choice made since it started.
  const presetRef = useRef(preset3d);
  presetRef.current = preset3d;
  const [expanded, setExpanded] = useState(false);
  const phiMarksDetachRef = useRef(null);
  const segmentSurfacesDetachRef = useRef(null);
  const slicePlanesDetachRef = useRef(null);
  const viewMemoryDetachRef = useRef(null);
  // The preset this exam opens with, for Reset everything.
  const openingPresetRef = useRef(null);
  // The volume this pane has finished setting up. It turns by itself only
  // after that, so the view it opens with is the one Reset goes back to.
  const [readyVolumeId, setReadyVolumeId] = useState(null);
  const {
    turning,
    toggleTurning,
    hold: holdTurning,
  } = useAutoTurn3d({
    renderingEngine,
    viewportId,
    elementRef,
    volumeId,
    ready: readyVolumeId === volumeId,
  });
  // A camera reset stops the turning, or the view would leave where it went
  // back to. Read through a ref: view memory keeps the first callback it gets.
  const holdTurningRef = useRef(holdTurning);
  holdTurningRef.current = holdTurning;

  const opacity = useSelector((state) => state.options.opacity);
  const threshold = useSelector((state) => state.options.volumeThreshold);
  // Below 1 while a SEG's segments are shown inside the body, so they can be
  // seen through it (the Segments panel's Body choice).
  const bodyOpacity = useBodyOpacity();
  const activeViewport = useSelector((state) => state.options.viewport);

  let realOrientation = Enums.OrientationAxis.ACQUISITION;
  if (orientation == "SAGITTAL") {
    realOrientation = Enums.OrientationAxis.SAGITTAL;
  }
  if (orientation == "AXIAL") {
    realOrientation = Enums.OrientationAxis.AXIAL;
  }
  if (orientation == "CORONAL") {
    realOrientation = Enums.OrientationAxis.CORONAL;
  }

  const segmentationIds = segmentation.state
    .getSegmentations()
    .map((seg) => seg.segmentationId);

  // Expand this pane to fill the grid (or restore it), keeping the button icon
  // in sync with the DOM the toggle just mutated. Shared by the double-click
  // gesture and the on-pane expand button.
  // Also kept in a ref for the view memory: by the time a pane tears down,
  // React has rewritten its classes and the "expanded" one is gone.
  const expandedRef = useRef(false);
  const handleToggleExpand = useCallback(() => {
    const nowExpanded = toggleViewportExpanded(
      elementRef.current,
      renderingEngine,
    );
    expandedRef.current = nowExpanded;
    setExpanded(nowExpanded);
  }, [renderingEngine]);

  // React rewrites the class list whenever it changes (a pane becoming active,
  // a projection), dropping the classes the toggle set by hand. Put them back
  // before the browser paints.
  useLayoutEffect(() => {
    const wrapper = elementRef.current;
    if (!wrapper?.parentElement?.classList.contains("expanded")) return;
    wrapper.classList.toggle("expanded", expandedRef.current);
    wrapper.classList.toggle("minimized", !expandedRef.current);
  });

  useEffect(() => {
    const wrapper = elementRef.current;
    if (!wrapper) return;

    wrapper.addEventListener("dblclick", handleToggleExpand);
    return () => {
      wrapper.removeEventListener("dblclick", handleToggleExpand);
    };
  }, [handleToggleExpand]);

  // Set default preset based on modality: the curator's choice per modality
  // in Settings (features/settings).
  const getDefaultPresetForModality = (modality, currentPreset) => {
    // If a preset is already explicitly set, use it
    if (currentPreset) return currentPreset;
    return presetForModality(modality);
  };

  useEffect(() => {
    // Navigation can supersede this setup while it awaits. Past that point it
    // must not keep driving the viewport: it has been disabled (or re-enabled
    // as a new viewport object) by then, and calls into the old one hit a
    // torn-down renderer ("Cannot read properties of null (reading
    // 'getViewUp')"), which surfaces as an error toast when the rejection
    // escapes. Same guard as VolumeViewport.
    let cancelled = false;
    // True once this run no longer owns the viewport it set up.
    const superseded = (viewport) =>
      cancelled || renderingEngine.getViewport(viewportId) !== viewport;

    let stopWaitingForValues = () => {};

    const setup = async () => {
      const viewportInputArray = {
        viewportId,
        type: Enums.ViewportType.VOLUME_3D,
        element: elementRef.current,
        defaultOptions: {
          orientation: realOrientation,
          // Black in every theme: see .viewport--3d in RouteLayout.css.
          background: getViewportBackground(elementRef.current),
        },
      };

      renderingEngine.enableElement(viewportInputArray);

      // Get the volume viewport that was created
      const viewport = renderingEngine.getViewport(viewportId);

      toolGroup.addViewport(viewportId, renderingEngine.id);

      // Set the volume on the viewport and it's default properties
      // viewport.setVolumes([{ volumeId }])
      await setVolumesForViewports(
        renderingEngine,
        [{ volumeId }],
        [viewportId],
      );

      if (superseded(viewport)) return;

      // With no modality to go on (a NIfTI file), the values have to say, and they
      // can't until the volume has loaded. Until then it opens as MR.
      const volume = cornerstone.cache.getVolume(volumeId);
      const isLoaded = Boolean(volume?.loadStatus?.loaded);
      let effectiveModality = modality;
      if (!effectiveModality) {
        effectiveModality = isLoaded
          ? detectModalityFromImageData(sampledVoxels(volume))
          : "MR";
      }

      // Set default preset based on modality
      const defaultPreset = getDefaultPresetForModality(
        effectiveModality,
        presetRef.current,
      );
      console.log(
        `Setting preset: ${defaultPreset} for modality: ${effectiveModality}`,
      );
      openingPresetRef.current = getDefaultPresetForModality(
        effectiveModality,
        null,
      );

      await viewport.setProperties({
        preset: defaultPreset,
      });

      if (superseded(viewport)) return;

      // Notify parent if preset was auto-selected and differs from current
      if (defaultPreset !== presetRef.current) {
        dispatch(setOption({ key: "preset", value: defaultPreset }));
      }

      if (!modality && !isLoaded && volume) {
        stopWaitingForValues = whenVolumeLoaded(volumeId, async () => {
          if (superseded(viewport)) return;
          const preset = getDefaultPresetForModality(
            detectModalityFromImageData(sampledVoxels(volume)),
            null,
          );
          openingPresetRef.current = preset;
          // The curator's own choice, made while it loaded, stands.
          const isOurs = [null, undefined, defaultPreset].includes(
            presetRef.current,
          );
          if (!isOurs || preset === defaultPreset) return;
          await viewport.setProperties({ preset });
          if (superseded(viewport)) return;
          dispatch(setOption({ key: "preset", value: preset }));
          viewport.render();
        });
      }

      // Back to where the curator left this pane on this exam, if they've been
      // here. Without an exam in the URL, nothing is remembered.
      const examKey = currentExamKey();
      viewMemoryDetachRef.current = attachViewMemory(viewport, {
        viewKey: examKey ? `${examKey}:${viewportId}` : undefined,
        examKey,
        isExpanded: () => expandedRef.current,
        toggleExpanded: handleToggleExpand,
        onResetCamera: () => holdTurningRef.current(),
        onResetEverything: () => {
          if (elementRef.current?.classList.contains("expanded")) {
            handleToggleExpand();
          }
          dispatch(
            setOption({ key: "preset", value: openingPresetRef.current }),
          );
        },
      });

      // Render the image
      viewport.render();

      phiMarksDetachRef.current?.();
      phiMarksDetachRef.current = attachPhi3dMarks(
        viewport,
        elementRef.current,
      );
      // A SEG's segments, as shapes inside the volume. Nothing on other exams.
      segmentSurfacesDetachRef.current?.();
      segmentSurfacesDetachRef.current = attachSegmentSurfaces(viewport);
      slicePlanesDetachRef.current?.();
      slicePlanesDetachRef.current = attachSlicePlanes3d(
        viewport,
        elementRef.current,
      );
      setReadyVolumeId(volumeId);
    };

    setup().catch((error) => {
      if (cancelled) {
        // Torn down mid-setup by navigation; the library call it was awaiting
        // failed against the dead viewport. Expected — don't toast it.
        console.log(
          "[VolumeViewport3d] setup aborted by navigation",
          describeError(error),
        );
        return;
      }
      throw error;
    });

    // The cleanup only cancels the in-flight setup. No
    // segmentation-representation cleanup here: `loadVolumeAndSegmentation`
    // already calls removeAllSegmentationRepresentations() inside volume.load(),
    // right before it re-creates the segmentation and fires "VolumeReallyLoaded"
    // — a non-racy cleanup in the same async flow. Doing it again here raced the
    // re-render's cleanup against that event: on a cached/fast load the event
    // fired first (rep added + activated), then this cleanup wiped the new rep,
    // leaving the scissors with "No active segmentation detected".
    return () => {
      cancelled = true;
      stopWaitingForValues();
      viewMemoryDetachRef.current?.();
      viewMemoryDetachRef.current = null;
      segmentSurfacesDetachRef.current?.();
      segmentSurfacesDetachRef.current = null;
      slicePlanesDetachRef.current?.();
      slicePlanesDetachRef.current = null;
    };
  }, [elementRef, volumeId]);

  // On unmount (leaving this route), remove the 3D viewport from the shared
  // rendering engine so it doesn't linger and re-render with stale volume/box
  // actors, which breaks the next route (e.g. the stack viewer). We do this only
  // on unmount — not on every volumeId change — so volume↔volume navigation
  // keeps the viewport and its active segmentation intact.
  useEffect(() => {
    return () => {
      phiMarksDetachRef.current?.();
      phiMarksDetachRef.current = null;
      try {
        renderingEngine?.disableElement(viewportId);
      } catch (error) {
        console.warn(
          "[VolumeViewport3d] disableElement failed",
          describeError(error),
        );
      }
    };
  }, []);

  // Keep the volume at the sliders' values. Applying a preset replaces the curve,
  // on every exam load and preset change, so each of those re-applies them.
  useEffect(() => {
    const element = elementRef.current;
    const apply = () =>
      applyVolumeOpacity(
        renderingEngine?.getViewport(viewportId),
        opacity * bodyOpacity,
        threshold,
      );

    apply();
    element.addEventListener(Events.PRESET_MODIFIED, apply);
    return () => element.removeEventListener(Events.PRESET_MODIFIED, apply);
  }, [renderingEngine, viewportId, opacity, bodyOpacity, threshold]);

  // useEffect(() => {
  //   const viewport = renderingEngine.getViewport(viewportId);
  //   viewport.setProperties({
  //     preset: preset3d,
  //   });
  //   viewport.render();
  // }, [preset3d]);

  return (
    <div
      id={viewportId}
      ref={elementRef}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDownCapture={() =>
        dispatch(setOption({ key: "viewport", value: viewportId }))
      }
      className={`volume-viewport viewport viewport--3d${
        activeViewport === viewportId ? " active" : ""
      }`}
    >
      <PaneHandle viewportId={viewportId} name="3D" renderer="cornerstone" />
      <PhiPaneNote />
      <ViewportExpandButton expanded={expanded} onToggle={handleToggleExpand} />
      <ViewportFitButton viewportId={viewportId} />
      <ViewportResetButton viewportId={viewportId} />
      <ViewportTurnButton turning={turning} onToggle={toggleTurning} />
      <ViewportTurnSpeed />
      <ViewportFrameRate elementRef={elementRef} turning={turning} />
    </div>
  );
}

export default VolumeViewport3d;

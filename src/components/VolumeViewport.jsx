/**
 * Simple volume display panel. Assumes the volume has already
 * been created and loaded into the cache. Accepts volumeId as a prop
 **/
import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
} from "react";
import { useSelector, useDispatch } from "react-redux";
import { setOption } from "@/features/optionSlice";
import { describeError } from "@/lib/describeError";
import { attachDataFrame, removeMaskBox2D } from "@/lib/viewportFrame";
import { attachSliceScrollbar } from "@/lib/sliceScrollbar";
import { getViewportBackground } from "@/lib/viewportBackground";
import { attachViewMemory } from "@/lib/viewportMemory";
import { attachSlicePlane } from "@/features/volume-view/slicePlanes3d";
import { currentExamKey } from "@/features/volume-view/viewportPanes";
import { attachPhiMarks } from "@/features/phi";
import { syncSegmentPane } from "@/features/seg";
import {
  MARGIN_ZOOM,
  acquisitionPaneOrientation,
  toggleViewportExpanded,
} from "@/lib/viewportView";
import PaneHandle from "@/features/volume-view/PaneHandle";
import ViewportExpandButton from "@/components/ViewportExpandButton";
import ViewportFitButton from "@/components/ViewportFitButton";
import ViewportResetButton from "@/components/ViewportResetButton";
import { niftiViewWindow } from "@/features/nifti-review/niftiViewWindow";

import { cornerstone, cornerstoneTools } from "@/engine/cornerstoneLink";
import { Enums, ToolsEnums as csToolsEnums } from "@/engine/enums";

import "./VolumeViewport.css";
import { re } from "mathjs";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { RenderingEngine, volumeLoader } = cornerstone;
const { eventTarget } = cornerstone;

const { Events } = Enums;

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

window.eventTarget = eventTarget;

// Badge text per pane orientation prop.
const PANE_LABELS = {
  AXIAL: "Axial",
  CORONAL: "Coronal",
  SAGITTAL: "Sagittal",
};

function VolumeViewport({
  viewportId,
  renderingEngine,
  voiSynchronizer,
  toolGroup,
  volumeId,
  orientation,
  segmentationId,
}) {
  const viewMode = useSelector((state) => state.options.view);
  // MIP / MinIP: the slab spans the whole volume, so scrolling changes nothing.
  const isProjection =
    viewMode === "projection" || viewMode === "min_projection";
  const activeViewport = useSelector((state) => state.options.viewport);
  // The volume that setup has finished for.
  const [readyVolumeId, setReadyVolumeId] = useState(null);
  // What the viewport is showing. Setting a volume shows it as a plain volume.
  const shownViewRef = useRef("volume");
  const [expanded, setExpanded] = useState(false);
  const dispatch = useDispatch();

  const elementRef = useRef(null);
  const frameDetachRef = useRef(null);
  const scrollbarDetachRef = useRef(null);
  const phiMarksDetachRef = useRef(null);
  const slicePlaneDetachRef = useRef(null);
  const viewMemoryDetachRef = useRef(null);
  const volumeLoadedListenerRef = useRef(null);

  window.re = renderingEngine;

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

  useEffect(() => {
    // Navigation can supersede this setup while it awaits. Past that point it
    // must not keep driving the viewport: its id has been disabled or
    // re-enabled with a new viewport object by then, and calls into the old
    // one hit a torn-down renderer ("Cannot read properties of null (reading
    // 'getViewUp')").
    let cancelled = false;

    const setup = async () => {
      // Remove any leftover minimized/expanded classes on volume change
      const wrapper = elementRef.current;
      if (wrapper && wrapper.parentNode) {
        Array.from(wrapper.parentNode.children).forEach((child) => {
          child.classList.remove("minimized", "expanded");
        });
        wrapper.classList.remove("minimized", "expanded");
        wrapper.parentElement.classList.remove("expanded");
        // Classes just cleared — keep the expand button's icon in sync.
        setExpanded(false);

        /* A hack to force-render a viewport */
        renderingEngine.resize(true, true);
        renderingEngine.render();
      }

      // elementRef.current.addEventListener(
      //   Enums.Events.VOLUME_LOADED,
      //   (evt) => {
      //   }
      // );

      const viewportInput = {
        viewportId,
        type: Enums.ViewportType.ORTHOGRAPHIC,
        element: elementRef.current,
        defaultOptions: {
          orientation: realOrientation,
          background: getViewportBackground(elementRef.current),
        },
      };

      renderingEngine.enableElement(viewportInput);

      voiSynchronizer.add({
        renderingEngineId: renderingEngine.id,
        viewportId,
      });

      // Get the volume viewport that was created
      const viewport = renderingEngine.getViewport(viewportId);

      // Add the mask segmentation's labelmap representation to this viewport and
      // activate it so the scissors can paint into it. Driven both by the
      // VolumeReallyLoaded event (fresh, async volume load) AND by the immediate
      // call below (cached load) — see that call's comment for why the event
      // alone isn't enough.
      const applyMaskSegmentation = (readySegmentationId) => {
        if (
          !readySegmentationId ||
          !segmentation.state.getSegmentation(readySegmentationId)
        ) {
          return;
        }
        // Hide the raw labelmap before adding the rep so only the clean overlay
        // box (drawn by MaskIEC) shows — doing it here, where the rep is added,
        // avoids a timing race with MaskIEC's effect.
        try {
          segmentation.config.style.setStyle(
            {
              segmentationId: readySegmentationId,
              type: csToolsEnums.SegmentationRepresentations.Labelmap,
            },
            { renderFill: false, renderOutline: false },
          );
        } catch (error) {
          console.warn(
            "[VolumeViewport] could not hide mask labelmap",
            describeError(error),
          );
        }
        segmentation.addLabelmapRepresentationToViewport(viewportId, [
          { segmentationId: readySegmentationId },
        ]);
        // Colour the segment green so the scissors' in-progress rectangle
        // matches the selection box — the tool draws its drag rectangle in
        // the segment colour even though the labelmap fill itself is hidden.
        // Must run AFTER the representation is added: setSegmentIndexColor
        // resolves the rep's colour LUT and throws without one. (StackViewport
        // does the same for the stack pane.)
        try {
          [1, 2].forEach((segmentIndex) =>
            segmentation.config.color.setSegmentIndexColor(
              viewportId,
              readySegmentationId,
              segmentIndex,
              [74, 222, 128, 255],
            ),
          );
        } catch (error) {
          console.warn(
            "[VolumeViewport] could not set mask segment colour",
            describeError(error),
          );
        }
        // Activate it so the scissors can paint; the new segmentation isn't
        // auto-activated on navigation (see StackViewport for the same fix).
        segmentation.activeSegmentation.setActiveSegmentation(
          viewportId,
          readySegmentationId,
        );
        // The segmentation is now active on this viewport, so drawing is safe.
        // Signal the tools panel to enable the selection (scissors) tool, which
        // is kept disabled while loading to avoid a "No active segmentation"
        // error if the user draws too early.
        cornerstone.triggerEvent(eventTarget, "AllowSegmentationDrawing", {
          volumeId,
          segmentationId: readySegmentationId,
        });
      };

      const onVolumeReallyLoaded = (evt) =>
        applyMaskSegmentation(evt.detail?.segmentationId);
      // Drop a listener left by a previous mount before adding this one, so old
      // listeners can't fire against a now-disabled viewport and don't
      // accumulate across navigation.
      eventTarget.removeEventListener(
        "VolumeReallyLoaded",
        volumeLoadedListenerRef.current,
      );
      eventTarget.addEventListener("VolumeReallyLoaded", onVolumeReallyLoaded);
      volumeLoadedListenerRef.current = onVolumeReallyLoaded;

      toolGroup.addViewport(viewportId, renderingEngine.id);

      // Set the volume on the viewport and it's default properties.
      // Awaited: setVolumes is async, and fire-and-forget puts its failure
      // outside this setup's catch — rapid navigation then surfaces it as an
      // unhandled rejection ("imageVolume ... does not exist" when the volume
      // was evicted, or "reading 'getViewUp'" when the continuation runs
      // against the torn-down renderer).
      await viewport.setVolumes([{ volumeId }]);

      // Superseded by a newer setup run (or unmounted) during the await.
      if (cancelled || renderingEngine.getViewport(viewportId) !== viewport) {
        return;
      }

      // Align this pane's anatomical camera to the volume's nearest voxel
      // axes: oblique acquisitions render square-on (so the selection box
      // tracks the cursor exactly) while each pane keeps its anatomical view
      // even when the voxel axes are permuted or flipped. Stored as the
      // viewport's orientation too, so every resetCamera() restores this
      // framing instead of the world-axis enum.
      const acqOrientation = acquisitionPaneOrientation(
        cornerstone.cache.getVolume(volumeId),
        orientation,
      );
      if (acqOrientation) {
        // Store the orientation on both slots Cornerstone reads during
        // camera resets: resetCamera() re-applies
        // viewportProperties.orientation (which setOrientation only fills
        // for string enums), and options.orientation feeds the other reset
        // paths. Without these, the next reset — e.g. the one inside the
        // labelmap addVolumes — snaps the camera back to the world axes.
        viewport.options.orientation = acqOrientation;
        viewport.viewportProperties.orientation = acqOrientation;
        viewport.setOrientation(acqOrientation);
      }

      // // Apply all active segmentations to the viewport
      const segmentationIds = segmentation.state
        .getSegmentations()
        .map((seg) => seg.segmentationId)
        .filter((segmentationId) => !segmentationId.startsWith("mask-"));

      await segmentation.addLabelmapRepresentationToViewportMap({
        [viewportId]: segmentationIds.map((segmentationId) => ({
          segmentationId,
        })),
      });

      // Superseded by a newer setup run (or unmounted) during the await.
      if (cancelled || renderingEngine.getViewport(viewportId) !== viewport) {
        return;
      }

      // A SEG's segments start out all shown in a new pane: hide and colour
      // them as the Segments panel has them.
      syncSegmentPane(viewportId);

      // Leave a margin around the image so its edges (and the data-boundary
      // frame) are visible inside the panel.
      viewport.setZoom(MARGIN_ZOOM, false);

      // Back to where the curator left this pane on this exam, if they've been
      // here. Without an exam in the URL, nothing is remembered.
      const examKey = currentExamKey();
      viewMemoryDetachRef.current = attachViewMemory(viewport, {
        viewKey: examKey ? `${examKey}:${viewportId}` : undefined,
        marginZoom: MARGIN_ZOOM,
        liveDefaultWindow: () => {
          const volume = cornerstone.cache.getVolume(volumeId);
          return volume ? niftiViewWindow(volume, "volume") : null;
        },
        examKey,
        isExpanded: () => expandedRef.current,
        toggleExpanded: handleToggleExpand,
        onResetEverything: () => {
          if (elementRef.current?.classList.contains("expanded")) {
            handleToggleExpand();
          }
        },
      });

      // Render the image
      viewport.render();

      // Draw the data-boundary frame (replacing any from a previous volume),
      // and clear any stale mask-box overlay left from a previous volume.
      frameDetachRef.current?.();
      frameDetachRef.current = attachDataFrame(viewport, elementRef.current);
      scrollbarDetachRef.current?.();
      scrollbarDetachRef.current = attachSliceScrollbar(
        viewport,
        elementRef.current,
      );
      // After the scrollbar: its ticks go on the scrollbar's track.
      phiMarksDetachRef.current?.();
      phiMarksDetachRef.current = attachPhiMarks(viewport, elementRef.current);
      slicePlaneDetachRef.current?.();
      slicePlaneDetachRef.current = attachSlicePlane(
        viewport,
        elementRef.current,
      );
      removeMaskBox2D(viewport);

      // On a cached revisit the volume is already loaded, so VolumeReallyLoaded
      // fired synchronously — inside MaskIEC's load, before this viewport was
      // mounted — and won't fire again. The segmentation already exists by now,
      // so apply it directly; without this the scissors has no active
      // segmentation after navigating away and back.
      applyMaskSegmentation(segmentationId);

      shownViewRef.current = "volume";
      setReadyVolumeId(volumeId);
    };

    setup().catch((error) => {
      if (cancelled) {
        // The viewport was torn down mid-setup by navigation; the library
        // call it was awaiting failed against the dead viewport. Expected.
        console.log(
          "[VolumeViewport] setup aborted by navigation",
          describeError(error),
        );
        return;
      }
      throw error;
    });

    return () => {
      cancelled = true;
      viewMemoryDetachRef.current?.();
      viewMemoryDetachRef.current = null;
    };
  }, [elementRef, volumeId]);

  // Tear down the data-boundary frame and remove this viewport from the shared
  // rendering engine on unmount, so it doesn't linger and contaminate the next
  // route (the engine is reused across routes).
  useEffect(() => {
    return () => {
      frameDetachRef.current?.();
      frameDetachRef.current = null;
      scrollbarDetachRef.current?.();
      scrollbarDetachRef.current = null;
      phiMarksDetachRef.current?.();
      phiMarksDetachRef.current = null;
      slicePlaneDetachRef.current?.();
      slicePlaneDetachRef.current = null;
      eventTarget.removeEventListener(
        "VolumeReallyLoaded",
        volumeLoadedListenerRef.current,
      );
      volumeLoadedListenerRef.current = null;
      try {
        renderingEngine?.disableElement(viewportId);
      } catch (error) {
        console.warn(
          "[VolumeViewport] disableElement failed",
          describeError(error),
        );
      }
    };
  }, []);

  useEffect(() => {
    // A choice made during setup, or carried over from the last volume, is applied
    // when setup finishes.
    if (readyVolumeId !== volumeId || shownViewRef.current === viewMode) return;

    const viewport = renderingEngine.getViewport(viewportId);
    const volume = cornerstone.cache.getVolume(volumeId);
    // The volume can be gone (LRU-evicted) while its images were still
    // streaming — don't throw on a view-mode toggle in that window.
    if (!viewport || !volume) return;
    shownViewRef.current = viewMode;

    // MIP and MinIP differ only in which sample along each ray wins; both
    // project through the whole volume.
    const projectionBlendMode = {
      projection: Enums.BlendModes.MAXIMUM_INTENSITY_BLEND,
      min_projection: Enums.BlendModes.MINIMUM_INTENSITY_BLEND,
    }[viewMode];

    if (projectionBlendMode !== undefined) {
      // Cornerstone places the slab's clipping planes at the focal point
      // plus and minus the slab thickness, in world millimeters. The physical
      // diagonal is the longest distance between any two points of the
      // volume, so from any slice, in any orientation, nothing is clipped.
      // (Using voxel counts here left thick-slice volumes partially
      // projected at either end.)
      const volSlab = Math.hypot(
        volume.dimensions[0] * volume.spacing[0],
        volume.dimensions[1] * volume.spacing[1],
        volume.dimensions[2] * volume.spacing[2],
      );

      viewport.setBlendMode(projectionBlendMode);
      viewport.setSlabThickness(volSlab);
    } else if (viewMode === "volume") {
      // Only what the projection changed: resetProperties would also move the
      // curator back to the middle slice and lose their zoom.
      viewport.setBlendMode(Enums.BlendModes.COMPOSITE);
      viewport.resetSlabThickness();
    }

    // A NIfTI file has no window of its own; see niftiViewWindow.
    const niftiWindow = niftiViewWindow(volume, viewMode);
    if (niftiWindow) {
      viewport.setProperties({ voiRange: niftiWindow }, volumeId);
    }

    viewport.render();
  }, [viewMode, readyVolumeId]);

  return (
    <>
      <div
        id={viewportId}
        ref={elementRef}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDownCapture={() =>
          dispatch(setOption({ key: "viewport", value: viewportId }))
        }
        className={`volume-viewport viewport${
          activeViewport === viewportId ? " active" : ""
        }${isProjection ? " projection" : ""}`}
      >
        <PaneHandle
          viewportId={viewportId}
          name={PANE_LABELS[orientation] ?? orientation}
          renderer="cornerstone"
        />
        <ViewportExpandButton
          expanded={expanded}
          onToggle={handleToggleExpand}
        />
        <ViewportFitButton viewportId={viewportId} />
        <ViewportResetButton viewportId={viewportId} />
      </div>
    </>
  );
}

export default VolumeViewport;

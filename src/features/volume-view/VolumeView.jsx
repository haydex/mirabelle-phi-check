import React, { useState, useEffect } from "react";

import { cornerstone, cornerstoneTools } from "@/engine/cornerstoneLink";
import { Enums, ToolsEnums as csToolsEnums } from "@/engine/enums";

import VolumeViewport from "@/components/VolumeViewport";
import VolumeViewport3d from "@/components/VolumeViewport3d";
import MaybeVolumeViewport3d from "@/components/MaybeVolumeViewport3d";
import { ToolsPanel } from "@/features/tools";
import useRendererResize from "@/hooks/useRendererResize";
import { get3dViewports } from "@/utilities";

import OperationsPanel from "@/components/OperationsPanel";

import "./VolumeView.css";
import { NativeVolumeViewport3d } from "@/features/native-3d";
import { usesNativeEngine } from "@/features/settings/settingsStore";
import PaneGrid, { usePaneGrid } from "./PaneGrid";
import { steadyTrackballRotateTool } from "@/lib/steadyTrackballRotate";
import { clampedRectangleScissorsTool } from "@/lib/clampedRectangleScissors";
import { resizeKeepingZoom } from "@/lib/viewportView";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { RenderingEngine } = cornerstone;

const { ToolGroupManager, BrushTool, StackScrollTool } = cornerstoneTools;

const { MouseBindings } = csToolsEnums;

export default function VolumeView({
  volumeId,
  segmentationId,
  preset3d,
  toolGroup,
  toolGroup3d,
  modality,
  // onToggleLeftPanel,
  // onToggleRightPanel,
}) {
  const [voiSynchronizer, setVoiSynchronizer] = useState();
  const [renderingEngine, setRenderingEngine] = useState();
  // const [preset3d, setPreset3d] = useState(preset3d);

  const [mip, setMip] = useState(false);

  // Which renderer draws the 3D pane: the Native renderer's when it is the
  // chosen viewer and this exam was opened with Cornerstone because it
  // couldn't read it. Decided once, as the exam opens: a change of viewer
  // reopens the exam (hooks/useReopenOnViewerChange), so no pane is swapped
  // under an exam that is on screen.
  const [hasNative3d] = useState(usesNativeEngine);
  const Viewport3d = hasNative3d ? NativeVolumeViewport3d : VolumeViewport3d;

  // The panes' grid, wherever the curator has put them (PaneGrid.jsx).
  const grid = usePaneGrid();

  useRendererResize(renderingEngine);

  useEffect(() => {
    const SteadyTrackballRotateTool = steadyTrackballRotateTool();
    cornerstoneTools.addTool(SteadyTrackballRotateTool);
    cornerstoneTools.addTool(BrushTool);
    cornerstoneTools.addTool(clampedRectangleScissorsTool());
    cornerstoneTools.addTool(StackScrollTool);

    if (!voiSynchronizer) {
      let voiSync = cornerstoneTools.SynchronizerManager.getSynchronizer(
        "vol_voi_syncronizer",
      );
      if (!voiSync) {
        voiSync = cornerstoneTools.synchronizers.createVOISynchronizer(
          "vol_voi_syncronizer",
        );
      }
      setVoiSynchronizer(voiSync);
    }

    // Only create a new rendering engine if one doesn't already exist
    let renderingEngine = cornerstone.getRenderingEngine("re1");
    if (renderingEngine === undefined) {
      renderingEngine = new RenderingEngine("re1");
    }

    toolGroup3d.addTool(SteadyTrackballRotateTool.toolName);

    toolGroup3d.setToolActive(SteadyTrackballRotateTool.toolName, {
      bindings: [
        {
          mouseButton: MouseBindings.Primary,
        },
        {
          numTouchPoints: 1,
        },
      ],
    });

    // TODO: this is for debug use only
    window.ToolGroupManager = ToolGroupManager;
    window.renderingEngine = renderingEngine;
    window.toolGroup2d = toolGroup;

    setRenderingEngine(renderingEngine);

    // Teardown function
    return () => {};
  }, []);

  useEffect(() => {
    const renderingEngine = cornerstone.getRenderingEngine("re1");
    if (!renderingEngine) return;

    // return the viewport that has a 3D volume type
    // const viewports = renderingEngine.getViewports();
    // const viewport3d = viewports.find(viewport => {
    //   return viewport.type === Enums.ViewportType.VOLUME_3D;
    // });
    const viewport3d = get3dViewports(renderingEngine);
    if (viewport3d) {
      viewport3d.setProperties({ preset: preset3d });
      viewport3d.render();
    }
  }, [preset3d]);

  // Only when the arrangement changes: panes open already fitted to it. A
  // line being dragged changes it at every step, so the pictures follow.
  useEffect(() => {
    if (!renderingEngine || renderingEngine.hasBeenDestroyed) return;
    grid.collapseExpandedPane();
    // Each pane keeps its zoom relative to its new size.
    resizeKeepingZoom(renderingEngine);
  }, [grid.arrangement]);

  if (renderingEngine == null) {
    return <div>Loading...</div>;
  }

  return (
    <PaneGrid grid={grid}>
      <VolumeViewport
        key="axial2d"
        viewportId="axial2d"
        volumeId={volumeId}
        renderingEngine={renderingEngine}
        voiSynchronizer={voiSynchronizer}
        toolGroup={toolGroup}
        segmentationId={segmentationId}
        orientation="AXIAL"
      />
      <Viewport3d
        key="coronal3d"
        viewportId="coronal3d"
        volumeId={volumeId}
        renderingEngine={renderingEngine}
        toolGroup={toolGroup3d}
        segmentationId={segmentationId}
        orientation="CORONAL"
        preset3d={preset3d}
        modality={modality}
      />
      <VolumeViewport
        key="coronal2d"
        viewportId="coronal2d"
        volumeId={volumeId}
        renderingEngine={renderingEngine}
        voiSynchronizer={voiSynchronizer}
        toolGroup={toolGroup}
        segmentationId={segmentationId}
        orientation="CORONAL"
      />
      <VolumeViewport
        key="sagittal2d"
        viewportId="sagittal2d"
        volumeId={volumeId}
        renderingEngine={renderingEngine}
        voiSynchronizer={voiSynchronizer}
        toolGroup={toolGroup}
        segmentationId={segmentationId}
        orientation="SAGITTAL"
      />
    </PaneGrid>
  );
}

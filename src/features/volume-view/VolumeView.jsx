import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useSelector } from "react-redux";
import { useParams } from "react-router-dom";

import { RenderingEngine } from "@cornerstonejs/core";
import * as cornerstone from "@cornerstonejs/core";
import * as cornerstoneTools from "@cornerstonejs/tools";

import VolumeViewport from "@/components/VolumeViewport";
import VolumeViewport3d from "@/components/VolumeViewport3d";
import MaybeVolumeViewport3d from "@/components/MaybeVolumeViewport3d";
import { ToolsPanel } from "@/features/tools";
import useRendererResize from "@/hooks/useRendererResize";
import { get3dViewports } from "@/utilities";

import OperationsPanel from "@/components/OperationsPanel";

import "./VolumeView.css";
import { examStartArrangement } from "@/features/settings/settingsStore";
import PaneDividers from "./PaneDividers";
import { sameArrangement } from "./paneArrangement";
import usePaneArrangement from "./usePaneArrangement";
import usePanePlacement from "./usePanePlacement";
import {
  closeExamLayout,
  examKeyFrom,
  hiddenPaneIds,
  openExamLayout,
} from "./viewportPanes";
import ViewerResizer from "@/components/ViewerResizer";
import { SteadyTrackballRotateTool } from "@/lib/steadyTrackballRotate";
import { ClampedRectangleScissorsTool } from "@/lib/clampedRectangleScissors";
import { resizeKeepingZoom } from "@/lib/viewportView";

const {
  ToolGroupManager,
  BrushTool,
  StackScrollTool,
  Enums: csToolsEnums,
} = cornerstoneTools;

const { MouseBindings } = csToolsEnums;

/** An arrangement's grid as the custom properties VolumeView.css reads. */
function gridProperties({ columns, rows, areas }) {
  const properties = {
    "--pane-column-tracks": columns,
    "--pane-row-tracks": rows,
  };
  Object.entries(areas).forEach(([pane, area]) => {
    properties[`--pane-area-${pane}`] = area;
  });
  return properties;
}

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

  // Panes that are off stay mounted, tiny: the mask boxes, tools and PHI marks
  // all go through every pane, and a pane added later would miss what they drew.
  const shownPanes = useSelector((state) => state.options.shownPanes);
  // Where the curator put them (paneArrangement.js). The panes stay in this
  // order in the page whatever the arrangement: it only moves them in the grid.
  const [arrangement, setArrangement] = usePaneArrangement();
  const placement = usePanePlacement();
  const gridRef = useRef(null);
  const examKey = examKeyFrom(useParams());

  // Each exam opens with the arrangement it was left with, and one not opened
  // yet with the Settings default. A layout effect, so the switch lands before
  // the panes set up and they open at their real size.
  useLayoutEffect(() => {
    const remembered = openExamLayout(examKey, () =>
      examStartArrangement(arrangement),
    );
    if (remembered && !sameArrangement(remembered, arrangement)) {
      setArrangement(remembered, { keep: false });
    }
    return () => closeExamLayout(examKey);
  }, [examKey]);

  useRendererResize(renderingEngine);

  useEffect(() => {
    cornerstoneTools.addTool(SteadyTrackballRotateTool);
    cornerstoneTools.addTool(BrushTool);
    cornerstoneTools.addTool(ClampedRectangleScissorsTool);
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
    //   return viewport.type === cornerstone.Enums.ViewportType.VOLUME_3D;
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
    // Through the pane's own button, which keeps that button's state in step.
    gridRef.current
      ?.querySelector(".viewport.expanded .viewport-expand-button")
      ?.click();
    // Each pane keeps its zoom relative to its new size.
    resizeKeepingZoom(renderingEngine);
  }, [arrangement]);

  if (renderingEngine == null) {
    return <div>Loading...</div>;
  }

  return (
    <div
      id="volume-view"
      className="viewer"
      ref={gridRef}
      data-pane-count={shownPanes.length}
      data-hidden-panes={hiddenPaneIds(shownPanes).join(" ")}
      data-arranged={placement ? "" : undefined}
      style={placement ? gridProperties(placement) : undefined}
    >
      <ViewerResizer />
      {/* <div id="viewer-resizer">
        <button
          id="left-resize-button"
          className="material-symbols-rounded "
          onClick={e => {
            e.currentTarget.classList.toggle("flipped");
            onToggleLeftPanel(e);
          }}
        >chevron_left</button>
        <button
          id="right-resize-button"
          className="material-symbols-rounded"
          onClick={e => {
            e.currentTarget.classList.toggle("flipped");
            onToggleRightPanel(e);
          }}
        >chevron_right</button>
      </div> */}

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
      <VolumeViewport3d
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
      {placement && <PaneDividers dividers={placement.dividers} />}
    </div>
  );
}

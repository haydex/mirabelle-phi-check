import React, { useState, useEffect } from "react";

import { cornerstone, cornerstoneTools } from "@/engine/cornerstoneLink";
import { ToolsEnums as csToolsEnums } from "@/engine/enums";
import useRendererResize from "@/hooks/useRendererResize";
import { setOption } from "@/features/optionSlice";
import { useDispatch } from "react-redux";

import StackViewport from "@/components/StackViewport";
import { ToolsPanel } from "@/features/tools";
import SliceBrowser from "./SliceBrowser";

import ViewerResizer from "@/components/ViewerResizer";
import { steadyTrackballRotateTool } from "@/lib/steadyTrackballRotate";

import "./StackView.css";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { RenderingEngine } = cornerstone;

const { ToolGroupManager, BrushTool, RectangleScissorsTool, StackScrollTool } =
  cornerstoneTools;

const { MouseBindings } = csToolsEnums;

const toolGroupId = "STACK_TOOL_GROUP_ID";

export default function StackView({
  frames,
  segmentationId,
  toolGroup,
  // The slice to open on, when coming back from the Tomo view.
  initialImageId,
  // Puts the Auto PHI masks switch in the slice column (see SliceBrowser).
  showAutoMaskToggle = false,
  // onToggleLeftPanel,
  // onToggleRightPanel,
}) {
  const [renderingEngine, setRenderingEngine] = useState();
  // The stack viewport once its stack is set; drives the slice browser.
  const [viewport, setViewport] = useState(null);
  const [initialImageIdIndex] = useState(() =>
    Math.max(frames?.indexOf(initialImageId) ?? 0, 0),
  );
  const dispatch = useDispatch();

  useRendererResize(renderingEngine);

  useEffect(() => {
    cornerstoneTools.addTool(steadyTrackballRotateTool());
    cornerstoneTools.addTool(StackScrollTool);

    // Only create a new rendering engine if one doesn't already exist
    let renderingEngine = cornerstone.getRenderingEngine("re1");
    if (renderingEngine === undefined) {
      renderingEngine = new RenderingEngine("re1");
    }

    // TODO: this is for debu use only
    window.ToolGroupManager = ToolGroupManager;
    window.renderingEngine = renderingEngine;
    window.toolGroup2d = toolGroup;

    setRenderingEngine(renderingEngine);

    cornerstone.triggerEvent(cornerstone.eventTarget, "VolumeReallyLoaded", {});

    // Teardown function
    return () => {};
  }, []);

  function handleImageChange(imageId) {
    dispatch(
      setOption({
        key: "currentImageId",
        value: imageId,
      }),
    );
  }

  if (renderingEngine == null) {
    return <div>Loading...</div>;
  }

  return (
    <div id="stack-view" className="viewer">
      <ViewerResizer />

      {/* <div id="viewer-resizer">
        <button
          id="left-resize-button"
          className="material-symbols-rounded"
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

      <StackViewport
        onImageChange={handleImageChange}
        frames={frames}
        toolGroup={toolGroup}
        renderingEngine={renderingEngine}
        segmentationId={segmentationId}
        viewportId="myviewport"
        initialImageIdIndex={initialImageIdIndex}
        onViewportReady={setViewport}
      />

      {/* Rendered from the start, before the viewport is ready, so the
          image pane is laid out at its final width. */}
      {frames?.length > 1 && (
        <SliceBrowser
          viewport={viewport}
          frames={frames}
          showAutoMaskToggle={showAutoMaskToggle}
        />
      )}
    </div>
  );
}

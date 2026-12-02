import React, { useState, useEffect, useRef } from "react";
import {
  cornerstoneTools,
  isCornerstoneStarted,
} from "@/engine/cornerstoneLink";
import { ToolsEnums as csToolsEnums } from "@/engine/enums";
import { useSelector, useDispatch } from "react-redux";
import { setFunction, setForm } from "@/features/maskingSlice";
import { Enums } from "@/features/presentationSlice";
import { setOption } from "@/features/optionSlice";
import { rememberChoice } from "@/features/settings/settingsStore";
import { clampedRectangleScissorsTool } from "@/lib/clampedRectangleScissors";

// Use this global to track when the tools have been added globally
let toolsLoaded = false;

const {
  ToolGroupManager,
  TrackballRotateTool,
  BrushTool,
  StackScrollTool,
  WindowLevelTool,
  CrosshairsTool,
  PanTool,
  ZoomTool,
} = cornerstoneTools;

const { MouseBindings } = csToolsEnums;

/**
 * Get the active tools for a given tool group and mouse button
 * @param {object} toolGroup - The tool group to check
 * @param {number} mouseButton - The mouse button to check (1 for left, 2 for right)
 * @return {array} - An array of active tool names for the given mouse button
 */
function getActiveTools(toolGroup, mouseButton) {
  let bindings = Object.keys(toolGroup.toolOptions)
    .map((key) => [
      key,
      toolGroup.toolOptions[key].bindings
        .map((binding) => binding.mouseButton)
        .filter((binding) => binding === mouseButton),
    ])
    .filter(([key, binding]) => binding.length > 0)
    .map(([key]) => key);

  return bindings;
}

export default function useToolsManager({
  toolGroup,
  toolGroup3d,
  defaultLeftClickMode,
  defaultRightClickMode,
  // The Settings entry the left button's choice is kept under, for Settings'
  // "Whole review" (features/settings).
  leftClickSetting,
}) {
  const _maskingOperation = useSelector((state) => state.masking.operation);
  const dispatch = useDispatch();

  // An exam Mirabelle's own engine shows has no Cornerstone tool group, and
  // Cornerstone may not be loaded at all. The choices made here are then only
  // kept in the options, which is where Mirabelle's own panes read them.
  if (!toolsLoaded && isCornerstoneStarted()) {
    // add tools globally to cornerstone, but only once ever
    cornerstoneTools.addTool(clampedRectangleScissorsTool());
    cornerstoneTools.addTool(StackScrollTool);
    cornerstoneTools.addTool(WindowLevelTool);
    cornerstoneTools.addTool(CrosshairsTool);
    cornerstoneTools.addTool(PanTool);
    cornerstoneTools.addTool(ZoomTool);
    toolsLoaded = true;
  }

  // Disable whatever tool is currently bound to the left-click, leaving nothing
  // active on the primary button. Used to keep the left-click inert while an
  // image loads instead of falling back to the window-level tool.
  const disableLeftClick = () => {
    if (!toolGroup) return;
    getActiveTools(toolGroup, MouseBindings.Primary).forEach((tool) => {
      toolGroup.setToolDisabled(tool);
    });
  };

  // Cornerstone's tool for each left-click choice, looked up only when there
  // is a tool group to set it on.
  const leftClickTools = {
    [Enums.LeftClickOptions.WINDOW_LEVEL]: () => WindowLevelTool,
    [Enums.LeftClickOptions.CROSSHAIRS]: () => CrosshairsTool,
    [Enums.LeftClickOptions.SELECTION]: () => clampedRectangleScissorsTool(),
  };

  const switchLeftClickMode = (new_mode) => {
    disableLeftClick();

    if (leftClickTools[new_mode] === undefined) {
      // nothing to do, not sure what is going on
      console.error("Left Click mode was invalid: ", new_mode);
      return;
    }

    // Record the active left-click tool so consumers can react to it — e.g. the
    // mask selection box only exposes its move/resize controls while the
    // selection tool is active, staying frozen and click-through under window
    // level / crosshairs.
    dispatch(setOption({ key: "leftClick", value: new_mode }));
    if (leftClickSetting) rememberChoice(leftClickSetting, new_mode);

    if (!toolGroup) return;
    toolGroup.setToolActive(leftClickTools[new_mode]().toolName, {
      bindings: [
        { mouseButton: csToolsEnums.MouseBindings.Primary },
        { numTouchPoints: 1 },
      ],
    });
  };

  const switchRightClickMode = (new_mode) => {
    if (toolGroup) {
      getActiveTools(toolGroup, MouseBindings.Secondary).forEach((tool) => {
        toolGroup.setToolDisabled(tool);
      });
    }
    if (toolGroup3d) {
      getActiveTools(toolGroup3d, MouseBindings.Secondary).forEach((tool) => {
        toolGroup3d.setToolDisabled(tool);
      });
    }

    const rightClickTools = {
      [Enums.RightClickOptions.PAN]: PanTool,
      [Enums.RightClickOptions.ZOOM]: ZoomTool,
    };
    const newTool = rightClickTools[new_mode];

    if (newTool === undefined) {
      console.error("Right Click mode was invalid: ", new_mode);
      return;
    }

    dispatch(setOption({ key: "rightClick", value: new_mode }));
    rememberChoice("rightClick", new_mode);

    if (!toolGroup) return;
    toolGroup.setToolActive(newTool.toolName, {
      bindings: [
        { mouseButton: csToolsEnums.MouseBindings.Secondary },
        { numTouchPoints: 2 },
      ],
    });
    if (toolGroup3d) {
      toolGroup3d.setToolActive(newTool.toolName, {
        bindings: [
          { mouseButton: csToolsEnums.MouseBindings.Secondary },
          { numTouchPoints: 2 },
        ],
      });
      // Disabling Zoom above took its wheel binding with it.
      toolGroup3d.setToolActive(ZoomTool.toolName, {
        bindings: [{ mouseButton: csToolsEnums.MouseBindings.Wheel }],
      });
    }
  };

  useEffect(() => {
    // On IEC navigation this panel remounts while MaskIEC still passes the
    // tool group it just destroyed (child effects run before MaskIEC's effect
    // recreates it). Setting tool modes on it then crashes: Crosshairs looks
    // its group up by id and finds nothing ("reading 'viewportsInfo'"). Skip
    // the stale group; this effect re-runs once the new one arrives.
    if (!toolGroup) {
      // No Cornerstone tool group (see the note at the top): the exam's
      // starting choices are set in the options alone.
      if (defaultLeftClickMode !== Enums.LeftClickOptions.SELECTION) {
        switchLeftClickMode(defaultLeftClickMode);
      }
      switchRightClickMode(defaultRightClickMode);
      return;
    }
    if (ToolGroupManager.getToolGroup(toolGroup.id) !== toolGroup) return;

    // add tools and setup default toolGroup actions
    toolGroup.addTool(clampedRectangleScissorsTool().toolName);
    toolGroup.addTool(StackScrollTool.toolName);
    toolGroup.addTool(WindowLevelTool.toolName);
    console.log(console.log(toolGroup));

    function getReferenceLineColor(viewportId) {
      return {
        axial2d: "rgb(200, 0, 0)",
        sagittal2d: "rgb(200,200,0)",
        coronal2d: "rgb(0,200,0)",
      }[viewportId];
    }

    toolGroup.addTool(CrosshairsTool.toolName, {
      getReferenceLineColor,
    });

    toolGroup.addTool(PanTool.toolName);
    toolGroup.addTool(ZoomTool.toolName);

    if (toolGroup3d) {
      toolGroup3d.addTool(ZoomTool.toolName);
      toolGroup3d.addTool(PanTool.toolName);
    }

    toolGroup.setToolActive(StackScrollTool.toolName, {
      bindings: [{ mouseButton: csToolsEnums.MouseBindings.Wheel }],
    });
    if (toolGroup3d) {
      toolGroup3d.setToolActive(ZoomTool.toolName, {
        bindings: [{ mouseButton: csToolsEnums.MouseBindings.Wheel }],
      });
    }

    // The selection (scissors) tool needs an active segmentation, which only
    // exists once the image has finished loading. Rather than falling back to
    // the window-level tool while loading — which stole the left-click from the
    // selection on every load — keep the left-click disabled here and let it be
    // enabled to the selection tool once the image is ready (see the
    // AllowSegmentationDrawing listener in ToolsPanel). Other routes (review)
    // keep activating their configured default.
    if (defaultLeftClickMode === Enums.LeftClickOptions.SELECTION) {
      disableLeftClick();
    } else {
      switchLeftClickMode(defaultLeftClickMode);
    }
    switchRightClickMode(defaultRightClickMode);
  }, [toolGroup]);

  return {
    switchRightClickMode,
    switchLeftClickMode,
    switchFunctionMode: (mode) => {
      dispatch(
        setOption({
          key: "function",
          value: mode,
        }),
      );
      dispatch(setFunction(mode));
    },
    switchFormMode: (mode) => {
      dispatch(
        setOption({
          key: "form",
          value: mode,
        }),
      );
      dispatch(setForm(mode));
    },
  };
}

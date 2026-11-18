import React from "react";
import { useDispatch, useSelector } from "react-redux";

import MaterialButtonSet from "@/components/MaterialButtonSet";
import { setOption } from "@/features/optionSlice";
import { Enums } from "@/features/presentationSlice";
import {
  resetViewportCameras,
  resetViewportsCompletely,
} from "@/lib/viewportMemory";
import { THRESHOLD_OFF } from "@/lib/volumePresets";

import ToolsSection from "./ToolsSection";

const RESET_LABELS = {
  "Reset cameras": "Cameras",
  "Reset everything": "Everything",
};

const PROJECTION_VIEWS = [
  Enums.ViewOptions.PROJECTION,
  Enums.ViewOptions.MIN_PROJECTION,
];

export default function ViewResetControls({ manager, selectionReady }) {
  const dispatch = useDispatch();
  const toolsConfig = useSelector((state) => state.presentation.toolsConfig);
  const view = useSelector((state) => state.options.view);

  function resetDisplayOptions() {
    const defaults = {
      opacity: toolsConfig.opacityToolGroup.defaultValue,
      volumeThreshold: THRESHOLD_OFF,
      maskOpacity: toolsConfig.maskToolGroup.defaultValue,
      maskVisible: true,
      prevMaskOpacity: toolsConfig.prevMaskToolGroup.defaultValue,
      prevMaskVisible: true,
      noise: toolsConfig.filterToolGroup.noiseDefaultValue,
      fill: toolsConfig.filterToolGroup.fillDefaultValue,
    };
    Object.entries(defaults).forEach(([key, value]) =>
      dispatch(setOption({ key, value })),
    );
    // Only out of a projection: Stack or Tomo is the way the curator chose to
    // read this exam, and neither has a Volume to go back to.
    if (PROJECTION_VIEWS.includes(view)) {
      dispatch(setOption({ key: "view", value: Enums.ViewOptions.VOLUME }));
    }
  }

  function resetMouseTools() {
    const leftClick = toolsConfig.leftClickToolGroup.defaultValue;
    // The selection tool throws until its segmentation is active, and
    // ToolsPanel arms it by itself when that happens.
    if (leftClick !== Enums.LeftClickOptions.SELECTION || selectionReady) {
      manager.switchLeftClickMode(leftClick);
    }
    manager.switchRightClickMode(toolsConfig.rightClickToolGroup.defaultValue);
  }

  function resetEverything() {
    resetViewportsCompletely();
    resetDisplayOptions();
    resetMouseTools();
  }

  const buttons = [
    {
      name: "Reset cameras",
      shortcut: "view.resetCameras",
      title: "Reset zoom, pan, slices and 3D rotation",
      icon: "center_focus_strong",
      action: resetViewportCameras,
    },
    {
      name: "Reset everything",
      shortcut: "view.resetAll",
      title:
        "Reset the cameras, window, view, preset, sliders and mouse tools. Your selection is kept.",
      icon: "restart_alt",
      action: resetEverything,
    },
  ];

  return (
    <ToolsSection
      id="reset"
      title="Reset"
      label="Reset"
      data-curator-target="reset"
      data-tools-extra=""
    >
      <MaterialButtonSet
        noRemember
        labels={RESET_LABELS}
        buttonConfig={buttons}
      />
    </ToolsSection>
  );
}

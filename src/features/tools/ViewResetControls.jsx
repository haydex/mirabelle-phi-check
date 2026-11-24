import React from "react";
import { useDispatch, useSelector } from "react-redux";

import MaterialButtonSet from "@/components/MaterialButtonSet";
import { setOption } from "@/features/optionSlice";
import { Enums } from "@/features/presentationSlice";
import {
  defaultMaskView,
  settingValue,
} from "@/features/settings/settingsStore";
import {
  VOLUME_VIEWS,
  defaultMouseTools,
} from "@/features/settings/toolDefaults";
import {
  resetViewportCameras,
  resetViewportsCompletely,
} from "@/lib/viewportMemory";

import ToolsSection from "./ToolsSection";

const RESET_LABELS = {
  "Reset cameras": "Cameras",
  "Reset everything": "Everything",
};

export default function ViewResetControls({ manager, selectionReady }) {
  const dispatch = useDispatch();
  const toolsConfig = useSelector((state) => state.presentation.toolsConfig);
  const view = useSelector((state) => state.options.view);

  // Back to the curator's defaults from Settings (features/settings).
  function resetDisplayOptions() {
    const maskView = defaultMaskView();
    const defaults = {
      opacity: settingValue("volumeOpacity"),
      volumeThreshold: settingValue("volumeThreshold"),
      maskOpacity: maskView.opacity,
      maskVisible: maskView.visible,
      prevMaskOpacity: maskView.prevOpacity,
      prevMaskVisible: maskView.prevVisible,
      noise: settingValue("noise"),
      fill: settingValue("fill"),
    };
    Object.entries(defaults).forEach(([key, value]) =>
      dispatch(setOption({ key, value })),
    );
    // Only on a volume: Stack or Tomo is the way the curator chose to read
    // this exam, and neither has a Volume, MIP or MinIP to go back to.
    if (VOLUME_VIEWS.includes(view)) {
      dispatch(setOption({ key: "view", value: settingValue("volumeView") }));
    }
  }

  function resetMouseTools() {
    const { left, right } = defaultMouseTools(toolsConfig);
    // The selection tool throws until its segmentation is active, and
    // ToolsPanel arms it by itself when that happens.
    if (left !== Enums.LeftClickOptions.SELECTION || selectionReady) {
      manager.switchLeftClickMode(left);
    }
    manager.switchRightClickMode(right);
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

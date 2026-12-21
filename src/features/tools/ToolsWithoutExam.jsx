import React from "react";
import { useDispatch, useSelector } from "react-redux";

import ToolsPanel from "./ToolsPanel";
import { setOption } from "@/features/optionSlice";
import { useNativeEngineChoice } from "@/features/settings/settingsStore";

/**
 * Tools on a page with no exam on screen: its list is on its way or failed,
 * or the page crashed. As on the DICOM pages with no exam: the full card
 * under the Native renderer, and its empty frame while Cornerstone's tool
 * groups don't exist, so the column is never a blank box.
 */
export default function ToolsWithoutExam() {
  const dispatch = useDispatch();
  const nativeIsChosen = useNativeEngineChoice();
  const preset3d = useSelector((state) => state.options.preset);
  if (!nativeIsChosen) {
    return (
      <div className="side-panel">
        <div className="wrapper" />
      </div>
    );
  }
  return (
    <ToolsPanel
      preset3d={preset3d}
      onPresetChange={(value) => dispatch(setOption({ key: "preset", value }))}
    />
  );
}

import React from "react";
import { useSelector, useDispatch } from "react-redux";
import {
  toggleLeftPanel,
  toggleRightPanel,
} from "@/features/presentationSlice";
import { shortcutProps } from "@/features/shortcuts/shortcuts";
import "./ViewerResizer.css";

export default function ViewerResizer() {
  const dispatch = useDispatch();

  const leftPanelVisibility = useSelector(
    (s) => s.presentation.panelConfig.visibility.left,
  );
  const rightPanelVisibility = useSelector(
    (s) => s.presentation.panelConfig.visibility.right,
  );
  const showLeft = useSelector((s) => s.presentation.panelConfig.open.left);
  const showRight = useSelector((s) => s.presentation.panelConfig.open.right);

  if (!leftPanelVisibility && !rightPanelVisibility) {
    return null;
  }

  return (
    <div id="viewer-resizer">
      {leftPanelVisibility && (
        <button
          type="button"
          title={
            showLeft ? "Fold the left panels to icons" : "Show the left panels"
          }
          aria-label={
            showLeft ? "Fold the left panels to icons" : "Show the left panels"
          }
          aria-expanded={showLeft}
          aria-controls="left-panel"
          {...shortcutProps("panel.left")}
          className={`material-symbols-rounded left-btn ${!showLeft ? "flipped" : ""}`}
          onClick={() => dispatch(toggleLeftPanel())}
        >
          chevron_left
        </button>
      )}
      {rightPanelVisibility && (
        <button
          type="button"
          title={
            showRight
              ? "Fold the right panels to icons"
              : "Show the right panels"
          }
          aria-label={
            showRight
              ? "Fold the right panels to icons"
              : "Show the right panels"
          }
          aria-expanded={showRight}
          aria-controls="right-panel"
          {...shortcutProps("panel.right")}
          className={`material-symbols-rounded right-btn ${!showRight ? "flipped" : ""}`}
          onClick={() => dispatch(toggleRightPanel())}
        >
          chevron_right
        </button>
      )}
    </div>
  );
}

/**
 * Empty viewport panes shown in the middle panel while an exam's images are
 * still loading. Mirrors the real viewer's grid (the viewports the curator keeps
 * on for a volume, a single pane for a stack) so the layout appears instantly —
 * the app-wide spinner floats above it — and the real viewports slot in without
 * a layout jump.
 *
 * It also fills the middle panel's first grid row, keeping the operations bar
 * pinned to its own row instead of stretching to full height.
 *
 * It is a `.viewer` like the grids it stands in for (RouteLayout.css), so the
 * frame, its outline and the colour behind the panes are the curator's own
 * Appearance choices here too, and Full screen fits it edge to edge.
 */
import React from "react";
import { useSelector } from "react-redux";

import { useNativeEngineChoice } from "@/features/settings/settingsStore";
import usePanePlacement from "@/features/volume-view/usePanePlacement";
import { PANE_3D } from "@/features/volume-view/viewportPanes";

import "./ViewportGridPlaceholder.css";

// A stack's one pane.
const SINGLE_PANE = ["stack"];

const PANE_CLASS = "viewport-grid-placeholder__pane";

/**
 * The 3D pane has a background of its own, and which one depends on what
 * draws it (see .viewport--3d and .viewport--native-3d in RouteLayout.css).
 */
function paneClassName(pane, isNative) {
  if (pane !== PANE_3D) return PANE_CLASS;
  return `${PANE_CLASS} ${PANE_CLASS}--${isNative ? "native-3d" : "3d"}`;
}

export default function ViewportGridPlaceholder({ single = false }) {
  const shownPanes = useSelector((state) => state.options.shownPanes);
  const isNative = useNativeEngineChoice();
  // The curator's own arrangement of a volume's panes, on the screens where
  // the viewer uses it too (see VolumeView.css).
  const placement = usePanePlacement();
  const arranged = single ? null : placement;
  const panes = single ? SINGLE_PANE : shownPanes;
  return (
    <div
      className="viewer viewport-grid-placeholder"
      data-pane-count={panes.length}
      style={
        arranged
          ? {
              gridTemplateColumns: arranged.columns,
              gridTemplateRows: arranged.rows,
            }
          : undefined
      }
    >
      {panes.map((pane) => (
        <div
          key={pane}
          className={paneClassName(pane, isNative)}
          style={arranged ? { gridArea: arranged.areas[pane] } : undefined}
        />
      ))}
    </div>
  );
}

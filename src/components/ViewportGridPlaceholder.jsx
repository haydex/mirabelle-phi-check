/**
 * Empty viewport panes shown in the middle panel while an exam's images are
 * still loading. Mirrors the real viewer's grid (the viewports the curator keeps
 * on for a volume, a single pane for a stack) so the layout appears instantly —
 * the app-wide spinner floats above it — and the real viewports slot in without
 * a layout jump.
 *
 * It also fills the middle panel's first grid row, keeping the operations bar
 * pinned to its own row instead of stretching to full height.
 */
import React from "react";
import { useSelector } from "react-redux";

import usePanePlacement from "@/features/volume-view/usePanePlacement";

import "./ViewportGridPlaceholder.css";

// A stack's one pane.
const SINGLE_PANE = ["stack"];

export default function ViewportGridPlaceholder({ single = false }) {
  const shownPanes = useSelector((state) => state.options.shownPanes);
  // The curator's own arrangement of a volume's panes, on the screens where
  // the viewer uses it too (see VolumeView.css).
  const placement = usePanePlacement();
  const arranged = single ? null : placement;
  const panes = single ? SINGLE_PANE : shownPanes;
  return (
    <div
      className="viewport-grid-placeholder"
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
          className="viewport-grid-placeholder__pane"
          style={arranged ? { gridArea: arranged.areas[pane] } : undefined}
        />
      ))}
    </div>
  );
}

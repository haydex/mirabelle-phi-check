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

import "./ViewportGridPlaceholder.css";

export default function ViewportGridPlaceholder({ single = false }) {
  const shownPaneCount = useSelector(
    (state) => state.options.shownPanes.length,
  );
  const paneCount = single ? 1 : shownPaneCount;
  return (
    <div className="viewport-grid-placeholder" data-pane-count={paneCount}>
      {Array.from({ length: paneCount }).map((_, index) => (
        <div key={index} className="viewport-grid-placeholder__pane" />
      ))}
    </div>
  );
}

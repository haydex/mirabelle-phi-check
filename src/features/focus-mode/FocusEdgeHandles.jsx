/**
 * The tabs on the screen edges in Full screen's Auto-hide style: the visible
 * sign that controls wait behind each edge. Pointing at one (or Tab reaching
 * it) brings that side back, the same as taking the pointer to the edge
 * itself: revealOnHover.js counts a tab as part of its side.
 *
 * focusMode.css places them, and shows only the tabs of sides that have
 * something behind them on this page.
 */
import React from "react";
import { createPortal } from "react-dom";

import MaterialIcon from "@/components/MaterialIcon";

const HANDLES = [
  { edge: "top", icon: "keyboard_arrow_down", label: "Show the header" },
  { edge: "left", icon: "chevron_right", label: "Show the left panels" },
  { edge: "right", icon: "chevron_left", label: "Show the right panels" },
  {
    edge: "bottom",
    icon: "keyboard_arrow_up",
    label: "Show the review actions",
  },
];

export default function FocusEdgeHandles() {
  // Outside the header, which is see-through while its edge is hidden.
  const host = document.getElementById("app");
  if (!host) return null;

  return createPortal(
    <>
      {HANDLES.map(({ edge, icon, label }) => (
        <button
          key={edge}
          type="button"
          className={`focus-edge-handle focus-edge-handle--${edge}`}
          data-focus-edge={edge}
          aria-label={label}
        >
          <MaterialIcon icon={icon} />
        </button>
      ))}
    </>,
    host,
  );
}

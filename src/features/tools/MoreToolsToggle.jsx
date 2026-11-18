/**
 * "More tools": the Simple layout (Appearance > Layout) shows the tools used
 * on every exam and keeps the rest of the Tools panel behind this button.
 * The Standard layout shows everything and has no button (simpleLayout.css).
 *
 * The choice lasts while the page is open and carries from exam to exam (the
 * panel is mounted again for each one), but a reload starts simple again.
 */
import React, { useSyncExternalStore } from "react";

import MaterialIcon from "@/components/MaterialIcon";

const listeners = new Set();
let showsAll = false;

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function toggleShowsAll() {
  showsAll = !showsAll;
  listeners.forEach((listener) => listener());
}

/** Whether the Simple layout is showing every tool for now. */
export function useShowsAllTools() {
  return useSyncExternalStore(subscribe, () => showsAll);
}

export default function MoreToolsToggle() {
  const open = useShowsAllTools();
  return (
    <button
      type="button"
      className="tools-more-toggle"
      aria-expanded={open}
      data-tip={
        open
          ? "Back to the tools used on every exam"
          : "Show the right mouse button, Reset and Display tools"
      }
      onClick={toggleShowsAll}
    >
      <MaterialIcon icon={open ? "expand_less" : "expand_more"} />
      <span>{open ? "Fewer tools" : "More tools"}</span>
    </button>
  );
}

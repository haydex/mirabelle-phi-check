/**
 * "More tools": the Simple layout (Appearance > Layout) shows the tools used
 * on every exam and keeps the rest of the Tools panel behind this button.
 * The Standard layout shows everything and has no button (simpleLayout.css).
 *
 * The choice carries from exam to exam (the panel is mounted again for each
 * one) and is kept in this browser.
 */
import React, { useSyncExternalStore } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { isBoolean, readSavedChoice, saveChoice } from "@/lib/savedChoice";

const SHOWS_ALL_KEY = "mirabelle.moreTools";

const listeners = new Set();
let showsAll = readSavedChoice(SHOWS_ALL_KEY, false, isBoolean);

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function toggleShowsAll() {
  showsAll = !showsAll;
  saveChoice(SHOWS_ALL_KEY, showsAll);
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

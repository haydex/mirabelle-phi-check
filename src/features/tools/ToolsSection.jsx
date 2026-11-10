/**
 * One section of the Tools panel, under a heading that folds it away. Tools
 * holds more than its panel shows at once, so a curator folds the sections
 * they don't use and keeps the ones they do in reach. Which are folded is
 * remembered in this browser, for every exam and page.
 *
 * A folded section's controls stay mounted, hidden: their keyboard shortcuts
 * still work, and the mouse tools keep their state.
 */
import React, { useSyncExternalStore } from "react";

import MaterialIcon from "@/components/MaterialIcon";

const STORAGE_KEY = "mirabelle.toolsFolded";

const listeners = new Set();
let folded = readFolded();

function readFolded() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(saved)
      ? saved.filter((id) => typeof id === "string")
      : [];
  } catch (error) {
    console.warn("[ToolsSection] Ignoring the saved folded sections:", error);
    return [];
  }
}

function toggleFolded(id) {
  folded = folded.includes(id)
    ? folded.filter((other) => other !== id)
    : [...folded, id];
  listeners.forEach((listener) => listener());
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(folded));
  } catch (error) {
    console.warn("[ToolsSection] Couldn't save the folded sections:", error);
  }
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * @param {string} id the section's name in the saved list
 * @param {string} title its heading
 * @param {string} label what a screen reader calls the section
 */
export default function ToolsSection({ id, title, label, children, ...rest }) {
  const isFolded = useSyncExternalStore(subscribe, () => folded).includes(id);
  return (
    <section
      className={`tools-section${isFolded ? " is-folded" : ""}`}
      aria-label={label}
      {...rest}
    >
      <h3>
        <button
          type="button"
          className="tools-section-toggle"
          aria-expanded={!isFolded}
          data-tip={isFolded ? `Show ${title}` : `Fold ${title} away`}
          onClick={() => toggleFolded(id)}
        >
          <span>{title}</span>
          <MaterialIcon icon="expand_more" />
        </button>
      </h3>
      <div className="tools-section-body" hidden={isFolded}>
        {children}
      </div>
    </section>
  );
}

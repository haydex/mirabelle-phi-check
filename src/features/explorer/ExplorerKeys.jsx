import React, { useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { openShortcutSheet } from "@/features/shortcuts/ShortcutLayer";
import { shortcutKeys } from "@/features/shortcuts/shortcuts";
import { describeError } from "@/lib/describeError";

const HIDDEN_KEY = "mirabelle.explorerKeysHidden";

const MOVE = {
  label: "Move",
  ids: ["explorer.left", "explorer.up", "explorer.down", "explorer.right"],
};

// The keys worth learning first on each page. `range` writes the first and
// last key with a dash between; every other hint writes each of its keys.
const HINTS = {
  library: [
    { label: "Search", ids: ["explorer.search"] },
    MOVE,
    { label: "Open", ids: ["explorer.open"] },
    { label: "Resume", ids: ["explorer.resume"] },
    {
      label: "Lists",
      ids: ["explorer.listAll", "explorer.listExamples"],
      range: true,
    },
    { label: "Format", ids: ["explorer.format"] },
  ],
  review: [
    MOVE,
    { label: "Open", ids: ["explorer.open"] },
    { label: "Resume", ids: ["explorer.resume"] },
    { label: "Search", ids: ["explorer.search"] },
    {
      label: "Tabs",
      ids: ["explorer.review", "explorer.check"],
      range: true,
      needsTabs: true,
    },
    { label: "3D or slices", ids: ["explorer.previewMode"] },
    { label: "Preview", ids: ["panel.right"] },
    { label: "Library", ids: ["explorer.close"] },
  ],
};

function readHidden() {
  try {
    return localStorage.getItem(HIDDEN_KEY) === "1";
  } catch (error) {
    console.warn(
      "[ExplorerKeys] couldn't read whether the key hints are hidden:",
      describeError(error),
    );
    return false;
  }
}

function writeHidden(hidden) {
  try {
    localStorage.setItem(HIDDEN_KEY, hidden ? "1" : "0");
  } catch (error) {
    // Private mode or a full quota: the choice just lasts this visit.
    console.warn(
      "[ExplorerKeys] couldn't save whether the key hints are hidden:",
      describeError(error),
    );
  }
}

/** Whether the row of key hints shows: remembered in this browser. */
export function useKeyHints() {
  const [shown, setShown] = useState(() => !readHidden());
  const flip = () => {
    setShown((was) => {
      writeHidden(was);
      return !was;
    });
  };
  return [shown, flip];
}

function Caps({ hint }) {
  const keys = hint.ids.map((id) => shortcutKeys(id)[0]).filter(Boolean);
  return (
    <span className="explorer-keys__caps">
      {keys.map((key, index) => (
        <React.Fragment key={key}>
          {hint.range && index > 0 && <span aria-hidden="true">–</span>}
          <kbd>{key}</kbd>
        </React.Fragment>
      ))}
    </span>
  );
}

/**
 * The row along the foot of an Explorer page that says which keys do what.
 * Its keys are read from the shortcut catalog, so they follow it. Every word
 * here is fixed text, so a safe screenshot may show it.
 *
 * @param {object} props
 * @param {"library" | "review"} props.page
 * @param {boolean} [props.tabs] whether the page has workflow tabs
 * @param {() => void} props.onHide
 */
export default function ExplorerKeys({ page, tabs = true, onHide }) {
  const hints = HINTS[page].filter((hint) => tabs || !hint.needsTabs);
  return (
    <footer
      className="explorer-keys safe-shot-ui"
      aria-label="Keyboard shortcuts"
    >
      <ul>
        {hints.map((hint) => (
          <li key={hint.label}>
            <Caps hint={hint} />
            {hint.label}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="explorer-keys__all"
        aria-haspopup="dialog"
        onClick={openShortcutSheet}
      >
        <MaterialIcon icon="keyboard" />
        All shortcuts
        <kbd>?</kbd>
      </button>
      <button
        type="button"
        className="explorer-icon-button"
        aria-label="Hide the key hints"
        title="Hide the key hints"
        onClick={onHide}
      >
        <MaterialIcon icon="close" />
      </button>
    </footer>
  );
}

/** What brings the row back once it is hidden: a button for the top row. */
export function KeyHintsButton({ onShow }) {
  return (
    <button
      type="button"
      className="explorer-icon-button explorer-keys-button"
      aria-label="Show the key hints"
      title="Show the key hints"
      onClick={onShow}
    >
      <MaterialIcon icon="keyboard" />
    </button>
  );
}

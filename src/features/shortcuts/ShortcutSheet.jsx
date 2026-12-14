/**
 * The shortcut sheet: every key that works on the page on screen, by what it
 * is for, with a box to find one by name. Press ? to open it, or the keyboard
 * button in the header.
 *
 * A row for something the sheet can do itself (a tool, a view, a panel) is a
 * button: choosing it does the thing and closes the sheet. Review decisions
 * are listed with their keys and never run from here, so a decision is always
 * a key or a button the curator pressed on the exam itself.
 */
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

import DialogResizeGrip from "@/components/DialogResizeGrip";
import MaterialIcon from "@/components/MaterialIcon";
import useMovableDialog from "@/hooks/useMovableDialog";
import {
  backdropClickCloses,
  noteSearch,
  openingSearch,
  useDialogScroll,
} from "@/lib/dialogMemory";

import {
  canRunShortcut,
  getShortcutsVersion,
  isShortcutAvailable,
  runShortcut,
  subscribeShortcuts,
} from "./shortcutRegistry";
import { SHORTCUTS, shortcutKeys, shortcutsByGroup } from "./shortcuts";

import "./ShortcutSheet.css";

const SHEET_ID = "help.shortcuts";

function Keys({ id }) {
  const keys = shortcutKeys(id);
  return (
    <span className="shortcut-keys">
      {keys.map((key, index) => (
        <React.Fragment key={key}>
          {index > 0 && <span className="shortcut-or">or</span>}
          <kbd>{key}</kbd>
        </React.Fragment>
      ))}
    </span>
  );
}

function Row({ id, onRun }) {
  const { label } = SHORTCUTS[id];
  if (!canRunShortcut(id) || id === SHEET_ID) {
    return (
      <li className="shortcut-row">
        <span className="shortcut-label">{label}</span>
        <Keys id={id} />
      </li>
    );
  }
  return (
    <li>
      <button type="button" className="shortcut-row" onClick={() => onRun(id)}>
        <span className="shortcut-label">{label}</span>
        <Keys id={id} />
      </button>
    </li>
  );
}

/** The groups to list: what applies to this page and matches the search. */
function useListedGroups(open, query) {
  // Read when the sheet opens, and again if a shortcut comes or goes.
  const version = useSyncExternalStore(subscribeShortcuts, getShortcutsVersion);
  return useMemo(() => {
    if (!open) return [];
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (id) => {
      const text =
        `${SHORTCUTS[id].label} ${SHORTCUTS[id].group}`.toLowerCase();
      return words.every((word) => text.includes(word));
    };
    return shortcutsByGroup()
      .map(({ group, ids }) => ({
        group,
        ids: ids.filter((id) => isShortcutAvailable(id) && matches(id)),
      }))
      .filter(({ ids }) => ids.length > 0);
    // `version` isn't read, only watched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query, version]);
}

export default function ShortcutSheet({ open, onClose }) {
  const [query, setQuery] = useState("");
  // Set as it opens, in the render itself, so the field already holds it
  // when the effect below focuses and selects it. The last search comes
  // back with Appearance > Reopen dialogs: As left.
  const [shownOpen, setShownOpen] = useState(false);
  if (open !== shownOpen) {
    setShownOpen(open);
    if (open) setQuery(openingSearch("shortcuts"));
  }
  const search = (text) => {
    setQuery(text);
    noteSearch("shortcuts", text);
  };
  const dialogRef = useRef(null);
  const searchRef = useRef(null);
  const groupsRef = useRef(null);
  const groups = useListedGroups(open, query);
  const { dragProps, gripProps } = useMovableDialog(dialogRef, "shortcuts");
  useDialogScroll(groupsRef, "shortcuts", "list");

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    searchRef.current?.focus();
    // A search kept from last time is selected, so typing starts a new one.
    searchRef.current?.select();
    // While the sheet is up, no key reaches the page behind it.
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (dialogRef.current?.contains(event.target)) return;
      event.stopPropagation();
      searchRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      if (previousFocus?.isConnected) previousFocus.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  const run = (id) => {
    onClose();
    runShortcut(id);
  };
  const runFirst = () => {
    const first = groups
      .flatMap(({ ids }) => ids)
      .find((id) => canRunShortcut(id) && id !== SHEET_ID);
    if (first && query.trim()) run(first);
  };

  return createPortal(
    <div
      className="shortcut-sheet-backdrop"
      onPointerDown={() => backdropClickCloses() && onClose()}
    >
      <section
        ref={dialogRef}
        className="shortcut-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onPointerDown={(event) => event.stopPropagation()}
        // Typing here must not work the page's own shortcuts.
        onKeyDown={(event) => event.stopPropagation()}
        onKeyUp={(event) => event.stopPropagation()}
      >
        <header className="shortcut-sheet-header" {...dragProps}>
          <MaterialIcon icon="keyboard" />
          <h2>Keyboard shortcuts</h2>
          <label className="shortcut-search">
            <MaterialIcon icon="search" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              placeholder="Find a tool, a view, a key…"
              aria-label="Find a shortcut"
              onChange={(event) => search(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") runFirst();
              }}
            />
          </label>
          <button
            type="button"
            className="shortcut-sheet-close"
            aria-label="Close keyboard shortcuts"
            onClick={onClose}
          >
            <MaterialIcon icon="close" />
          </button>
        </header>
        <div ref={groupsRef} className="shortcut-groups">
          {groups.map(({ group, ids }) => (
            <section key={group} className="shortcut-group">
              <h3>{group}</h3>
              <ul>
                {ids.map((id) => (
                  <Row key={id} id={id} onRun={run} />
                ))}
              </ul>
            </section>
          ))}
          {groups.length === 0 && (
            <p className="shortcut-empty">No shortcut by that name.</p>
          )}
        </div>
        <footer className="shortcut-sheet-footer">
          <span>
            <kbd>?</kbd> opens this list
          </span>
          <span>Point at any button to see its key</span>
          <span>
            <kbd>Esc</kbd> closes
          </span>
        </footer>
        <DialogResizeGrip {...gripProps} />
      </section>
    </div>,
    document.body,
  );
}

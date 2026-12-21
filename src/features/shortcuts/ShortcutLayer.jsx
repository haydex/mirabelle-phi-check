/**
 * Everything about shortcuts that the whole app shares, mounted once: the
 * tooltips, the flash on a button whose key was pressed, the shortcut sheet
 * (press ?), and the shortcuts that belong to no one control.
 *
 * It also hands the keyboard back after the mouse has worked a slider, a
 * checkbox or a list (see returnKeyboard below).
 */
import React, { useCallback, useEffect, useState } from "react";

import GlobalShortcuts from "./GlobalShortcuts";
import { watchKeyPresses } from "./keyFeedback";
import ShortcutSheet from "./ShortcutSheet";
import { startTooltips } from "./tooltips";
import useShortcut from "./useShortcut";

import "./shortcuts.css";

const OPEN_SHEET = "mirabelle:shortcut-sheet";

/** Opens the shortcut sheet from anywhere (the header's keyboard button). */
export function openShortcutSheet() {
  window.dispatchEvent(new Event(OPEN_SHEET));
}

// Controls that keep the keyboard to themselves once they have focus: the
// shortcuts are switched off there, so that typing a value can't mark an exam.
const HOLDS_KEYBOARD =
  "select, input[type='range'], input[type='checkbox'], input[type='radio'], [role='slider']";
// A review decision's button would run again on a stray Space or Enter.
const DECIDES = "#operations-panel button";

/**
 * After the mouse has worked one of those controls, focus goes back to the
 * page, so the next key is a shortcut again. Before this, dragging the slice
 * bar or an opacity slider left every review key dead until a click
 * elsewhere. Keyboard users keep their focus: only a pointer hands it back.
 */
function returnKeyboard() {
  let byPointer = false;
  const onPointerDown = () => {
    byPointer = true;
  };
  const onKeyDown = () => {
    byPointer = false;
  };
  const release = (event) => {
    if (!byPointer) return;
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement)) return;
    // A list is still open after the press that opened it; it lets go once
    // a value is picked.
    if (event.type === "pointerup" && focused.matches("select")) return;
    // A control made to be stepped with the arrows after a click (the exam
    // slider) keeps its focus; Escape hands the keyboard back there.
    if (focused.matches("[data-keeps-keyboard]")) return;
    if (focused.matches(HOLDS_KEYBOARD) || focused.matches(DECIDES)) {
      focused.blur();
    }
  };
  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("pointerup", release, true);
  window.addEventListener("change", release, true);
  return () => {
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("pointerup", release, true);
    window.removeEventListener("change", release, true);
  };
}

export default function ShortcutLayer() {
  const [sheetOpen, setSheetOpen] = useState(false);
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  useEffect(() => {
    const stops = [startTooltips(), watchKeyPresses(), returnKeyboard()];
    return () => stops.forEach((stop) => stop());
  }, []);

  useEffect(() => {
    const open = () => setSheetOpen(true);
    window.addEventListener(OPEN_SHEET, open);
    return () => window.removeEventListener(OPEN_SHEET, open);
  }, []);

  useShortcut("help.shortcuts", () => {
    setSheetOpen(true);
    // The sheet is the answer; no note needed.
    return false;
  });

  return (
    <>
      <GlobalShortcuts />
      <ShortcutSheet open={sheetOpen} onClose={closeSheet} />
    </>
  );
}

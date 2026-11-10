/**
 * The header's keyboard button: opens the shortcut sheet for anyone who hasn't
 * found the ? key yet.
 */
import React from "react";

import MaterialIcon from "@/components/MaterialIcon";

import { openShortcutSheet } from "./ShortcutLayer";
import { shortcutProps } from "./shortcuts";

export default function ShortcutsButton() {
  return (
    <button
      type="button"
      className="shortcuts-button"
      data-tip="Keyboard shortcuts"
      aria-label="Keyboard shortcuts"
      aria-haspopup="dialog"
      {...shortcutProps("help.shortcuts")}
      onClick={openShortcutSheet}
    >
      <MaterialIcon icon="keyboard" />
    </button>
  );
}

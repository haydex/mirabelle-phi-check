/**
 * The title bar's gear: opens the Settings dialog, at the section it was last
 * left on. openSettings() opens it from anywhere else.
 */
import React, { useEffect, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";

import SettingsDialog from "./SettingsDialog";

import "./SettingsDialog.css";

const OPEN_EVENT = "mirabelle:open-settings";

/** Opens the Settings dialog, at `section` if one is given. */
export function openSettings(section) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: section }));
}

export default function SettingsButton() {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState("masking");

  useEffect(() => {
    const onOpen = (event) => {
      if (event.detail) setSection(event.detail);
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  return (
    <>
      <button
        type="button"
        className="settings-button"
        data-tip="Settings"
        aria-label="Settings"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <MaterialIcon icon="settings" />
      </button>
      {open && (
        <SettingsDialog
          section={section}
          onSection={setSection}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

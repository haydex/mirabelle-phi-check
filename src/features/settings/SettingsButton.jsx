/**
 * The title bar's gear: opens the Settings dialog, at the section it was last
 * left on. openSettings() opens it from anywhere else.
 */
import React, { useEffect, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";

import { OPEN_SETTINGS_EVENT, openSettings } from "./openSettings";
import SettingsDialog from "./SettingsDialog";

import "./SettingsDialog.css";

export { openSettings };

export default function SettingsButton() {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState("masking");

  useEffect(() => {
    const onOpen = (event) => {
      if (event.detail) setSection(event.detail);
      setOpen(true);
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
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

/**
 * The title bar's gear: opens the Settings dialog, at the section it was last
 * left on. openSettings() opens it from anywhere else.
 */
import React, { useEffect, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { reopensAsLeft } from "@/lib/dialogMemory";
import { defaultChoice, isOneOf, useSavedChoice } from "@/lib/savedChoice";

import { OPEN_SETTINGS_EVENT, openSettings } from "./openSettings";
import SettingsDialog, { SECTION_IDS } from "./SettingsDialog";

import "./SettingsDialog.css";

export { openSettings };

const SECTION_KEY = "mirabelle.settingsSection";
const isSection = isOneOf(SECTION_IDS);

export default function SettingsButton() {
  const [open, setOpen] = useState(false);
  // The section it was last left on, kept in this browser. With Appearance >
  // Reopen dialogs on Fresh it opens on the first one instead.
  const [section, setSection] = useSavedChoice(
    SECTION_KEY,
    "masking",
    isSection,
  );

  useEffect(() => {
    const onOpen = (event) => {
      if (event.detail) setSection(event.detail);
      else if (!reopensAsLeft()) {
        setSection(defaultChoice(SECTION_KEY, "masking", isSection));
      }
      setOpen(true);
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
  }, [setSection]);

  return (
    <>
      <button
        type="button"
        className="settings-button"
        data-tip="Settings"
        aria-label="Settings"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openSettings())}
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

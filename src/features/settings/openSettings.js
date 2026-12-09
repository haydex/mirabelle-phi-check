/**
 * Opens the Settings dialog from anywhere. A module of its own, with no
 * imports, so panels the dialog shows (such as Appearance) can open it at
 * another section without importing the dialog.
 */

export const OPEN_SETTINGS_EVENT = "mirabelle:open-settings";

/** Opens the Settings dialog, at `section` if one is given. */
export function openSettings(section) {
  window.dispatchEvent(
    new CustomEvent(OPEN_SETTINGS_EVENT, { detail: section }),
  );
}

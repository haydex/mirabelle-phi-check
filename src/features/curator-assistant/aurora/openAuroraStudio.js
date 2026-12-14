/**
 * Opens the Aurora Studio from anywhere (the launcher's Studio button,
 * Settings > Assistant). A module of its own, with no imports, so neither
 * has to load the Studio to open it.
 */

export const OPEN_AURORA_STUDIO_EVENT = "mirabelle:open-aurora-studio";

export function openAuroraStudio() {
  window.dispatchEvent(new CustomEvent(OPEN_AURORA_STUDIO_EVENT));
}

/**
 * Appearance > Style: Glass. The look itself is all in glassStyle.css, keyed
 * on `data-ui-style` and `data-glass-panels` on <html> (lib/appearance). This
 * file is for the few parts of the page that lay themselves out differently
 * under it.
 */
import { useSyncExternalStore } from "react";

import { getAppearance, subscribeAppearance } from "./appearance";

/** Whether Glass is on and keeps the side panels in menus. */
export function glassKeepsPanelsInMenus(appearance) {
  return appearance.uiStyle === "glass" && appearance.glassPanels === "menus";
}

const panelsInMenusNow = () => glassKeepsPanelsInMenus(getAppearance());
const isGlassNow = () => getAppearance().uiStyle === "glass";

/**
 * True while Glass keeps the side panels in menus: both columns fold into
 * their icons (RouteLayout) and Previous and Next move to the title bar
 * (NavigationPanel), as in Full screen.
 */
export function useGlassPanelMenus() {
  return useSyncExternalStore(
    subscribeAppearance,
    panelsInMenusNow,
    panelsInMenusNow,
  );
}

/** True while the interface style is Glass. */
export function useGlassStyle() {
  return useSyncExternalStore(subscribeAppearance, isGlassNow, isGlassNow);
}

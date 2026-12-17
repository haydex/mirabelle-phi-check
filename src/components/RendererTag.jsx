/**
 * The coloured tag after a pane's name saying what draws it: the Native
 * renderer, or Cornerstone with its version. Appearance > Pane renderer tag
 * sets its colours, or hides it (ViewportLabel.css).
 *
 * The version is read from Cornerstone's package file, not from Cornerstone
 * itself, so it is known even when the Native renderer is chosen and
 * Cornerstone was never loaded. Hovered, the app's tooltip (data-tip, see
 * shortcuts/tooltips.js) says what that renderer is.
 */
import React from "react";

import { ENGINES } from "@/features/settings/settingsCatalog";
import { setSettingValue } from "@/features/settings/settingsStore";
import { messages } from "@/lib/messages";

import cornerstonePackage from "@cornerstonejs/core/package.json";

export const CORNERSTONE_VERSION = cornerstonePackage.version;

export const RENDERERS = Object.freeze({
  NATIVE: "native",
  CORNERSTONE: "cornerstone",
});

const text = messages.appVersion;

/**
 * Clicking a Native tag or chip turns the Viewer setting to Cornerstone,
 * which reopens the exam on screen with it. The pointer stays with the tag,
 * so a pane's drag handle or a card under it doesn't take the click too.
 */
export const switchToCornerstoneHandlers = Object.freeze({
  role: "button",
  tabIndex: 0,
  onPointerDown: (event) => event.stopPropagation(),
  onClick: (event) => {
    event.stopPropagation();
    event.preventDefault();
    setSettingValue("imagingEngine", ENGINES.CORNERSTONE);
  },
  onKeyDown: (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    setSettingValue("imagingEngine", ENGINES.CORNERSTONE);
  },
});

export default function RendererTag({ renderer }) {
  if (!renderer) return null;
  const isNative = renderer === RENDERERS.NATIVE;
  return (
    <span
      className={`renderer-tag renderer-tag--${renderer}`}
      {...(isNative ? switchToCornerstoneHandlers : {})}
      data-tip={
        isNative
          ? text.tagNativeHint
          : text.tagCornerstoneHint(CORNERSTONE_VERSION)
      }
    >
      {isNative ? text.tagNative : text.tagCornerstone(CORNERSTONE_VERSION)}
    </span>
  );
}

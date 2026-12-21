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

import "./RendererSwitch.css";

export const CORNERSTONE_VERSION = cornerstonePackage.version;

export const RENDERERS = Object.freeze({
  NATIVE: "native",
  CORNERSTONE: "cornerstone",
});

const text = messages.appVersion;

/**
 * Clicking a tag or chip turns the Viewer setting to the other renderer:
 * Native to Cornerstone, Cornerstone back to Native. That reopens the exam on
 * screen with it. The pointer stays with the tag, so a pane's drag handle or
 * a card under it doesn't take the click too.
 */
function switchViewer(renderer) {
  setSettingValue(
    "imagingEngine",
    renderer === RENDERERS.NATIVE ? ENGINES.CORNERSTONE : ENGINES.MIRABELLE,
  );
}

export function switchViewerHandlers(renderer) {
  return {
    role: "button",
    tabIndex: 0,
    onPointerDown: (event) => event.stopPropagation(),
    onClick: (event) => {
      event.stopPropagation();
      event.preventDefault();
      switchViewer(renderer);
    },
    onKeyDown: (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      switchViewer(renderer);
    },
  };
}

/**
 * Hovered, a tag or chip opens into a two-way switch: the renderer drawing
 * now stays filled, and the other one's name appears beside it, the one a
 * click goes to. At rest it folds to nothing, so the tag keeps its size.
 */
export function RendererSwitchReveal({ otherLabel }) {
  return (
    <span className="renderer-switch" aria-hidden="true">
      <span className="renderer-switch__other">{otherLabel}</span>
    </span>
  );
}

export default function RendererTag({ renderer }) {
  if (!renderer) return null;
  const isNative = renderer === RENDERERS.NATIVE;
  return (
    <span
      className={`renderer-tag renderer-tag--${renderer}`}
      {...switchViewerHandlers(renderer)}
      data-tip={
        isNative
          ? text.tagNativeHint
          : text.tagCornerstoneHint(CORNERSTONE_VERSION)
      }
    >
      <span className="renderer-tag__current">
        {isNative ? text.tagNative : text.tagCornerstone(CORNERSTONE_VERSION)}
      </span>
      <RendererSwitchReveal
        otherLabel={
          isNative ? text.tagCornerstone(CORNERSTONE_VERSION) : text.tagNative
        }
      />
    </span>
  );
}

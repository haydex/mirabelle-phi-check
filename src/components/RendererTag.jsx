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

import { messages } from "@/lib/messages";

import cornerstonePackage from "@cornerstonejs/core/package.json";

export const CORNERSTONE_VERSION = cornerstonePackage.version;

export const RENDERERS = Object.freeze({
  NATIVE: "native",
  CORNERSTONE: "cornerstone",
});

const text = messages.appVersion;

export default function RendererTag({ renderer }) {
  if (!renderer) return null;
  const isNative = renderer === RENDERERS.NATIVE;
  return (
    <span
      className={`renderer-tag renderer-tag--${renderer}`}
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

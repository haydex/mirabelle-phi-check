import React from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { shortcutProps, useShortcut } from "@/features/shortcuts";

import "./PreviewBar.css";

/**
 * The bar over the chosen exam's preview: its name, then its size and close
 * buttons. The same in the page (DockedPreview) and in the floating window
 * (FloatingPreview), which is dragged by it.
 *
 * @param {object} props
 * @param {boolean} props.wide whether the preview has its larger size
 * @param {() => void} props.onToggleWide
 * @param {() => void} props.onClose
 * @param {object} [props.dragProps] what makes the bar drag its window
 */
export default function PreviewBar({ wide, onToggleWide, onClose, dragProps }) {
  useShortcut("explorer.previewExpand", () => {
    onToggleWide();
    return wide ? "Smaller preview" : "Larger preview";
  });

  return (
    <div className="explorer-preview-bar" {...dragProps}>
      {dragProps && <MaterialIcon icon="drag_indicator" />}
      <h2 className="explorer-preview-bar__title">Preview</h2>
      <button
        type="button"
        className="explorer-preview-bar__button"
        aria-label={wide ? "Smaller preview" : "Larger preview"}
        aria-pressed={wide}
        onClick={onToggleWide}
        {...shortcutProps("explorer.previewExpand")}
      >
        <MaterialIcon icon={wide ? "close_fullscreen" : "open_in_full"} />
      </button>
      <button
        type="button"
        className="explorer-preview-bar__button"
        aria-label="Close the preview"
        onClick={onClose}
        {...shortcutProps("panel.right")}
      >
        <MaterialIcon icon="close" />
      </button>
    </div>
  );
}

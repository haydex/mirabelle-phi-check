import React, { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import DialogResizeGrip from "@/components/DialogResizeGrip";
import MaterialIcon from "@/components/MaterialIcon";
import { shortcutProps, useShortcut } from "@/features/shortcuts";
import useMovableDialog from "@/hooks/useMovableDialog";

import "./FloatingPreview.css";

const HEADER_GAP_PX = 8;

// The window floats under the header, whose menus open over it, so it is
// never moved or put back behind it: its bar is what moves and closes it.
function belowHeader() {
  const header = document.getElementById("header");
  const bottom = header ? header.getBoundingClientRect().bottom : 0;
  return Math.max(0, bottom) + HEADER_GAP_PX;
}

/**
 * The chosen exam's preview as a window of its own, floating over the page
 * (the library, a review's grid, the home page's Explorer box): dragged by
 * its bar, resized from its corner, and put back where it was left the next
 * time (useMovableDialog, under the name "explorerPreview"). The page under
 * it keeps its whole width.
 *
 * It hangs off the document's body, not the page: a page's own surfaces can
 * be glass (a blur behind them), and a window inside one would be held to
 * that surface instead of floating. It carries the Explorer page's id, so the
 * preview's controls take the Explorer's looks (Explorer.css scopes them to
 * #explorer), as the home page's preview did.
 *
 * @param {object} props
 * @param {boolean} props.wide whether it has the larger size
 * @param {() => void} props.onToggleWide
 * @param {() => void} props.onClose
 * @param {React.ReactNode} props.children the preview and the exam's facts
 */
export default function FloatingPreview({
  wide,
  onToggleWide,
  onClose,
  children,
}) {
  const windowRef = useRef(null);
  const { dragProps, gripProps, keepInside } = useMovableDialog(
    windowRef,
    "explorerPreview",
    { topLimit: belowHeader },
  );

  // The bar's button picks one of the two sizes: a size set with the grip
  // gives way to it. The window grows from its corner, so it is kept on the
  // screen.
  const wideRef = useRef(wide);
  useLayoutEffect(() => {
    if (wideRef.current === wide) return;
    wideRef.current = wide;
    const { style } = windowRef.current;
    style.width = "";
    style.height = "";
    style.maxWidth = "";
    style.maxHeight = "";
    keepInside();
    // `keepInside` is made again each render; the size is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wide]);

  useShortcut(
    "explorer.previewExpand",
    () => {
      onToggleWide();
      return wide ? "Smaller preview" : "Larger preview";
    },
    { enabled: true },
  );

  return createPortal(
    <div
      id="explorer"
      ref={windowRef}
      className={`explorer-float${wide ? " is-wide" : ""}`}
      role="dialog"
      aria-modal="false"
      aria-label="Preview"
    >
      <div className="explorer-float__bar" {...dragProps}>
        <MaterialIcon icon="drag_indicator" />
        <h2 className="explorer-float__title">Preview</h2>
        <button
          type="button"
          className="explorer-float__button"
          aria-label={wide ? "Smaller preview" : "Larger preview"}
          aria-pressed={wide}
          onClick={onToggleWide}
          {...shortcutProps("explorer.previewExpand")}
        >
          <MaterialIcon icon={wide ? "close_fullscreen" : "open_in_full"} />
        </button>
        <button
          type="button"
          className="explorer-float__button"
          aria-label="Close the preview"
          onClick={onClose}
          {...shortcutProps("panel.right")}
        >
          <MaterialIcon icon="close" />
        </button>
      </div>
      <div className="explorer-side explorer-float__body">{children}</div>
      <DialogResizeGrip {...gripProps} />
    </div>,
    document.body,
  );
}

import React from "react";

import "./DialogResizeGrip.css";

/**
 * The bottom-right corner a dialog is resized by. Give it the `gripProps`
 * from useMovableDialog and put it last in the dialog.
 *
 * @param {object} props Pointer handlers from useMovableDialog.
 */
export default function DialogResizeGrip(props) {
  return (
    <span
      className="dialog-resize-grip"
      title="Drag to resize"
      aria-hidden="true"
      {...props}
    />
  );
}

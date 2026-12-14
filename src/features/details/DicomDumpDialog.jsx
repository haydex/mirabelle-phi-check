/**
 * The full DICOM dump of one of the exam's files, in a window over the page.
 *
 * It opens on the file of the image on screen and steps to the exam's other
 * files from there. The dump is a header in full, patient tags included: it is
 * only ever drawn here, and typing or shortcuts can't reach the page (or its
 * screenshot button) while it is up.
 */
import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import DialogResizeGrip from "@/components/DialogResizeGrip";
import DicomDump from "@/components/DicomDump";
import MaterialIcon from "@/components/MaterialIcon";
import useMovableDialog from "@/hooks/useMovableDialog";
import { backdropClickCloses } from "@/lib/dialogMemory";
import { messages } from "@/lib/messages";

import "./DicomDumpDialog.css";

const copy = messages.dump;

/**
 * @param {object} props
 * @param {readonly {fileId: number}[]} props.files the exam's files, in order
 * @param {number} props.startIndex the file to open on
 * @param {() => void} props.onClose
 */
export default function DicomDumpDialog({ files, startIndex, onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const pressedOnBackdrop = useRef(false);
  const [chosenIndex, setIndex] = useState(startIndex);
  useShownAsModal(dialogRef);
  const { dragProps, gripProps } = useMovableDialog(dialogRef, "dicomDump");
  // The slideshow can move to a shorter exam while this is open.
  const index = Math.min(chosenIndex, files.length - 1);
  const { fileId } = files[index];

  function closeOnEscape(event) {
    // Escape asks the browser to close the dialog; closing is the panel's to do.
    event.preventDefault();
    onClose();
  }

  // The dialog has no padding, so only its backdrop reports itself.
  function notePressOnBackdrop(event) {
    pressedOnBackdrop.current = event.target === dialogRef.current;
  }

  // Selecting text and letting go outside the window also ends as a click on
  // the backdrop, and must not close it.
  function closeOnBackdropClick(event) {
    if (
      backdropClickCloses() &&
      pressedOnBackdrop.current &&
      event.target === dialogRef.current
    ) {
      onClose();
    }
  }

  // In <body>, so no page layout (a side panel folded away) can hide it.
  return createPortal(
    <dialog
      ref={dialogRef}
      className="dump-dialog"
      aria-labelledby={titleId}
      onCancel={closeOnEscape}
      onMouseDown={notePressOnBackdrop}
      onClick={closeOnBackdropClick}
      // Keys pressed here must not work the page's own shortcuts.
      onKeyDown={keepFromPage}
      onKeyUp={keepFromPage}
    >
      <header className="dump-dialog__bar" {...dragProps}>
        <h2 id={titleId} className="dump-dialog__title">
          <MaterialIcon icon="description" />
          {copy.title}
        </h2>
        <FileStepper index={index} count={files.length} onStep={setIndex} />
        <span className="dump-dialog__file">{copy.fileId(fileId)}</span>
        <button
          type="button"
          className="dump-dialog__button"
          aria-label={copy.close}
          title={copy.close}
          onClick={onClose}
        >
          <MaterialIcon icon="close" />
        </button>
      </header>
      <DicomDump file_id={fileId} embedded />
      <DialogResizeGrip {...gripProps} />
    </dialog>,
    document.body,
  );
}

// A modal <dialog> keeps the keyboard inside itself and makes the page behind
// it inert, which a styled <div> would have to imitate.
function useShownAsModal(dialogRef) {
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, [dialogRef]);
}

function keepFromPage(event) {
  event.stopPropagation();
}

function FileStepper({ index, count, onStep }) {
  if (count < 2) return null;
  return (
    <div className="dump-dialog__stepper">
      <button
        type="button"
        className="dump-dialog__button"
        aria-label={copy.previous}
        title={copy.previous}
        disabled={index === 0}
        onClick={() => onStep(index - 1)}
      >
        <MaterialIcon icon="chevron_left" />
      </button>
      <span aria-live="polite">{copy.position(index + 1, count)}</span>
      <button
        type="button"
        className="dump-dialog__button"
        aria-label={copy.next}
        title={copy.next}
        disabled={index === count - 1}
        onClick={() => onStep(index + 1)}
      >
        <MaterialIcon icon="chevron_right" />
      </button>
    </div>
  );
}

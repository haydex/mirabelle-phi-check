/**
 * The Details panel's "DICOM dump" button and the window it opens.
 *
 * It is there once the exam's file list has loaded, and never for an exam with
 * no DICOM files (NIfTI).
 */
import React, { useState } from "react";
import { useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import { fileIndexOfImage, useExamFiles } from "@/lib/examFiles";
import { messages } from "@/lib/messages";

import DicomDumpDialog from "./DicomDumpDialog";

/**
 * @param {object} props
 * @param {number|string|undefined} props.iec the exam the panel describes
 */
export default function DicomDumpButton({ iec }) {
  const files = useExamFiles(iec);
  // Only a stack names the one image on screen. A volume's panes each cut
  // across many files, so its dump opens on the first.
  const currentImageId = useSelector((state) => state.options.currentImageId);
  const [open, setOpen] = useState(false);

  if (files.length === 0) return null;

  return (
    <>
      <button
        id="dicom-dump-open"
        type="button"
        className="dump-button"
        title={messages.dump.openTitle}
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true">
          <MaterialIcon icon="description" />
        </span>
        {messages.dump.open}
      </button>
      {open && (
        <DicomDumpDialog
          files={files}
          startIndex={Math.max(0, fileIndexOfImage(files, currentImageId))}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

import React from "react";

import "./ModalityChip.css";

// DICOM's modality codes, grouped by the kind of scan, one colour a group.
const TONES = {
  CT: "ct",
  MR: "mr",
  PT: "pt",
  NM: "pt",
  US: "us",
  CR: "xr",
  DX: "xr",
  MG: "xr",
  XA: "xr",
  RF: "xr",
  RG: "xr",
  SEG: "seg",
  RTSTRUCT: "seg",
  RTDOSE: "seg",
  SR: "doc",
  SC: "doc",
  OT: "doc",
};

// What a file type's full name (Posda's "dicom_file_type") says its
// modality is: "Positron Emission Tomography Image Storage" is PT.
const FILE_TYPE_MODALITIES = [
  [/positron|pet/i, "PT"],
  [/nuclear/i, "NM"],
  [/segmentation/i, "SEG"],
  [/rt structure/i, "RTSTRUCT"],
  [/rt dose/i, "RTDOSE"],
  [/mammograph/i, "MG"],
  [/digital x-?ray/i, "DX"],
  [/computed radiograph/i, "CR"],
  [/angiograph/i, "XA"],
  [/ultrasound/i, "US"],
  [/secondary capture/i, "SC"],
  [/\bsr\b|structured report/i, "SR"],
  [/\bct\b/i, "CT"],
  [/\bmr\b/i, "MR"],
];

/** The colour group of a modality code: "ct", "mr", "pt"…, or "other". */
export function modalityTone(modality) {
  return TONES[String(modality ?? "").toUpperCase()] ?? "other";
}

/**
 * The modality a file type's name stands for, as its DICOM code, or the
 * name itself (shortened) when it isn't one this knows.
 *
 * @param {string} fileType e.g. "CT Image Storage"
 */
export function modalityOfFileType(fileType) {
  const name = String(fileType ?? "");
  const known = FILE_TYPE_MODALITIES.find(([pattern]) => pattern.test(name));
  if (known) return known[1];
  return name.replace(/\s+Storage\b.*$/i, "").replace(/\s+Image$/i, "");
}

/**
 * A modality as a small coloured chip: CT blue, MR violet, PET amber and so
 * on, the same wherever a modality shows. `count` adds a number after it.
 *
 * Its text comes from the exam, so where a safe screenshot must not show
 * it, the chip sits inside something that screenshot hides.
 */
export default function ModalityChip({ modality, count, className }) {
  if (!modality) return null;
  return (
    <span
      className={`modality-chip is-${modalityTone(modality)}${
        className ? ` ${className}` : ""
      }`}
    >
      {modality}
      {count != null && <span className="modality-chip__count">{count}</span>}
    </span>
  );
}

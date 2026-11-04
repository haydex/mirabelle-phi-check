/**
 * Findings from text the exam carries outside its DICOM headers: the rows of the
 * details panel (file names and paths, the series description, the patient ID)
 * and a NIfTI file's header strings.
 */

import { isPlaceholder } from "./dicomHeaderRules";
import {
  describeMatches,
  findPhiInText,
  fingerprint,
  severityOfMatches,
} from "./textPatterns";

// The details rows worth reading, as named in each route's transformDetails.
// Storage paths and UIDs are left out: they're generated, and their long runs
// of digits would flag on every exam.
const SCANNED_ROWS = new Set([
  "Series Description",
  "Body Part Examined",
  "Import File Name",
  "Import File Path",
]);

const PATIENT_ID_ROW = "Patient ID";

// The NIfTI header's free-text fields.
const NIFTI_TEXT_FIELDS = [
  ["description", "NIfTI description"],
  ["aux_file", "NIfTI auxiliary file"],
  ["intent_name", "NIfTI intent name"],
  ["db_name", "NIfTI database name"],
];

// A NIfTI-1 header is 348 bytes plus 4 for the extension flag; image data past
// that leaves room for extensions, which can hold free text or DICOM tags.
const NIFTI_PLAIN_DATA_OFFSET = 352;

function rowFinding(key, value, matches, severity, detail) {
  return {
    id: `row:${key}:${fingerprint(value)}`,
    source: "name",
    kind: "field",
    severity,
    title: key,
    detail,
    fieldKey: key,
    value,
    matches,
    ignorable: true,
  };
}

// A real patient ID is a bare record number or a name. A collection's ID, such
// as "AR-00012", is a code, and every exam has one.
function patientIdFinding(value) {
  const whole = [{ kind: "value", start: 0, end: value.length }];
  if (/^[0-9]{6,}$/.test(value)) {
    return rowFinding(
      PATIENT_ID_ROW,
      value,
      whole,
      "possible",
      "Looks like a record number, not a study code",
    );
  }
  if (!/[0-9]/.test(value) && !isPlaceholder(value)) {
    return rowFinding(
      PATIENT_ID_ROW,
      value,
      whole,
      "likely",
      "Reads like a name, not a study code",
    );
  }
  const matches = findPhiInText(value);
  if (matches.length === 0) return null;
  return rowFinding(
    PATIENT_ID_ROW,
    value,
    matches,
    severityOfMatches(matches),
    describeMatches(matches),
  );
}

function scannedRowFinding(key, value) {
  const matches = findPhiInText(value);
  if (matches.length === 0) return null;
  return rowFinding(
    key,
    value,
    matches,
    severityOfMatches(matches),
    describeMatches(matches),
  );
}

/**
 * Findings from the details panel's rows.
 *
 * @param {Object<string, *>} rows the object handed to DetailsPanel
 * @returns {object[]} findings
 */
export function scanDetailRows(rows) {
  const findings = [];
  for (const [key, rawValue] of Object.entries(rows ?? {})) {
    if (rawValue === null || rawValue === undefined) continue;
    const value = String(rawValue).trim();
    if (!value) continue;
    const finding =
      key === PATIENT_ID_ROW
        ? patientIdFinding(value)
        : SCANNED_ROWS.has(key)
          ? scannedRowFinding(key, value)
          : null;
    if (finding) findings.push(finding);
  }
  return findings;
}

function niftiFieldFinding(header, field, label) {
  const value = String(header[field] ?? "").trim();
  if (!value) return null;
  const matches = findPhiInText(value);
  if (matches.length === 0) return null;
  return {
    id: `nifti:${field}:${fingerprint(value)}`,
    source: "header",
    kind: "tag",
    severity: severityOfMatches(matches),
    title: label,
    detail: describeMatches(matches),
    value,
    matches,
    ignorable: true,
  };
}

function niftiExtensionFinding(header) {
  if (!(header.vox_offset > NIFTI_PLAIN_DATA_OFFSET)) return null;
  return {
    id: "nifti:extension",
    source: "header",
    kind: "risk",
    severity: "possible",
    title: "NIfTI header extension",
    detail: "Extensions can hold free text or DICOM tags. Check the file.",
  };
}

/**
 * Findings from a NIfTI file's header.
 *
 * @param {object} header from nifti-reader-js
 * @returns {object[]} findings
 */
export function scanNiftiHeader(header) {
  if (!header) return [];
  const findings = NIFTI_TEXT_FIELDS.map(([field, label]) =>
    niftiFieldFinding(header, field, label),
  );
  findings.push(niftiExtensionFinding(header));
  return findings.filter(Boolean);
}

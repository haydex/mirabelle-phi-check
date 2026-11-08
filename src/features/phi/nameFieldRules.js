/**
 * Findings from text the exam carries outside its DICOM headers: the rows of the
 * details panel (file names and paths, the series description, the patient ID)
 * and a NIfTI file's header strings.
 */

import { isPlaceholder } from "./dicomHeaderRules";
import {
  describeMatches,
  findPhiInFreeText,
  findPhiInText,
  fingerprint,
  looksLikeRecordNumber,
  severityOfMatches,
} from "./textPatterns";

// The details rows worth reading, as named in each route's transformDetails.
// UIDs, ids, statuses and masking settings are left out: they're generated or
// chosen from a list.
const SCANNED_ROWS = new Set([
  "Series Description",
  "Body Part Examined",
  "Import File Name",
  "Import File Path",
]);

// Storage paths are generated, so their digits and dates mean nothing and would
// flag on every exam. Only a person in one is worth a look: an import folder named
// after the patient.
const STORAGE_PATH_ROWS = new Set(["Path", "Posda File Path"]);
const STORAGE_PATH_KINDS = new Set([
  "ssn",
  "email",
  "phone",
  "identifier",
  "name",
]);

// The name a download is saved under. It isn't shown as a row, but it ends up on
// the curator's disk. The server may build it from the exam's own number.
const DOWNLOAD_NAME_ROW = "download_name";
const EXAM_NUMBER_ROWS = ["IEC", "File ID"];
const ROW_TITLES = { [DOWNLOAD_NAME_ROW]: "Download file name" };

const PATIENT_ID_ROW = "Patient ID";

// The NIfTI header's free-text fields.
const NIFTI_TEXT_FIELDS = [
  ["description", "NIfTI description"],
  ["aux_file", "NIfTI auxiliary file"],
  ["intent_name", "NIfTI intent name"],
  ["db_name", "NIfTI database name"],
];

// A NIfTI-1 header is 348 bytes plus 4 for the extension flag, a NIfTI-2
// header 540 plus 4; image data past that leaves room for extensions, which
// can hold free text or DICOM tags.
const NIFTI1_PLAIN_DATA_OFFSET = 352;
const NIFTI2_PLAIN_DATA_OFFSET = 544;

function plainDataOffset(header) {
  return String(header.magic ?? "").startsWith("n+2")
    ? NIFTI2_PLAIN_DATA_OFFSET
    : NIFTI1_PLAIN_DATA_OFFSET;
}

function rowFinding(key, value, matches, severity, detail) {
  return {
    id: `row:${key}:${fingerprint(value)}`,
    source: "name",
    kind: "field",
    severity,
    title: ROW_TITLES[key] ?? key,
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
  if (looksLikeRecordNumber(value)) {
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
  // A long number on a code is the code's: "COVID-19-AR-12345678".
  const matches = findPhiInText(value).filter(({ kind }) => kind !== "number");
  return matchesFinding(PATIENT_ID_ROW, value, matches);
}

function matchesFinding(key, value, matches) {
  if (matches.length === 0) return null;
  return rowFinding(
    key,
    value,
    matches,
    severityOfMatches(matches),
    describeMatches(matches),
  );
}

function storagePathFinding(key, value) {
  const matches = findPhiInText(value).filter(({ kind }) =>
    STORAGE_PATH_KINDS.has(kind),
  );
  return matchesFinding(key, value, matches);
}

function downloadNameFinding(value, rows) {
  const examNumbers = new Set(EXAM_NUMBER_ROWS.map((key) => String(rows[key])));
  const isExamNumber = ({ kind, start, end }) =>
    kind === "number" && examNumbers.has(value.slice(start, end));
  const matches = findPhiInFreeText(value).filter(
    (match) => !isExamNumber(match),
  );
  return matchesFinding(DOWNLOAD_NAME_ROW, value, matches);
}

function rowFindingFor(key, value, rows) {
  if (key === PATIENT_ID_ROW) return patientIdFinding(value);
  if (key === DOWNLOAD_NAME_ROW) return downloadNameFinding(value, rows);
  if (SCANNED_ROWS.has(key)) {
    return matchesFinding(key, value, findPhiInFreeText(value));
  }
  if (STORAGE_PATH_ROWS.has(key)) return storagePathFinding(key, value);
  return null;
}

/**
 * Findings from the details panel's rows. Two rows with the same text are one
 * finding: on a NIfTI file the download is named after the import.
 *
 * @param {Object<string, *>} rows the object handed to DetailsPanel
 * @returns {object[]} findings
 */
export function scanDetailRows(rows) {
  const findings = [];
  const seenValues = new Set();
  for (const [key, rawValue] of Object.entries(rows ?? {})) {
    if (rawValue === null || rawValue === undefined) continue;
    const value = String(rawValue).trim();
    if (!value || seenValues.has(value)) continue;
    const finding = rowFindingFor(key, value, rows);
    if (finding) {
      findings.push(finding);
      seenValues.add(value);
    }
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
  if (!(header.vox_offset > plainDataOffset(header))) return null;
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

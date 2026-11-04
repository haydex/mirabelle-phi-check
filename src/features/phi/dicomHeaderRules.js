/**
 * Reads a parsed DICOM header (a dicom-parser DataSet) for anything a curator
 * should look at: identifiers that should be gone, free text with PHI in it,
 * private tags, and signs that the pixels carry burned-in text or a face.
 */

import {
  describeMatches,
  findPhiInText,
  fingerprint,
  severityOfMatches,
} from "./textPatterns";

// Standard ways of saying a value has been removed.
const PLACEHOLDER =
  /^(?:anon(?:ymous|ymi[sz]ed)?|de-?ident(?:ified)?|removed|redacted|none|null|unknown|n\/?a|not available|unspecified|empty|x+|\*+|\.+|-+|0+)$/i;

// Identifiers. `policy` says when a value counts:
//   any     any value other than a placeholder
//   person  a value that reads as a name: a pseudonym has digits ("AR-0012")
//   id      a value that reads as a record number or a name, not a study code
const IDENTIFIER_TAGS = [
  ["x00100010", "Patient Name", "likely", "person"],
  ["x00100020", "Patient ID", "possible", "id"],
  ["x00100030", "Patient Birth Date", "likely", "any"],
  ["x00100032", "Patient Birth Time", "likely", "any"],
  ["x00101000", "Other Patient IDs", "likely", "any"],
  ["x00101001", "Other Patient Names", "likely", "any"],
  ["x00101005", "Patient Birth Name", "likely", "any"],
  ["x00101040", "Patient Address", "likely", "any"],
  ["x00101060", "Mother's Birth Name", "likely", "any"],
  ["x00101090", "Medical Record Locator", "likely", "any"],
  ["x00102154", "Patient Telephone", "likely", "any"],
  ["x00102155", "Patient Telecom", "likely", "any"],
  ["x00104000", "Patient Comments", "likely", "any"],
  ["x00380010", "Admission ID", "likely", "any"],
  ["x00380300", "Current Patient Location", "likely", "any"],
  ["x00380400", "Patient Institution Residence", "likely", "any"],
  ["x00080050", "Accession Number", "possible", "any"],
  ["x00080080", "Institution Name", "possible", "any"],
  ["x00080081", "Institution Address", "likely", "any"],
  ["x00080090", "Referring Physician", "possible", "person"],
  ["x00080092", "Referring Physician Address", "likely", "any"],
  ["x00080094", "Referring Physician Telephone", "likely", "any"],
  ["x00081040", "Department", "possible", "any"],
  ["x00081048", "Physician of Record", "possible", "person"],
  ["x00081050", "Performing Physician", "possible", "person"],
  ["x00081060", "Reading Physician", "possible", "person"],
  ["x00081070", "Operator", "possible", "person"],
  ["x00321032", "Requesting Physician", "possible", "person"],
  ["x00400006", "Scheduled Physician", "possible", "person"],
  ["x00402016", "Placer Order Number", "possible", "any"],
  ["x00402017", "Filler Order Number", "possible", "any"],
];

// Free text that's fine in itself, and only counts if something in it looks
// like PHI.
const FREE_TEXT_TAGS = [
  ["x00081030", "Study Description"],
  ["x0008103e", "Series Description"],
  ["x00181030", "Protocol Name"],
  ["x00204000", "Image Comments"],
  ["x00184000", "Acquisition Comments"],
  ["x00324000", "Study Comments"],
  ["x001021b0", "Patient History"],
  ["x00081080", "Admitting Diagnoses"],
  ["x00082111", "Derivation Description"],
  ["x00400007", "Scheduled Step Description"],
  ["x00400254", "Performed Step Description"],
  ["x00401400", "Requested Procedure Comments"],
  ["x00402400", "Service Request Comments"],
  ["x00081010", "Station Name"],
];

const IDENTIFIER_TAG_MAP = new Map(
  IDENTIFIER_TAGS.map(([tag, label, severity, policy]) => [
    tag,
    { label, severity, policy },
  ]),
);
const FREE_TEXT_TAG_MAP = new Map(FREE_TEXT_TAGS);

// Text value representations a private tag's value can be read as. Unlisted
// ones (binary, numbers) are skipped.
const TEXT_VRS = new Set([
  "LO",
  "SH",
  "LT",
  "ST",
  "UT",
  "PN",
  "CS",
  "DA",
  "UC",
]);

// Implicit VR files say nothing about a private tag's type, so read it as text
// only if it's short enough to be text and all of it prints.
const MAX_IMPLICIT_TEXT_BYTES = 256;
const PRINTABLE = /^[\x20-\x7e\t\r\n]*$/;

// How deep to follow nested sequences.
const MAX_SEQUENCE_DEPTH = 5;

const SECONDARY_CAPTURE_SOPS = [
  "1.2.840.10008.5.1.4.1.1.7", // Secondary Capture, and .7.1 to .7.4
];
const PHOTOGRAPH_SOPS = [
  "1.2.840.10008.5.1.4.1.1.77.1", // VL images: endoscopy, photographs, slides
];
const DOCUMENT_SOPS = [
  "1.2.840.10008.5.1.4.1.1.104", // Encapsulated PDF and CDA
  "1.2.840.10008.5.1.4.1.1.88", // Structured reports
];

// What a modality's images tend to carry. `note`s are shown but not counted:
// they apply to every exam of the modality, so counting them would make the
// count meaningless.
const MODALITY_RISKS = {
  US: [
    "Ultrasound",
    "possible",
    "Ultrasound usually has patient text burned in.",
  ],
  SC: [
    "Screen capture",
    "possible",
    "Screen captures often have text burned in.",
  ],
  OT: [
    "Other imaging",
    "note",
    "Often a screenshot or scan, so check for text.",
  ],
  XA: ["X-ray angiography", "note", "Often has text burned in at the corners."],
  RF: ["Fluoroscopy", "note", "Often has text burned in at the corners."],
  CR: [
    "Radiograph",
    "note",
    "Check the edges for film and technologist labels.",
  ],
  DX: [
    "Radiograph",
    "note",
    "Check the edges for film and technologist labels.",
  ],
  MG: [
    "Mammogram",
    "note",
    "Check the edges for film and technologist labels.",
  ],
  ES: [
    "Endoscopy photo",
    "likely",
    "A photograph can show the patient or labels.",
  ],
  XC: [
    "Patient photo",
    "likely",
    "An external camera photo can show the patient.",
  ],
  GM: [
    "Microscopy photo",
    "possible",
    "Slide photos can show a slide's label.",
  ],
  SM: ["Slide scan", "possible", "Slide scans can include the slide's label."],
  DOC: ["Document", "likely", "A scanned document usually names the patient."],
  SR: ["Report", "likely", "A report's text usually names the patient."],
};

const tagLabel = (tag) =>
  `(${tag.slice(1, 5)},${tag.slice(5, 9)})`.toUpperCase();

const isPrivateTag = (tag) => parseInt(tag.slice(1, 5), 16) % 2 === 1;

// (gggg,0010-00FF) in a private group only names the vendor that owns the block.
function isPrivateCreator(tag) {
  const element = parseInt(tag.slice(5, 9), 16);
  return element >= 0x0010 && element <= 0x00ff;
}

function readText(dataSet, tag) {
  const value = dataSet.string(tag);
  return value === undefined ? "" : value.trim();
}

/**
 * Whether a value is one of the standard ways of saying it has been removed.
 *
 * @param {string} value
 * @returns {boolean}
 */
export function isPlaceholder(value) {
  const parts = value.split(/[\\^]/).map((part) => part.trim());
  return parts.every((part) => part === "" || PLACEHOLDER.test(part));
}

const hasDigit = (value) => /[0-9]/.test(value);

function identifierCounts(value, policy) {
  if (isPlaceholder(value)) return false;
  if (policy === "person") return !hasDigit(value);
  if (policy === "id") {
    return /^[0-9]{6,}$/.test(value) || !hasDigit(value);
  }
  return true;
}

function tagFinding({
  tag,
  label,
  severity,
  value,
  detail,
  detailOnSelect = false,
  matches = [],
}) {
  return {
    id: `tag:${tag}:${fingerprint(value)}`,
    source: "header",
    kind: "tag",
    severity,
    title: label,
    detail,
    detailOnSelect,
    code: tagLabel(tag),
    tag,
    value,
    matches,
    ignorable: true,
  };
}

function identifierFinding(tag, { label, severity, policy }, value) {
  if (!identifierCounts(value, policy)) return null;
  return tagFinding({
    tag,
    label,
    severity,
    value,
    detail: "Should be empty or a code after de-identification.",
    detailOnSelect: true,
    matches: [{ kind: "value", start: 0, end: value.length }],
  });
}

function freeTextFinding(tag, label, value) {
  const matches = findPhiInText(value);
  if (matches.length === 0) return null;
  return tagFinding({
    tag,
    label,
    severity: severityOfMatches(matches),
    value,
    detail: describeMatches(matches),
    matches,
  });
}

function privateTagText(dataSet, tag, element) {
  if (element.vr) {
    return TEXT_VRS.has(element.vr) ? readText(dataSet, tag) : "";
  }
  if (element.length > MAX_IMPLICIT_TEXT_BYTES) return "";
  const value = readText(dataSet, tag);
  return PRINTABLE.test(value) ? value : "";
}

function privateTagFinding(dataSet, tag, element) {
  if (isPrivateCreator(tag) || element.items || element.fragments) return null;
  const value = privateTagText(dataSet, tag, element);
  if (!value) return null;
  const isPerson = element.vr === "PN" && !isPlaceholder(value);
  const matches = isPerson
    ? [{ kind: "name", start: 0, end: value.length }]
    : findPhiInText(value);
  if (matches.length === 0) return null;
  return tagFinding({
    tag,
    label: "Private tag",
    severity: severityOfMatches(matches),
    value,
    detail: describeMatches(matches),
    matches,
  });
}

// Any other person-name element is a name, whichever tag it's in.
function personNameFinding(dataSet, tag) {
  const value = readText(dataSet, tag);
  if (!identifierCounts(value, "person")) return null;
  return tagFinding({
    tag,
    label: "Person name",
    severity: "possible",
    value,
    detail: "Holds a person's name.",
    matches: [{ kind: "value", start: 0, end: value.length }],
  });
}

function elementFinding(dataSet, tag, element) {
  const identifier = IDENTIFIER_TAG_MAP.get(tag);
  if (identifier) {
    const value = readText(dataSet, tag);
    return value ? identifierFinding(tag, identifier, value) : null;
  }
  const freeTextLabel = FREE_TEXT_TAG_MAP.get(tag);
  if (freeTextLabel) {
    const value = readText(dataSet, tag);
    return value ? freeTextFinding(tag, freeTextLabel, value) : null;
  }
  if (isPrivateTag(tag)) return privateTagFinding(dataSet, tag, element);
  if (element.vr === "PN") return personNameFinding(dataSet, tag);
  return null;
}

function collectElementFindings(dataSet, depth, findings) {
  for (const [tag, element] of Object.entries(dataSet.elements)) {
    if (element.items && depth < MAX_SEQUENCE_DEPTH) {
      element.items.forEach((item) => {
        if (item.dataSet) {
          collectElementFindings(item.dataSet, depth + 1, findings);
        }
      });
      continue;
    }
    const finding = elementFinding(dataSet, tag, element);
    if (finding) findings.push(finding);
  }
}

function riskFinding({ id, severity, title, detail, kind = "risk" }) {
  return { id: `risk:${id}`, source: "image", kind, severity, title, detail };
}

const startsWithAny = (value, prefixes) =>
  prefixes.some((prefix) => value.startsWith(prefix));

function declaredAnnotationFindings(dataSet) {
  const findings = [];
  if (readText(dataSet, "x00280301").toUpperCase() === "YES") {
    findings.push(
      riskFinding({
        id: "burned-in-declared",
        severity: "likely",
        title: "Header says text is burned in",
        detail: "Burned In Annotation is YES, so look for text on the image.",
      }),
    );
  }
  if (readText(dataSet, "x00280302").toUpperCase() === "YES") {
    findings.push(
      riskFinding({
        id: "face-declared",
        severity: "likely",
        title: "Header says the patient is recognizable",
        detail: "Recognizable Visual Features is YES.",
      }),
    );
  }
  if (readText(dataSet, "x00120062").toUpperCase() === "NO") {
    findings.push(
      riskFinding({
        id: "identity-not-removed",
        severity: "possible",
        title: "Header says identity wasn't removed",
        detail: "Patient Identity Removed is NO.",
      }),
    );
  }
  return findings;
}

function imageTypeFindings(dataSet) {
  const imageType = readText(dataSet, "x00080008").toUpperCase();
  const findings = [];
  if (/\b(LABEL|OVERVIEW)\b/.test(imageType)) {
    findings.push(
      riskFinding({
        id: "slide-label",
        severity: "likely",
        title: "Slide label image",
        detail: "This image type shows a slide's label.",
      }),
    );
  }
  if (/\b(SCREEN SAVE|SCREENSHOT|SECONDARY)\b/.test(imageType)) {
    findings.push(
      riskFinding({
        id: "secondary",
        severity: "possible",
        title: "Secondary image",
        detail: "Saved or derived images often have text burned in.",
      }),
    );
  }
  return findings;
}

function sopClassFindings(dataSet) {
  const sopClass = readText(dataSet, "x00080016");
  if (startsWithAny(sopClass, SECONDARY_CAPTURE_SOPS)) {
    return [
      riskFinding({
        id: "secondary",
        severity: "possible",
        title: "Secondary image",
        detail: "Saved or derived images often have text burned in.",
      }),
    ];
  }
  if (startsWithAny(sopClass, PHOTOGRAPH_SOPS)) {
    return [
      riskFinding({
        id: "photograph",
        severity: "likely",
        title: "Visible-light photograph",
        detail: "A photograph can show the patient or labels.",
      }),
    ];
  }
  if (startsWithAny(sopClass, DOCUMENT_SOPS)) {
    return [
      riskFinding({
        id: "document",
        severity: "likely",
        title: "Document or report",
        detail: "Its text usually names the patient.",
      }),
    ];
  }
  return [];
}

function modalityFindings(dataSet) {
  const modality = readText(dataSet, "x00080060").toUpperCase();
  const risk = MODALITY_RISKS[modality];
  if (!risk) return [];
  const [title, severity, detail] = risk;
  return [riskFinding({ id: `modality-${modality}`, severity, title, detail })];
}

// Overlay planes sit in groups 6000-601E. This viewer doesn't draw them, so
// anything in one is otherwise invisible to the curator.
function overlayFindings(dataSet) {
  const hasOverlay = Object.keys(dataSet.elements).some((tag) =>
    /^x60[01][02468ace]3000$/.test(tag),
  );
  if (!hasOverlay) return [];
  return [
    riskFinding({
      id: "overlay",
      severity: "possible",
      title: "Hidden overlay plane",
      detail:
        "It can hold text, and this viewer doesn't draw it. Check the file.",
    }),
  ];
}

/**
 * Findings for one file's header. The same tag and value yields the same id, so
 * the caller can merge them across a series.
 *
 * @param {object} dataSet a dicom-parser DataSet
 * @returns {object[]} findings
 */
export function scanDicomHeader(dataSet) {
  const findings = [];
  collectElementFindings(dataSet, 0, findings);
  return [
    ...findings,
    ...declaredAnnotationFindings(dataSet),
    ...imageTypeFindings(dataSet),
    ...sopClassFindings(dataSet),
    ...modalityFindings(dataSet),
    ...overlayFindings(dataSet),
  ];
}

/**
 * Whether a tag code such as "0010,0010" names a tag that can hold an
 * identifier, for marking up the DICOM dump.
 *
 * @param {string} group four hex digits
 * @param {string} element four hex digits
 * @returns {boolean}
 */
export function isIdentifierTag(group, element) {
  return IDENTIFIER_TAG_MAP.has(`x${group}${element}`.toLowerCase());
}

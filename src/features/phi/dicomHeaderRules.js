/**
 * Reads a parsed DICOM header (a dicom-parser DataSet) for anything a curator
 * should look at: identifiers that should be gone, free text with PHI in it,
 * private tags, and signs that the pixels carry burned-in text or a face.
 */

import {
  describeMatches,
  findPhiInFreeText,
  findPhiInText,
  fingerprint,
  looksLikeRecordNumber,
  severityOfMatches,
} from "./textPatterns";

// Standard ways of saying a value has been removed.
const PLACEHOLDER =
  /^(?:anon(?:ymous|ymi[sz]ed)?|de-?id(?:ent(?:ified)?)?|removed|redacted|withheld|none|null|unknown|n\/?a|not (?:available|provided|given|applicable|recorded)|unspecified|empty|blank|x+|\*+|\.+|-+|0+)$/i;
// Words that only say whose value it was: "ANONYMOUS PATIENT",
// "Deidentified^Patient". On their own they aren't a placeholder.
const PLACEHOLDER_FILLER = /\b(?:patient|subject|name|id)\b/gi;

// Identifiers. `policy` says when a value counts:
//   any     any value other than a placeholder
//   person  a value that reads as a name: a pseudonym has digits ("AR-0012")
//   id      a value that reads as a record number or a name, not a study code
//   code    any value but a small number, which says nothing: a Study ID of "1"
// Listed by number because Implicit VR files don't say which elements are names.
// From PS3.15 Table E.1-1, plus what curators remove that it doesn't name.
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
  // Person-name tags, for files whose elements don't say they're names.
  ["x00404037", "Human Performer", "possible", "person"],
  ["x00700084", "Content Creator", "possible", "person"],
  ["x4008010c", "Interpretation Author", "possible", "person"],
  ["x40080102", "Interpretation Recorder", "possible", "person"],
  ["x40080114", "Physician Approving Interpretation", "possible", "person"],
  ["x0040a075", "Verifying Observer", "possible", "person"],
  ["x0040a123", "Person Name", "possible", "person"],
  ["x0008009c", "Consulting Physician", "possible", "person"],
  ["x00102297", "Responsible Person", "likely", "person"],
  ["x00140104", "Secondary Reviewer", "possible", "person"],
  ["x00142006", "Evaluator", "possible", "person"],
  ["x0016004d", "Camera Owner", "possible", "person"],
  ["x00401010", "Intended Recipient", "possible", "person"],
  ["x00402008", "Order Entered By", "possible", "person"],
  ["x0040a067", "Document Author", "possible", "person"],
  ["x0040a307", "Current Observer", "possible", "person"],
  ["x0040a352", "Verbal Source", "possible", "person"],
  ["x00880910", "Topic Author", "possible", "person"],
  ["x300600a6", "ROI Interpreter", "possible", "person"],
  ["x300e0008", "Reviewer", "possible", "person"],
  ["x4008010a", "Interpretation Transcriber", "possible", "person"],
  ["x40080119", "Distribution Name", "possible", "person"],
  // Record numbers, and who issued them.
  ["x00100021", "Issuer of Patient ID", "possible", "any"],
  ["x00101050", "Insurance Plan", "likely", "any"],
  ["x00101080", "Military Rank", "possible", "any"],
  ["x00101081", "Branch of Service", "possible", "any"],
  ["x00120040", "Clinical Trial Subject ID", "possible", "id"],
  ["x00120042", "Clinical Trial Reading ID", "possible", "id"],
  ["x00200010", "Study ID", "possible", "code"],
  ["x00320012", "Study ID Issuer", "possible", "any"],
  ["x00380011", "Issuer of Admission ID", "possible", "any"],
  ["x00380060", "Service Episode ID", "likely", "any"],
  ["x00380061", "Issuer of Service Episode ID", "possible", "any"],
  ["x00400009", "Scheduled Step ID", "possible", "id"],
  ["x00400253", "Performed Step ID", "possible", "id"],
  ["x00401001", "Requested Procedure ID", "possible", "code"],
  ["x0040050a", "Specimen Accession Number", "possible", "any"],
  ["x00400551", "Specimen Identifier", "possible", "any"],
  ["x004006fa", "Slide Identifier", "possible", "any"],
  ["x40080040", "Results ID", "possible", "any"],
  ["x40080042", "Results ID Issuer", "possible", "any"],
  ["x40080200", "Interpretation ID", "possible", "any"],
  ["x40080202", "Interpretation ID Issuer", "possible", "any"],
  // Where someone lives or can be reached.
  ["x00102150", "Country of Residence", "possible", "any"],
  ["x00102152", "Region of Residence", "possible", "any"],
  ["x0038001e", "Scheduled Institution Residence", "likely", "any"],
  ["x00401102", "Person's Address", "likely", "any"],
  ["x00401103", "Person's Telephone", "likely", "any"],
  ["x00401104", "Person's Telecom", "likely", "any"],
  ["x00402009", "Order Enterer's Location", "possible", "any"],
  ["x00402010", "Order Callback Phone", "likely", "any"],
  ["x00402011", "Order Callback Telecom", "likely", "any"],
  ["x0040a353", "Address", "likely", "any"],
  ["x0040a354", "Telephone Number", "likely", "any"],
  ["x4008011a", "Distribution Address", "likely", "any"],
  // Institutions, and where inside them.
  ["x00102299", "Responsible Organization", "possible", "any"],
  ["x00120031", "Clinical Trial Site", "possible", "any"],
  ["x00120060", "Coordinating Center", "possible", "any"],
  ["x00120081", "Ethics Committee", "possible", "any"],
  ["x00120082", "Ethics Approval Number", "possible", "any"],
  ["x00321020", "Scheduled Study Location", "possible", "any"],
  ["x00321033", "Requesting Service", "possible", "any"],
  ["x00400011", "Scheduled Step Location", "possible", "any"],
  ["x00400243", "Performed Location", "possible", "any"],
  ["x00401005", "Requested Procedure Location", "possible", "any"],
  ["x00404036", "Human Performer's Organization", "possible", "any"],
  ["x0040a027", "Verifying Organization", "possible", "any"],
  // Stations and devices.
  ["x00080054", "Retrieve AE Title", "possible", "any"],
  ["x00080055", "Station AE Title", "possible", "any"],
  ["x00081010", "Station Name", "possible", "any"],
  ["x00160051", "Lens Serial Number", "possible", "any"],
  ["x00160072", "GPS Latitude", "likely", "any"],
  ["x00160074", "GPS Longitude", "likely", "any"],
  ["x00181000", "Device Serial Number", "possible", "any"],
  ["x00181004", "Plate ID", "possible", "any"],
  ["x00181005", "Generator ID", "possible", "any"],
  ["x00181007", "Cassette ID", "possible", "any"],
  ["x00181008", "Gantry ID", "possible", "any"],
  ["x00181009", "Unique Device Identifier", "possible", "any"],
  ["x0018700a", "Detector ID", "possible", "any"],
  ["x00203401", "Modifying Device ID", "possible", "any"],
  ["x00321021", "Scheduled Study Location AE Title", "possible", "any"],
  ["x00400001", "Scheduled Station AE Title", "possible", "any"],
  ["x00400010", "Scheduled Station Name", "possible", "any"],
  ["x00400241", "Performed Station AE Title", "possible", "any"],
  ["x00400242", "Performed Station Name", "possible", "any"],
  ["x00500020", "Device Description", "possible", "any"],
  ["x00500021", "Long Device Description", "possible", "any"],
  ["x04000563", "Modifying System", "possible", "any"],
  ["x04000564", "Source of Previous Values", "possible", "any"],
  ["x30080105", "Source Serial Number", "possible", "any"],
  ["x3010001b", "Device Alternate Identifier", "possible", "any"],
  ["x3010002d", "Device Label", "possible", "any"],
  ["x300a00b2", "Treatment Machine Name", "possible", "any"],
];

// Free text that's fine in itself, and only counts if something in it looks
// like PHI. Exams keep these: flagging them all would flag every exam.
const FREE_TEXT_TAGS = [
  ["x00081030", "Study Description"],
  ["x0008103e", "Series Description"],
  ["x00181030", "Protocol Name"],
  ["x00081080", "Admitting Diagnoses"],
  ["x00082111", "Derivation Description"],
  ["x00400007", "Scheduled Step Description"],
  ["x00400254", "Performed Step Description"],
  ["x00102160", "Ethnic Group"],
  ["x00102180", "Occupation"],
  ["x00120020", "Clinical Trial Protocol ID"],
  ["x00120021", "Clinical Trial Protocol Name"],
  ["x00120030", "Clinical Trial Site ID"],
  ["x00120050", "Clinical Trial Time Point"],
  ["x00120051", "Clinical Trial Time Point Description"],
  ["x00180010", "Contrast Agent"],
  ["x00181400", "Device Processing Description"],
  ["x001811bb", "Field of View Label"],
  ["x00189424", "Acquisition Protocol Description"],
  ["x0018a003", "Contribution Description"],
  ["x00203406", "Modified Image Description"],
  ["x00209158", "Frame Comments"],
  ["x00321030", "Reason for Study"],
  ["x00321060", "Requested Procedure Description"],
  ["x00321070", "Requested Contrast Agent"],
  ["x00380050", "Special Needs"],
  ["x00380062", "Service Episode Description"],
  ["x00380500", "Patient State"],
  ["x00400012", "Pre-Medication"],
  ["x00400600", "Specimen Short Description"],
  ["x00400602", "Specimen Detailed Description"],
  ["x00401002", "Reason for Requested Procedure"],
  ["x00401004", "Patient Transport Arrangements"],
  ["x00402001", "Reason for Service Request"],
  ["x00403001", "Confidentiality Constraint"],
  ["x0040a160", "Text Value"],
  ["x00420010", "Document Title"],
  ["x00700006", "Annotation Text"],
  ["x00700081", "Content Description"],
  ["x00880904", "Topic Title"],
  ["x00880906", "Topic Subject"],
  ["x00880912", "Topic Keywords"],
  ["x20300020", "Text String"],
  ["x30060002", "Structure Set Label"],
  ["x30060004", "Structure Set Name"],
  ["x30060006", "Structure Set Description"],
  ["x30060026", "ROI Name"],
  ["x30060028", "ROI Description"],
  ["x30060038", "ROI Generation Description"],
  ["x30060085", "ROI Observation Label"],
  ["x30060088", "ROI Observation Description"],
  ["x300a0002", "RT Plan Label"],
  ["x300a0003", "RT Plan Name"],
  ["x300a0004", "RT Plan Description"],
  ["x300a000e", "Prescription Description"],
  ["x300a0016", "Dose Reference Description"],
  ["x300a0072", "Fraction Group Description"],
  ["x300a00c3", "Beam Description"],
  ["x4008010b", "Interpretation Text"],
  ["x40080115", "Interpretation Diagnosis"],
  ["x40080300", "Impressions"],
  ["x60xx0022", "Overlay Description"],
  ["x60xx1500", "Overlay Label"],
];

// Their values are usually two capitalized words, which elsewhere would read as a
// name: "Retired Teacher".
const DESCRIBES_THE_PATIENT_TAGS = new Set(["x00102160", "x00102180"]);

// Notes people typed, which a de-identified exam doesn't keep. Patterns can't vouch
// for them, so they're flagged whatever they say.
const COMMENT_TAGS = [
  ["x00084000", "Identifying Comments"],
  ["x00102000", "Medical Alerts"],
  ["x00102110", "Allergies"],
  ["x001021b0", "Patient History"],
  ["x001021f0", "Religious Preference"],
  ["x00184000", "Acquisition Comments"],
  ["x00204000", "Image Comments"],
  ["x00284000", "Image Presentation Comments"],
  ["x00324000", "Study Comments"],
  ["x00384000", "Visit Comments"],
  ["x00400280", "Performed Step Comments"],
  ["x00400310", "Radiation Dose Comments"],
  ["x00401400", "Requested Procedure Comments"],
  ["x00402400", "Service Request Comments"],
  ["x40000010", "Arbitrary Text"],
  ["x40004000", "Text Comments"],
  ["x40084000", "Results Comments"],
  ["x60xx4000", "Overlay Comments"],
];

// Sequences that say who or where in codes. Anything coded inside them is identity,
// though a code's value and meaning are harmless almost everywhere else.
const IDENTITY_SEQUENCES = new Set([
  "x00080051",
  "x00080082",
  "x00080096",
  "x0008009d",
  "x00081041",
  "x00081049",
  "x00081052",
  "x00081062",
  "x00081072",
  "x00100050",
  "x00101002",
  "x00380014",
  "x00380064",
  "x0040000b",
  "x00401101",
  "x00404025",
  "x00404027",
  "x00404028",
  "x00404030",
  "x0040a073",
  "x0040a078",
  "x0040a07a",
  "x0040a07c",
  "x0040a088",
  "x0040a358",
  "x00700086",
]);
const CODE_TEXT_TAGS = new Set(["x00080100", "x00080104", "x00080119"]);

// Number tags that some scanners fill with the date. A date shifter leaves numbers
// alone, so what's in there can be the real one. One holding a date of the
// header's own, in a header that says its identity was removed and its dates
// shifted, was shifted with them.
const DATE_SHAPED_NUMBER_TAGS = [
  ["x00200011", "Series Number"],
  ["x00200012", "Acquisition Number"],
];
// Study, Series, Acquisition, Content and Instance Creation Date.
const SAME_DAY_TAGS = [
  "x00080020",
  "x00080021",
  "x00080022",
  "x00080023",
  "x00080012",
];

// Dates a de-identified exam keeps, shifted. Most exams have several, and nothing
// tells a shifted one from a real one, so they share one note. Birth dates aren't
// here: they're flagged above. Listed because Implicit VR files don't say which
// elements are dates.
const DATE_TAGS = new Set([
  "x00080012",
  "x00080020",
  "x00080021",
  "x00080022",
  "x00080023",
  "x00080024",
  "x00080025",
  "x0008002a",
  "x001021d0",
  "x00181012",
  "x0016008d",
  "x00181078",
  "x00181079",
  "x00181200",
  "x00181202",
  "x00181203",
  "x0018700c",
  "x00189074",
  "x00189151",
  "x00189516",
  "x00189517",
  "x00189701",
  "x0018a002",
  "x00203403",
  "x00320032",
  "x00320034",
  "x00321000",
  "x00321010",
  "x00321040",
  "x00321050",
  "x0038001a",
  "x0038001c",
  "x00380020",
  "x00380030",
  "x00400002",
  "x00400004",
  "x00400244",
  "x00400250",
  "x00402004",
  "x00404005",
  "x00404008",
  "x00404010",
  "x00404011",
  "x00404050",
  "x00404051",
  "x00404052",
  "x0040a023",
  "x0040a030",
  "x0040a032",
  "x0040a033",
  "x0040a082",
  "x0040a110",
  "x0040a120",
  "x0040a121",
  "x0040a13a",
  "x0040a192",
  "x00440004",
  "x00440010",
  "x00440104",
  "x00686226",
  "x00686270",
  "x00700082",
  "x01000420",
  "x04000105",
  "x04000562",
  "x21000040",
  "x30060008",
  "x3006002d",
  "x3006002e",
  "x30080024",
  "x30080054",
  "x30080056",
  "x30080250",
  "x300a0006",
  "x300a022c",
  "x300a0741",
  "x300a0760",
  "x300e0004",
  "x40080100",
  "x40080108",
  "x40080112",
]);

// Date elements that aren't about the patient: the version of a code list.
const NOT_PATIENT_DATES = new Set([
  "x00080106",
  "x00080107",
  "x0040db06",
  "x0040db07",
]);

// Private tags that vendors document as holding identity. Their values don't look
// like anything in particular, so they're flagged whatever they say. Written as
// creator, group, the element's low byte, and what it holds.
const WELL_KNOWN_PRIVATE_TAGS = [
  ["DCMTK_ANONYMIZER", "0009", "50", "Original Patient ID"],
  ["DLX_PATNT_01", "0011", "01", "Patient Birth Date"],
  ["FDMS 1.0", "0009", "80", "Hospital Name"],
  ["FDMS 1.0", "0009", "92", "Department Name"],
  ["GEMS_DRS_1", "0037", "10", "Referring Department"],
  ["GEMS_GENIE_1", "0009", "2c", "Series Comments"],
  ["GEMS_GENIE_1", "0013", "26", "Study Comments"],
  ["GEMS_IDEN_01", "0009", "02", "Suite ID"],
  ["GEMS_IDEN_01", "0009", "30", "Service ID"],
  ["GEMS_PARM_01", "0043", "62", "Scanner Study ID"],
  ["GEMS_PETD_01", "0009", "02", "Patient ID"],
  ["GEMS_PETD_01", "0009", "0f", "Scan Description"],
  ["GEMS_PETD_01", "0009", "10", "Hospital Name"],
  ["GEMS_PETD_01", "0009", "37", "Batch Description"],
  ["INTELERAD MEDICAL SYSTEMS", "3f01", "01", "Institution Code"],
  ["INTELERAD MEDICAL SYSTEMS", "3f01", "05", "Series Owner"],
  ["PAPYRUS", "0041", "40", "Owner Name"],
  ["SIEMENS CM VA0  CMS", "0013", "00", "Modifying Physician"],
  ["SIEMENS CM VA0  CMS", "0013", "20", "Patient Name"],
  ["SIEMENS CM VA0  CMS", "0013", "22", "Patient ID"],
  ["SIEMENS CM VA0  CMS", "0013", "30", "Patient Birth Date"],
  ["SIEMENS CM VA0  CMS", "0013", "32", "Patient Maiden Name"],
  ["SIEMENS CM VA0  CMS", "0013", "33", "Referring Physician"],
  ["SIEMENS DLR.01", "0019", "42", "Reader Serial Number"],
  ["SIEMENS ISI", "0011", "04", "Patient ID"],
  ["SIEMENS ISI", "0011", "b0", "Patient Last Name"],
  ["SIEMENS ISI", "0011", "b2", "Patient First Name"],
  ["SIEMENS ISI", "0011", "d2", "Billing Address"],
  ["SIEMENS RIS", "0011", "11", "Patient ID"],
  ["SIEMENS RIS", "0011", "30", "Patient Name"],
  ["SIEMENS RIS", "0011", "31", "Patient First Name"],
  ["SIEMENS RIS", "0031", "45", "Requesting Physician"],
  ["SIEMENS RIS", "0031", "50", "Requested Physician"],
  ["SONOWAND AS", "0135", "10", "Scanner Name"],
  ["SONOWAND AS", "0135", "11", "Transducer Serial"],
  ["SPI-P Release 1", "0011", "10", "Patient Entry ID"],
];

// The block TCIA's de-identification writes its own project and site into.
const BOOKKEEPING_CREATOR = "CTP";

// How each listed tag's value is judged.
const LISTED_TAG_READERS = new Map([
  ...IDENTIFIER_TAGS.map(([listed, label, severity, policy]) => [
    listed,
    (tag, value) => identifierFinding(tag, { label, severity, policy }, value),
  ]),
  ...FREE_TEXT_TAGS.map(([listed, label]) => [
    listed,
    (tag, value) => freeTextFinding(tag, label, value),
  ]),
  ...COMMENT_TAGS.map(([listed, label]) => [
    listed,
    (tag, value) => commentFinding(tag, label, value),
  ]),
  ...DATE_SHAPED_NUMBER_TAGS.map(([listed, label]) => [
    listed,
    (tag, value, dataSet) =>
      dateShapedNumberFinding(tag, label, value, dataSet),
  ]),
]);
// The tags to mark in the DICOM dump, whatever they hold.
const DUMP_MARKED_TAGS = new Set(
  [...IDENTIFIER_TAGS, ...COMMENT_TAGS].map(([tag]) => tag),
);
const WELL_KNOWN_PRIVATE_TAG_MAP = new Map(
  WELL_KNOWN_PRIVATE_TAGS.map(([creator, group, element, label]) => [
    `${creator}|${group}|${element}`,
    label,
  ]),
);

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
// only if it's short enough to be text and all of it prints. Four bytes that print
// are as likely a float, and digits alone are as likely a measurement.
const MIN_IMPLICIT_TEXT_BYTES = 5;
const MAX_IMPLICIT_TEXT_BYTES = 256;
const PRINTABLE = /^[\x20-\x7e\t\r\n]*$/;
const ONLY_NUMBERS = /^[-+0-9.eE\\ ]*$/;

// A whole value that's a DICOM date or datetime: "20200102", "20200102120000.00".
const BARE_DATE =
  /^(?:19|20)[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])(?:[0-9]{2,6}(?:\.[0-9]+)?)?(?:[-+][0-9]{4})?$/;
// Long free text in any tag this file doesn't list, for files that say what's text.
const LONG_TEXT_VRS = new Set(["LT", "ST", "UT"]);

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

// Overlays repeat across groups 6000-601E, so they're listed once as 60xx.
const listedTag = (tag) =>
  tag.startsWith("x60") ? `x60xx${tag.slice(5)}` : tag;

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
  const kinds = value
    .split(/[\\^]/)
    .map((part) => placeholderPartKind(part.trim()));
  return (
    !kinds.includes("value") &&
    (kinds.includes("placeholder") || kinds.every((kind) => kind === "empty"))
  );
}

function placeholderPartKind(part) {
  if (part === "") return "empty";
  const rest = part
    .replace(PLACEHOLDER_FILLER, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (rest === "") return "filler";
  return PLACEHOLDER.test(rest) ? "placeholder" : "value";
}

const hasDigit = (value) => /[0-9]/.test(value);

const looksLikeName = (value) =>
  findPhiInText(value).some(({ kind }) => kind === "name");

function identifierCounts(value, policy) {
  if (isPlaceholder(value)) return false;
  if (policy === "person" || policy === "id") {
    return (
      !hasDigit(value) || looksLikeName(value) || looksLikeRecordNumber(value)
    );
  }
  if (policy === "code") return !/^[0-9]{1,3}$/.test(value);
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
  const matches = DESCRIBES_THE_PATIENT_TAGS.has(tag)
    ? findPhiInText(value)
    : findPhiInFreeText(value);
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

function commentFinding(tag, label, value) {
  if (isPlaceholder(value)) return null;
  const matches = findPhiInFreeText(value);
  const nothingStandsOut = matches.length === 0;
  return tagFinding({
    tag,
    label,
    severity: nothingStandsOut ? "possible" : severityOfMatches(matches),
    value,
    detail: nothingStandsOut
      ? "Free text. Read it for PHI."
      : describeMatches(matches),
    matches,
  });
}

function isShiftedWithItsDates(dataSet, value) {
  const saysShifted =
    readText(dataSet, "x00120062").toUpperCase() === "YES" &&
    readText(dataSet, "x00280303").toUpperCase() === "MODIFIED";
  return (
    saysShifted && SAME_DAY_TAGS.some((tag) => readText(dataSet, tag) === value)
  );
}

function dateShapedNumberFinding(tag, label, value, dataSet) {
  if (!BARE_DATE.test(value) || isShiftedWithItsDates(dataSet, value)) {
    return null;
  }
  return tagFinding({
    tag,
    label,
    severity: "possible",
    value,
    detail: "Looks like a date, and shifting dates wouldn't change it.",
    matches: [{ kind: "date", start: 0, end: value.length }],
  });
}

function privateCreatorOf(dataSet, tag) {
  return readText(dataSet, `${tag.slice(0, 5)}00${tag.slice(5, 7)}`);
}

function wellKnownPrivateFinding(dataSet, tag, label) {
  const value = readText(dataSet, tag);
  if (isPlaceholder(value)) return null;
  return tagFinding({
    tag,
    label,
    severity: "possible",
    value,
    detail: "This vendor's tag holds identifying text.",
    matches: [{ kind: "value", start: 0, end: value.length }],
  });
}

function privateTagText(dataSet, tag, element) {
  // UN says as little about what's inside as an implicit element does.
  if (element.vr && element.vr !== "UN") {
    return TEXT_VRS.has(element.vr) ? readText(dataSet, tag) : "";
  }
  if (
    element.length < MIN_IMPLICIT_TEXT_BYTES ||
    element.length > MAX_IMPLICIT_TEXT_BYTES
  ) {
    return "";
  }
  const value = readText(dataSet, tag);
  if (BARE_DATE.test(value)) return value;
  return PRINTABLE.test(value) && !ONLY_NUMBERS.test(value) ? value : "";
}

function privateTagFinding(dataSet, tag, element) {
  if (isPrivateCreator(tag) || element.items || element.fragments) return null;
  const creator = privateCreatorOf(dataSet, tag);
  if (creator === BOOKKEEPING_CREATOR) return null;
  const known = WELL_KNOWN_PRIVATE_TAG_MAP.get(
    `${creator}|${tag.slice(1, 5)}|${tag.slice(7, 9)}`,
  );
  if (known) return wellKnownPrivateFinding(dataSet, tag, known);
  const value = privateTagText(dataSet, tag, element);
  if (!value || BARE_DATE.test(value)) return null;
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

// Any other application entity title names a machine, whichever tag it's in. The
// file meta group's say who last sent the file, which is the archive.
function stationFinding(tag, value) {
  if (tag.startsWith("x0002") || isPlaceholder(value)) return null;
  return tagFinding({
    tag,
    label: "AE Title",
    severity: "possible",
    value,
    detail: "Names a machine, which can identify a site.",
    matches: [{ kind: "value", start: 0, end: value.length }],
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

// What an element no list names says about itself, in files that give its type.
function findingByVr(dataSet, tag, vr) {
  if (vr === "PN") return personNameFinding(dataSet, tag);
  if (vr !== "AE" && !LONG_TEXT_VRS.has(vr)) return null;
  const value = readText(dataSet, tag);
  if (!value) return null;
  return vr === "AE"
    ? stationFinding(tag, value)
    : freeTextFinding(tag, "Free text", value);
}

function elementFinding(dataSet, tag, element) {
  const readListedTag = LISTED_TAG_READERS.get(listedTag(tag));
  if (readListedTag) {
    const value = readText(dataSet, tag);
    return value ? readListedTag(tag, value, dataSet) : null;
  }
  if (isPrivateTag(tag)) return privateTagFinding(dataSet, tag, element);
  return findingByVr(dataSet, tag, element.vr);
}

function codedIdentityFinding(dataSet, tag) {
  const value = readText(dataSet, tag);
  if (!value || isPlaceholder(value)) return null;
  return tagFinding({
    tag,
    label: "Coded identity",
    severity: "possible",
    value,
    detail: "This sequence's codes say who or where.",
    matches: [{ kind: "value", start: 0, end: value.length }],
  });
}

function collectElementFindings(dataSet, depth, findings, inIdentity = false) {
  for (const [tag, element] of Object.entries(dataSet.elements)) {
    if (element.items && depth < MAX_SEQUENCE_DEPTH) {
      const itemsAreIdentity = inIdentity || IDENTITY_SEQUENCES.has(tag);
      element.items.forEach((item) => {
        if (item.dataSet) {
          collectElementFindings(
            item.dataSet,
            depth + 1,
            findings,
            itemsAreIdentity,
          );
        }
      });
      continue;
    }
    const finding =
      inIdentity && CODE_TEXT_TAGS.has(tag)
        ? codedIdentityFinding(dataSet, tag)
        : elementFinding(dataSet, tag, element);
    if (finding) findings.push(finding);
  }
}

function holdsDate(dataSet, tag, element) {
  if (element.items || element.fragments || NOT_PATIENT_DATES.has(tag)) {
    return false;
  }
  if (DATE_TAGS.has(tag) || element.vr === "DA" || element.vr === "DT") {
    return tag !== "x00100030" && readText(dataSet, tag) !== "";
  }
  if (!isPrivateTag(tag) || isPrivateCreator(tag)) return false;
  return BARE_DATE.test(privateTagText(dataSet, tag, element));
}

function collectDateTags(dataSet, depth, dateTags) {
  for (const [tag, element] of Object.entries(dataSet.elements)) {
    if (element.items && depth < MAX_SEQUENCE_DEPTH) {
      element.items.forEach((item) => {
        if (item.dataSet) collectDateTags(item.dataSet, depth + 1, dateTags);
      });
    } else if (holdsDate(dataSet, tag, element)) {
      dateTags.add(tag);
    }
  }
}

// One entry for all of them: see DATE_TAGS. The store keeps the first file's copy,
// so the count is that file's, which is close enough to say what's there.
function dateNoteFindings(dataSet) {
  const dateTags = new Set();
  collectDateTags(dataSet, 0, dateTags);
  if (dateTags.size === 0) return [];
  const count = dateTags.size;
  const saysShifted =
    readText(dataSet, "x00280303").toUpperCase() === "MODIFIED";
  const claim = saysShifted
    ? "This header says they were."
    : "This header doesn't say they were.";
  return [
    {
      id: "header:dates",
      source: "header",
      kind: "risk",
      severity: "note",
      title: "Dates in the header",
      detail: `${count} date ${count === 1 ? "tag" : "tags"}. A de-identified exam keeps them, shifted. ${claim}`,
    },
  ];
}

function riskFinding({ id, severity, title, detail, kind = "risk" }) {
  return { id: `risk:${id}`, source: "image", kind, severity, title, detail };
}

// A UID's parts are whole numbers: "1.1.7" doesn't cover "1.1.77.1".
const startsWithAny = (value, prefixes) =>
  prefixes.some((prefix) => value === prefix || value.startsWith(`${prefix}.`));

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
  if (readText(dataSet, "x00280303").toUpperCase() === "UNMODIFIED") {
    findings.push({
      id: "header:dates-unmodified",
      source: "header",
      kind: "risk",
      severity: "possible",
      title: "Header says dates weren't shifted",
      detail: "Longitudinal Temporal Information Modified is UNMODIFIED.",
    });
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
  return findings;
}

// A screen capture often has text on it. A plain SECONDARY only says the image was
// made after the scan, as a reformat, a map or an ultrasound frame is, so it's a
// note. On TCIA's benchmark set it marks 48 CT, MR, PT and US exams, and curators
// painted text out of none of them.
function secondaryFindings(dataSet) {
  const imageType = readText(dataSet, "x00080008").toUpperCase();
  const sopClass = readText(dataSet, "x00080016");
  const isCapture =
    startsWithAny(sopClass, SECONDARY_CAPTURE_SOPS) ||
    /\b(SCREEN SAVE|SCREENSHOT)\b/.test(imageType);
  if (!isCapture && !/\bSECONDARY\b/.test(imageType)) return [];
  return [
    riskFinding({
      id: isCapture ? "secondary" : "secondary-note",
      severity: isCapture ? "possible" : "note",
      title: "Secondary image",
      detail: isCapture
        ? "Saved or derived images often have text burned in."
        : "Made after the scan, so it may have text added.",
    }),
  ];
}

function sopClassFindings(dataSet) {
  const sopClass = readText(dataSet, "x00080016");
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
    ...dateNoteFindings(dataSet),
    ...declaredAnnotationFindings(dataSet),
    ...imageTypeFindings(dataSet),
    ...secondaryFindings(dataSet),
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
  return DUMP_MARKED_TAGS.has(listedTag(`x${group}${element}`.toLowerCase()));
}

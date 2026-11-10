/**
 * What an IEC Explorer tile says about PHI: the PHI check's own rules, with
 * every reason in the tile's tooltip.
 *
 * Once an exam has been opened and the viewer's check is done, its findings
 * are the answer (phiStore keeps the last 30 exams): text on any slice, a
 * face, the headers, less whatever the curator ruled out.
 *
 * Before that, a tile runs the same rules on what the explorer already has,
 * and leaves out what the curator has ruled out before (phiDecisions):
 * - the exam's details, as the Details panel shows them (scanDetailRows);
 * - its thumbnail file's header, the middle file (scanDicomHeader,
 *   scanNiftiHeader), which also says when a file is a kind that carries
 *   burned-in text, such as a secondary capture or a photograph;
 * - a body part that says it's a head, since a face could be visible, as the
 *   viewer's own header note says (headFromBodyPart). Stacks too: the viewer
 *   only looks for faces in volumes, but a saved 3D rendering can show one;
 * - text on the thumbnail's frame (lib/thumbnailText).
 * A face in a volume whose header doesn't say it's a head, and text on its
 * other slices, are only found once the exam is opened.
 *
 * It never says an exam has no PHI: no flag only means none of these found one.
 */
import { scanDicomHeader } from "@/features/phi/dicomHeaderRules";
import { headFromBodyPart } from "@/features/phi/headZone";
import { scanDetailRows, scanNiftiHeader } from "@/features/phi/nameFieldRules";
import { DECISION, decisionFor } from "@/features/phi/phiDecisions";
import { describeError } from "@/lib/describeError";
import { messages } from "@/lib/messages";
import { strongestSeverity } from "@/lib/thumbnailText";

const SEVERITY_RANK = { likely: 0, possible: 1 };
// Findings kept for this session, by exam. They hold values, so they're kept
// in memory only, as phiStore's are.
const MAX_EXAMS_KEPT = 5000;
// Titles a reason names before it says "and more".
const MAX_TITLES_NAMED = 3;

// The key each route's PHI check files an exam under (beginPhiCheck).
const EXAM_KEY_PREFIX = {
  "dicom-review": "iec",
  mask: "iec",
  "mask-review": "iec-masked",
  nifti: "nifti",
};

const ONE_FRAME_NOTE = "It shows one frame: open the exam to check them all.";
const TEXT_REASONS = {
  likely: `Text that looks like PHI on this thumbnail. ${ONE_FRAME_NOTE}`,
  possible: `Possible PHI: text on this thumbnail. ${ONE_FRAME_NOTE}`,
};

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** The PHI check's key for exam `id` on the route `kind`, or null. */
export function phiExamKey(kind, id) {
  const prefix = EXAM_KEY_PREFIX[kind];
  return prefix ? `${prefix}:${id}` : null;
}

// ————— Findings from before the exam is opened —————

const detailFindings = new Map(); // `${kind}:${id}` -> findings
const fileFindings = new Map(); // `${kind}:${id}` -> findings
let findingsVersion = 0;
const listeners = new Set();

export function subscribeTileFindings(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Changes whenever a tile's details or file header have been checked. */
export function getTileFindingsVersion() {
  return findingsVersion;
}

function keepFindings(map, key, findings) {
  map.delete(key);
  map.set(key, findings);
  if (map.size > MAX_EXAMS_KEPT) map.delete(map.keys().next().value);
  findingsVersion += 1;
  listeners.forEach((listener) => listener());
}

// The rows the PHI rules read, named as each route's Details panel names them
// (transformDetails in the exam components).
function detailRowsOf(kind, id, details) {
  if (kind === "nifti") {
    return {
      "File ID": id,
      "Import File Name": details.import_name,
      "Import File Path": details.import_path,
      "Posda File Path": details.posda_path,
    };
  }
  return {
    IEC: id,
    "Patient ID": details.patient_id,
    "Series Description": details.series_description,
    "Body Part Examined": details.body_part_examined,
    Path: details.path,
    // Mask Review names its download itself, with the exam's number only.
    ...(kind === "mask-review" ? {} : { download_name: details.download_name }),
  };
}

// The rules are pure, but a header can be odd: a check that throws is logged
// and leaves the tile as it was, rather than taking the explorer down.
function keepCheck(map, key, check) {
  try {
    keepFindings(map, key, check());
  } catch (error) {
    console.warn("[tilePhi] a check failed:", describeError(error));
  }
}

/** Check an exam's details with the Details panel's rules. */
export function checkTileDetails(kind, id, details) {
  keepCheck(detailFindings, `${kind}:${id}`, () =>
    scanDetailRows(detailRowsOf(kind, id, details)),
  );
}

/** Check the DICOM header of an exam's thumbnail file. */
export function checkTileDicomHeader(kind, id, dataSet) {
  keepCheck(fileFindings, `${kind}:${id}`, () => scanDicomHeader(dataSet));
}

/** Check the header of a NIfTI file, as niftiThumbnail read it. */
export function checkTileNiftiHeader(id, header) {
  keepCheck(fileFindings, `nifti:${id}`, () => scanNiftiHeader(header));
}

// ————— Reasons —————

// The findings a curator could still act on: none ruled out, notes left out.
function openFindings(examKey, findings) {
  return (findings ?? [])
    .filter((finding) => finding.severity !== "note")
    .map((finding) => ({ finding, decision: decisionFor(examKey, finding) }))
    .filter(({ decision }) => decision !== DECISION.NOT_PHI);
}

function reasonFromFindings(examKey, findings, source) {
  const open = openFindings(examKey, findings);
  if (open.length === 0) return null;
  const isStrong = ({ finding, decision }) =>
    decision === DECISION.PHI || finding.severity === "likely";
  const titles = [...new Set(open.map(({ finding }) => finding.title))];
  const named = titles.slice(0, MAX_TITLES_NAMED).join(", ");
  const more = titles.length > MAX_TITLES_NAMED ? ", and more" : "";
  return {
    severity: open.some(isStrong) ? "likely" : "possible",
    isFace: false,
    isText: false,
    words: `${source}: ${named}${more}.`,
  };
}

function reasonsFromCheck(summary) {
  const reasons = [];
  if (summary?.confirmedCount > 0) {
    reasons.push({
      severity: "likely",
      isFace: false,
      isText: summary.hasText,
      words: `PHI confirmed in the viewer (${plural(summary.confirmedCount, "flag")}).`,
    });
  }
  if (summary?.openCount > 0) {
    const face = summary.hasFace ? ", a face among them" : "";
    reasons.push({
      severity: summary.severity,
      isFace: summary.hasFace,
      isText: summary.hasText,
      words: `${plural(summary.openCount, "PHI flag")} open from the viewer's check${face}.`,
    });
  }
  return reasons;
}

// Until the viewer's face check has run on the exam, its header speaks for it.
function reasonFromBodyPart(bodyPart, summary) {
  if (summary?.faceChecked || headFromBodyPart(bodyPart) !== "head") {
    return null;
  }
  return {
    severity: "possible",
    isFace: true,
    isText: false,
    words: `${messages.phi.face.title}: the header says this is a head exam.`,
  };
}

// Text the curator ruled out on an earlier visit stays ruled out here.
function reasonFromThumbnail(examKey, text) {
  const boxes = (text?.boxes ?? []).filter(
    (box) =>
      decisionFor(examKey, { kind: "burned-in-text", box }) !==
      DECISION.NOT_PHI,
  );
  const severity = strongestSeverity(boxes);
  const words = TEXT_REASONS[severity];
  return words ? { severity, isFace: false, isText: true, words } : null;
}

function reasonsBeforeOpening({ key, examKey, summary, bodyPart, text }) {
  return [
    ...reasonsFromCheck(summary),
    reasonFromBodyPart(bodyPart, summary),
    reasonFromFindings(examKey, detailFindings.get(key), "Details"),
    reasonFromFindings(examKey, fileFindings.get(key), "File header"),
    reasonFromThumbnail(examKey, text),
  ].filter(Boolean);
}

/**
 * A tile's PHI flag, or null when nothing has flagged it.
 *
 * @param {object} sources
 * @param {string} sources.kind the route, as IecExplorerContext has it
 * @param {string} sources.id
 * @param {object | null} sources.summary phiStore's getExamSummary
 * @param {string | null} [sources.bodyPart] the series' Body Part Examined
 * @param {object | null} sources.text thumbnailText's getThumbnailText
 * @returns {{severity: "likely" | "possible", isFace: boolean, isText: boolean,
 *   title: string} | null} `isFace` when a reason is a face, `isText` when one
 *   is text on the image; `title` gives every reason
 */
export function tilePhiFlag({ kind, id, summary, bodyPart, text }) {
  const examKey = phiExamKey(kind, id);
  // Once the viewer's check is done it has seen everything below, with the
  // curator's decisions, so it alone speaks.
  const reasons =
    summary?.phase === "done"
      ? reasonsFromCheck(summary)
      : reasonsBeforeOpening({
          key: `${kind}:${id}`,
          examKey,
          summary,
          bodyPart,
          text,
        });
  if (reasons.length === 0) return null;
  const strongest = reasons.reduce((best, reason) =>
    SEVERITY_RANK[reason.severity] < SEVERITY_RANK[best.severity]
      ? reason
      : best,
  );
  return {
    severity: strongest.severity,
    isFace: reasons.some((reason) => reason.isFace),
    isText: reasons.some((reason) => reason.isText),
    title: reasons.map((reason) => reason.words).join(" "),
  };
}

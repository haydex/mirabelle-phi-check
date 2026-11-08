/**
 * What the curator decided about each flag, kept in this browser so it survives
 * a reload and is there when they come back to an exam.
 *
 * No value is stored as such. A text finding is saved under a fingerprint of its
 * value, and a burned-in text region under its position in the image. The
 * fingerprint isn't secret: a short value such as a birth date or a record number
 * can be found again by trying every candidate, so treat this storage as holding
 * PHI. These stay on this machine; there's no endpoint for them on the server yet.
 */

const STORAGE_KEY = "mirabelle.phi.decisions.v1";
// Exams kept, most recently decided first. The oldest fall off.
const MAX_EXAMS = 2000;
// A region decision carries over to a region overlapping it at least this much.
const MIN_REGION_OVERLAP = 0.5;

export const DECISION = { NOT_PHI: "not-phi", PHI: "phi" };

let store = null;

function emptyStore() {
  return { exams: {}, ignored: {} };
}

function load() {
  if (store) return store;
  store = emptyStore();
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (saved?.exams && saved?.ignored) store = saved;
  } catch (error) {
    console.warn("[phiDecisions] couldn't read saved decisions:", error?.name);
  }
  return store;
}

function dropOldestExams(exams) {
  const keys = Object.keys(exams);
  if (keys.length <= MAX_EXAMS) return;
  keys
    .sort((a, b) => (exams[a].at ?? 0) - (exams[b].at ?? 0))
    .slice(0, keys.length - MAX_EXAMS)
    .forEach((key) => delete exams[key]);
}

function save() {
  try {
    dropOldestExams(store.exams);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch (error) {
    console.warn("[phiDecisions] couldn't save decisions:", error?.name);
  }
}

function examRecord(examKey) {
  const { exams } = load();
  if (!exams[examKey]) exams[examKey] = { at: 0, byId: {}, regions: [] };
  exams[examKey].at = Date.now();
  return exams[examKey];
}

// How much of `box` the region covers. Against the box and not the smaller of the
// two: a small region dismissed once mustn't dismiss a new, larger label around it.
function coveredShare(box, region) {
  const width =
    Math.min(box.x + box.width, region.x + region.width) -
    Math.max(box.x, region.x);
  const height =
    Math.min(box.y + box.height, region.y + region.height) -
    Math.max(box.y, region.y);
  if (width <= 0 || height <= 0) return 0;
  return (width * height) / (box.width * box.height);
}

const plainBox = ({ x, y, width, height }) => ({ x, y, width, height });

/**
 * What the curator decided about `finding` on this exam, if anything.
 *
 * @param {string} examKey
 * @param {object} finding
 * @returns {string | undefined} a DECISION
 */
export function decisionFor(examKey, finding) {
  const { exams, ignored } = load();
  if (ignored[finding.id]) return DECISION.NOT_PHI;
  const exam = exams[examKey];
  if (!exam) return undefined;
  if (finding.kind === "burned-in-text") {
    return exam.regions.find(
      (region) => coveredShare(finding.box, region.box) >= MIN_REGION_OVERLAP,
    )?.decision;
  }
  return exam.byId[finding.id];
}

/**
 * Whether `finding` was dismissed on every exam by "Ignore everywhere".
 *
 * @param {object} finding
 * @returns {boolean}
 */
export function isIgnoredEverywhere(finding) {
  return Boolean(load().ignored[finding.id]);
}

/**
 * Record a decision, or clear it with `decision` undefined.
 *
 * @param {string} examKey
 * @param {object} finding
 * @param {string} [decision] a DECISION
 */
export function setDecision(examKey, finding, decision) {
  const exam = examRecord(examKey);
  if (finding.kind === "burned-in-text") {
    exam.regions = exam.regions.filter(
      (region) => coveredShare(finding.box, region.box) < MIN_REGION_OVERLAP,
    );
    if (decision) {
      exam.regions.push({ box: plainBox(finding.box), decision });
    }
  } else if (decision) {
    exam.byId[finding.id] = decision;
  } else {
    delete exam.byId[finding.id];
  }
  save();
}

/**
 * Dismiss this exact value of this tag on every exam, or stop dismissing it.
 *
 * @param {object} finding
 * @param {boolean} ignored
 */
export function setIgnoredEverywhere(finding, ignored) {
  const state = load();
  if (ignored) state.ignored[finding.id] = Date.now();
  else delete state.ignored[finding.id];
  save();
}

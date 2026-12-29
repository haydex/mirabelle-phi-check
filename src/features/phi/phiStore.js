/**
 * What the PHI scan has found on the exam on screen, for every part of the app
 * that shows it: the header chip, the panel, the marks on the image, the slice
 * scrollbar, the thumbnails and the details rows.
 *
 * It lives outside Redux on purpose. A finding can hold a patient's name, and
 * this way it can't end up in the Redux DevTools or a state dump. It's held in
 * memory only, for the life of the tab; see phiDecisions for what's saved.
 *
 * React reads it through usePhiSnapshot, or through usePhiReading where only a
 * count or a percentage of it shows; the viewport marks, which are plain DOM,
 * call subscribe and getPhiSnapshot directly.
 */

import { useRef, useSyncExternalStore } from "react";

import { messages } from "@/lib/messages";

import {
  DECISION,
  decisionFor,
  isIgnoredEverywhere,
  setDecision,
  setIgnoredEverywhere,
} from "./phiDecisions";
import { volumeCoordsOf } from "./phiMarkGeometry";
import { isCheckRunning } from "./phiStatus";
import {
  isUnreadableLookAlike,
  isUnreadSoftText,
  textFindings,
  withRestLumped,
} from "./textRegions";

// Exams kept for a quick return, oldest dropped. The only pixels they hold are
// the crops of the 3D check's hits, from the flattened views and the 3D pane.
const MAX_EXAMS_KEPT = 30;
// How often a scan in progress redraws everything.
const EMIT_INTERVAL_MS = 200;

const SEVERITY_RANK = { likely: 0, possible: 1, note: 2 };
const SOURCE_ORDER = ["image", "view3d", "header", "name"];
const VIEW3D_KEYS = ["front", "side", "top"];

const MARKS_STORAGE_KEY = "mirabelle.phi.marksVisible";
const EVERYDAY_LABELS_STORAGE_KEY = "mirabelle.phi.everydayTextLabeled";
// A flattened view's hit this far inside a text region is that region again.
const MIN_SAME_PLACE_OVERLAP = 0.5;

const exams = new Map();
const listeners = new Set();
let activeKey = null;
let selectedId = null;
// Bumped by every selection, so choosing the same flag again moves the view back.
let selectionNonce = 0;
let marksVisible = readMarksVisible();
// Whether text read as a marker or caption gets its "Non-PHI text" label on the
// image, the auto-mask mode included. On unless the curator turned it off.
let everydayTextLabeled = readEverydayTextLabeled();
// While a safe screenshot is open the marks black out what's under them, so they
// stay on, and what's been ruled out counts too. See features/safe-screenshot.
let blackingOut = false;
// Set while the Mask page is in its auto-mask mode: turns the flags into mask
// boxes, which the marks then draw in place of the flags. See features/auto-mask.
let maskBoxSource = null;
// Set while the Mask page is in its Single mode: no flag is marked on the image,
// not as an outline and not as a Non-PHI text label. A safe screenshot still
// blacks every flag out.
let flagMarksOff = false;
let emitTimer = null;
let lastEmitAt = -Infinity;
let view3dRequest = { key: null, nonce: 0 };

const EMPTY_SNAPSHOT = Object.freeze({
  active: false,
  examKey: null,
  phase: "idle",
  scanned: 0,
  total: 0,
  hidden: 0,
  scanFailed: false,
  findings: [],
  groups: [],
  openCount: 0,
  decidedCount: 0,
  confirmedCount: 0,
  ignoredCount: 0,
  checkableCount: 0,
  failedCount: 0,
  view3d: null,
  view3dRequest: { key: null, nonce: 0 },
  sliceFlags: new Map(),
  selectedId: null,
  selectionNonce: 0,
  marksVisible: true,
  everydayTextLabeled: true,
  sliceOfImage: new Map(),
  imageIds: [],
  imageSize: null,
  maskBoxes: null,
  flagMarksOff: false,
});

let snapshot = EMPTY_SNAPSHOT;

function readMarksVisible() {
  try {
    return localStorage.getItem(MARKS_STORAGE_KEY) !== "false";
  } catch (error) {
    console.warn("[phiStore] couldn't read the marks preference", error);
    return true;
  }
}

function saveMarksVisible() {
  try {
    localStorage.setItem(MARKS_STORAGE_KEY, String(marksVisible));
  } catch (error) {
    console.warn("[phiStore] couldn't save the marks preference", error);
  }
}

function readEverydayTextLabeled() {
  try {
    return localStorage.getItem(EVERYDAY_LABELS_STORAGE_KEY) !== "false";
  } catch (error) {
    console.warn(
      "[phiStore] couldn't read the Non-PHI label preference",
      error,
    );
    return true;
  }
}

function saveEverydayTextLabeled() {
  try {
    localStorage.setItem(
      EVERYDAY_LABELS_STORAGE_KEY,
      String(everydayTextLabeled),
    );
  } catch (error) {
    console.warn(
      "[phiStore] couldn't save the Non-PHI label preference",
      error,
    );
  }
}

function createExam(key) {
  return {
    key,
    imageIds: [],
    sliceOfImage: new Map(),
    hidden: 0,
    isVolume: false,
    volumeId: null,
    imageSize: null,
    // How far this visit's load has got, which is what the check says it's doing.
    framesKnown: false,
    rowsRead: false,
    loadFailed: false,
    // Per slice image: the boxes the detector found. Present once it's scanned.
    boxesByImage: new Map(),
    // What the detector turned down, for black-outs only.
    weakerBoxesByImage: new Map(),
    // What reading each text region said it is, by its reading key: "everyday"
    // or "other". Never the text itself.
    textKinds: new Map(),
    headerFindings: new Map(),
    scannedFiles: new Set(),
    rowFindings: [],
    faceFinding: null,
    faceChecked: false,
    scanFailed: false,
    failedImages: new Set(),
    // What the 3D check found: from the flattened views, then what's on screen.
    projectionFindings: [],
    projectionsChecked: false,
    viewFindings: new Map(),
    viewCheck: "idle",
  };
}

function examFor(key) {
  let exam = exams.get(key);
  if (exam) {
    exams.delete(key);
  } else {
    exam = createExam(key);
  }
  exams.set(key, exam);
  if (exams.size > MAX_EXAMS_KEPT) {
    exams.delete(exams.keys().next().value);
  }
  return exam;
}

function bySeverityThenTitle(a, b) {
  return (
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
    a.title.localeCompare(b.title)
  );
}

function scannedSlices(exam) {
  const slices = [];
  exam.boxesByImage.forEach((boxes, imageId) => {
    const sliceIndex = exam.sliceOfImage.get(imageId);
    if (boxes.length > 0 && sliceIndex !== undefined) {
      slices.push({ imageId, sliceIndex, boxes });
    }
  });
  return slices;
}

function voxelOverlap(a, b) {
  const shared = (axis) =>
    Math.min(a[axis].max, b[axis].max) - Math.max(a[axis].min, b[axis].min) + 1;
  const size = (box, axis) => box[axis].max - box[axis].min + 1;
  const sharedVolume = ["i", "j", "k"].reduce(
    (volume, axis) => volume * Math.max(shared(axis), 0),
    1,
  );
  const volumeOf = (box) =>
    ["i", "j", "k"].reduce((volume, axis) => volume * size(box, axis), 1);
  return sharedVolume / Math.min(volumeOf(a), volumeOf(b));
}

// Text burned into the slices also shows on the flattened views. It's already a
// flag, and one thing shouldn't be two flags.
function projectionsNotInSlices(exam, textRegions) {
  return exam.projectionFindings.filter(
    ({ kind, voxelBox }) =>
      // Objects on the patient aren't text, so text inside their box hides nothing.
      kind === "object" ||
      !textRegions.some(
        (region) =>
          voxelOverlap(voxelBox, volumeCoordsOf(region)) >=
          MIN_SAME_PLACE_OVERLAP,
      ),
  );
}

// The details panel shows some header values too. One value is one thing to
// check, so the row stands for both: it's there first, so its decision keeps.
function headerFindingsNotInRows(exam) {
  const rowValues = new Set(exam.rowFindings.map(({ value }) => value));
  return [...exam.headerFindings.values()].filter(
    ({ value }) => !rowValues.has(value),
  );
}

// Text that reads as a marker or caption is shown as such, not as a flag: it
// names nobody, so it isn't one to check.
function withTextKind(finding, kind) {
  if (kind !== "everyday") return finding;
  const { everydayText } = messages.phi;
  return {
    ...finding,
    severity: "note",
    isEverydayText: true,
    title: everydayText.title,
    detail: `${everydayText.detail} · ${finding.detail}`,
  };
}

// The text regions the reader hasn't turned down, each as what it read them to
// be. Only then are those past a list's length put in one row, so that row
// never holds a look-alike the reader has already dropped.
// What only a soft-lettering look found stays out of the list until it's been
// read, so the scanner can't find it there: it's kept on the exam for the scanner
// to read (`textToRead` in the snapshot).
function textRegionFindings(exam, sliceTotal) {
  const kindOf = (finding) => exam.textKinds.get(finding.readingKey);
  const regions = textFindings(scannedSlices(exam), exam.imageSize, sliceTotal);
  exam.softTextToRead = regions.filter(
    (finding) =>
      finding.softRadius !== undefined && kindOf(finding) === undefined,
  );
  const standing = regions
    .filter(
      (finding) =>
        !isUnreadableLookAlike(finding, kindOf(finding), sliceTotal) &&
        !isUnreadSoftText(finding, kindOf(finding)),
    )
    .map((finding) => withTextKind(finding, kindOf(finding)));
  return withRestLumped(standing, sliceTotal);
}

function allFindings(exam) {
  const sliceTotal = exam.imageIds.length;
  const textRegions = textRegionFindings(exam, sliceTotal);
  const findings = [
    ...textRegions,
    ...projectionsNotInSlices(exam, textRegions),
    ...exam.viewFindings.values(),
    ...headerFindingsNotInRows(exam),
    ...exam.rowFindings,
  ];
  if (exam.faceFinding) findings.push(exam.faceFinding);
  return findings.map((finding) => ({
    ...finding,
    decision: decisionFor(exam.key, finding),
    ignored: isIgnoredEverywhere(finding),
  }));
}

function groupFindings(findings) {
  return SOURCE_ORDER.map((source) => ({
    source,
    title: messages.phi.groups[source],
    items: findings.filter((finding) => finding.source === source),
  })).filter((group) => group.items.length > 0);
}

// Each slice's strongest flag that the curator hasn't ruled out.
function flagsBySlice(findings) {
  const flags = new Map();
  for (const finding of findings) {
    if (finding.decision === DECISION.NOT_PHI || !finding.sliceIndices)
      continue;
    for (const slice of finding.sliceIndices) {
      const current = flags.get(slice);
      if (
        !current ||
        SEVERITY_RANK[finding.severity] < SEVERITY_RANK[current]
      ) {
        flags.set(slice, finding.severity);
      }
    }
  }
  return flags;
}

// A slice that failed to load won't arrive, so nothing waits for it. The panel
// says how many there were.
function examPhase(exam) {
  if (exam.loadFailed) return "failed";
  // Once the details are in, what's left to come is the images, or their list.
  if (!exam.framesKnown) return exam.rowsRead ? "waiting" : "reading";
  if (exam.imageIds.length === 0) return exam.rowsRead ? "empty" : "reading";
  const settled = exam.imageIds.filter(
    (id) => exam.boxesByImage.has(id) || exam.failedImages.has(id),
  );
  if (settled.length < exam.imageIds.length) {
    const anyScanned = exam.imageIds.some((id) => exam.boxesByImage.has(id));
    return anyScanned ? "scanning" : "waiting";
  }
  if (exam.isVolume && !(exam.faceChecked && exam.projectionsChecked)) {
    return "scanning";
  }
  // The slices of a return visit can be done before its details are in, and those
  // can still hold a flag.
  return exam.rowsRead ? "done" : "reading";
}

function view3dState(exam, findings) {
  if (!exam.isVolume) return null;
  const openOnView = (key) =>
    findings.some(
      (finding) =>
        finding.kind === "projection-text" &&
        finding.view === key &&
        finding.decision !== DECISION.NOT_PHI,
    );
  // Until this load says which volume it shows, a Decimate change may be about to
  // replace the one these views were checked on.
  const stateOf = (key) => {
    if (!exam.framesKnown || !exam.projectionsChecked) return "pending";
    return openOnView(key) ? "flagged" : "clear";
  };
  return {
    views: VIEW3D_KEYS.map((key) => ({ key, state: stateOf(key) })),
    screen: exam.framesKnown ? exam.viewCheck : "idle",
  };
}

// Everything the detector found or weighed, slice by slice, including what the
// series rules dropped from the flags or left out of a shared row. A needless black
// box costs little; a missed name can't be taken back.
function allBoxesBySlice(exam) {
  const bySlice = new Map();
  exam.boxesByImage.forEach((boxes, imageId) => {
    const slice = exam.sliceOfImage.get(imageId);
    const weaker = exam.weakerBoxesByImage.get(imageId) ?? [];
    if (slice !== undefined && boxes.length + weaker.length > 0) {
      bySlice.set(slice, [...boxes, ...weaker]);
    }
  });
  return bySlice;
}

function withMaskBoxes(built) {
  if (!maskBoxSource || !built.active) return built;
  const maskBoxes = maskBoxSource(built.findings, {
    imageSize: built.imageSize,
    sliceCount: built.total,
    scanning: isCheckRunning(built),
  });
  return { ...built, maskBoxes };
}

function buildSnapshot() {
  const exam = activeKey ? exams.get(activeKey) : null;
  if (!exam) {
    return {
      ...EMPTY_SNAPSHOT,
      marksVisible: marksVisible || blackingOut,
      everydayTextLabeled,
    };
  }
  const findings = allFindings(exam).sort(bySeverityThenTitle);
  const checkable = findings.filter((finding) => finding.severity !== "note");
  const open = checkable.filter((finding) => !finding.decision);
  return withMaskBoxes({
    active: true,
    examKey: exam.key,
    phase: examPhase(exam),
    scanned: exam.imageIds.filter((id) => exam.boxesByImage.has(id)).length,
    total: exam.imageIds.length,
    hidden: exam.hidden,
    scanFailed: exam.scanFailed,
    findings,
    textToRead: exam.softTextToRead ?? [],
    groups: groupFindings(findings),
    openCount: open.length,
    decidedCount: checkable.length - open.length,
    confirmedCount: checkable.filter((f) => f.decision === DECISION.PHI).length,
    ignoredCount: checkable.filter((f) => f.ignored).length,
    checkableCount: checkable.length,
    failedCount: exam.imageIds.filter((id) => exam.failedImages.has(id)).length,
    view3d: view3dState(exam, findings),
    view3dRequest,
    sliceFlags: flagsBySlice(findings),
    selectedId,
    selectionNonce,
    marksVisible: marksVisible || blackingOut,
    everydayTextLabeled,
    blackingOut,
    allBoxes: blackingOut ? allBoxesBySlice(exam) : null,
    sliceOfImage: exam.sliceOfImage,
    imageIds: exam.imageIds,
    imageSize: exam.imageSize,
    maskBoxes: null,
    flagMarksOff,
  });
}

function emitNow() {
  clearTimeout(emitTimer);
  emitTimer = null;
  lastEmitAt = performance.now();
  snapshot = buildSnapshot();
  listeners.forEach((listener) => listener());
}

// Scan results come in fast; everything downstream redraws a few times a second
// at most. After a quiet spell, a change shows straight away.
function emitSoon() {
  if (emitTimer !== null) return;
  const sinceLastEmit = performance.now() - lastEmitAt;
  emitTimer = setTimeout(
    emitNow,
    Math.max(EMIT_INTERVAL_MS - sinceLastEmit, 0),
  );
}

/** @param {() => void} listener @returns {() => void} unsubscribes */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPhiSnapshot() {
  return snapshot;
}

/** The scan's current state, re-rendering the caller as it changes. */
export function usePhiSnapshot() {
  return useSyncExternalStore(subscribe, getPhiSnapshot);
}

/**
 * One reading of the scan's state, re-rendering the caller only when the
 * reading changes. The snapshot is new with every slice scanned, several
 * times a second while an exam loads: what shows a count or a percentage of
 * it (a rail's icon, a button's number) was drawn again each time, and
 * everything under it, for a number that hadn't moved.
 *
 * @template Reading
 * @param {(snapshot: object) => Reading} read what the caller shows of it
 * @param {(a: Reading, b: Reading) => boolean} isSame whether two readings
 *   show the same
 * @returns {Reading}
 */
export function usePhiReading(read, isSame) {
  const kept = useRef(null);
  const getReading = () => {
    const reading = read(snapshot);
    if (kept.current && isSame(kept.current.reading, reading)) {
      return kept.current.reading;
    }
    kept.current = { reading };
    return reading;
  };
  return useSyncExternalStore(subscribe, getReading);
}

/** Make sure `key` has a record, for a scan that starts before the exam opens. */
export function ensureExam(key) {
  if (!exams.has(key)) examFor(key);
}

/**
 * A route has started loading `key`. What an earlier visit found stays, but until
 * this load says which frames it shows, the check can't call itself finished.
 */
export function startExamLoad(key) {
  ensureExam(key);
  const exam = exams.get(key);
  exam.framesKnown = false;
  exam.rowsRead = false;
  exam.loadFailed = false;
  emitSoon();
}

/** Say whether the load failed, so the check doesn't go on waiting for it. */
export function setExamLoadFailed(key, failed) {
  const exam = exams.get(key);
  if (!exam || exam.loadFailed === failed) return;
  exam.loadFailed = failed;
  emitSoon();
}

/** Make `key` the exam on screen. A return visit keeps what was found. */
export function openExam(key) {
  examFor(key);
  activeKey = key;
  selectedId = null;
  emitNow();
}

/** The exam has left the screen. */
export function closeExam(key) {
  if (activeKey !== key) return;
  activeKey = null;
  selectedId = null;
  emitNow();
}

/**
 * Say which slices the exam shows, in order, and how many Decimate has hidden.
 *
 * @param {string} key
 * @param {{imageIds: string[], hidden?: number, isVolume?: boolean}} frames
 */
export function setExamFrames(
  key,
  { imageIds, hidden = 0, isVolume = false, volumeId = null },
) {
  const exam = exams.get(key);
  if (!exam) return;
  // Decimate makes a new volume, and what was found in the old one sits at voxels
  // that don't mean the same place in this one.
  if (exam.volumeId !== volumeId) {
    exam.volumeId = volumeId;
    exam.faceFinding = null;
    exam.faceChecked = false;
    exam.projectionFindings = [];
    exam.projectionsChecked = false;
    exam.viewFindings = new Map();
    exam.viewCheck = "idle";
  }
  exam.framesKnown = true;
  exam.imageIds = imageIds;
  exam.sliceOfImage = new Map(imageIds.map((id, index) => [id, index]));
  exam.hidden = hidden;
  exam.isVolume = isVolume;
  emitSoon();
}

/** A slice that won't be scanned: it failed to load, or couldn't be read. */
export function markSliceFailed(key, imageId) {
  const exam = exams.get(key);
  if (!exam || exam.failedImages.has(imageId)) return;
  exam.failedImages.add(imageId);
  emitSoon();
}

/** A new load gets to try the failed slices again. */
/** A slice that failed has arrived after all, and can be scanned. */
export function unmarkSliceFailed(key, imageId) {
  const exam = exams.get(key);
  if (exam?.failedImages.delete(imageId)) emitSoon();
}

export function isSliceFailed(key, imageId) {
  return Boolean(exams.get(key)?.failedImages.has(imageId));
}

/** Record what the flattened views showed, and that they've been checked. */
export function setProjectionFindings(key, findings, volumeId) {
  const exam = exams.get(key);
  // Decimate may have replaced the volume while this one's check was under way.
  if (!exam || exam.volumeId !== volumeId) return;
  exam.projectionFindings = findings;
  exam.projectionsChecked = true;
  emitSoon();
}

export function areProjectionsChecked(key) {
  return Boolean(exams.get(key)?.projectionsChecked);
}

/**
 * Say how the check of what's on the 3D pane is going.
 *
 * @param {string} key
 * @param {"checking" | "clear" | "flagged"} state
 */
export function setViewCheck(key, state) {
  const exam = exams.get(key);
  if (!exam || exam.viewCheck === state) return;
  exam.viewCheck = state;
  emitSoon();
}

/** Keep the strongest hit from each side the 3D view was seen from. */
export function addViewFinding(key, finding) {
  const exam = exams.get(key);
  if (!exam) return;
  const existing = exam.viewFindings.get(finding.id);
  if (existing && existing.score >= finding.score) return;
  exam.viewFindings.set(finding.id, finding);
  emitSoon();
}

/** Turn the 3D pane to look from the front, the side or the top. */
export function requestView3d(viewKey) {
  view3dRequest = { key: viewKey, nonce: view3dRequest.nonce + 1 };
  emitNow();
}

/** Record one slice's detector result. */
export function addTextResult(key, imageId, boxes, weakerBoxes = []) {
  const exam = exams.get(key);
  if (!exam) return;
  exam.boxesByImage.set(imageId, boxes);
  exam.weakerBoxesByImage.set(imageId, weakerBoxes);
  // The first slice read is what says the pixel scan has begun, so it doesn't
  // wait for the next redraw.
  if (snapshot.examKey === key && snapshot.phase === "waiting") emitNow();
  else emitSoon();
}

/**
 * Say what reading a text region found it to be.
 *
 * @param {string} key
 * @param {string} readingKey the region's `readingKey`: the box that was read
 * @param {"everyday" | "other" | "unreadable"} kind
 */
export function setTextKind(key, readingKey, kind) {
  const exam = exams.get(key);
  if (!exam || exam.textKinds.get(readingKey) === kind) return;
  exam.textKinds.set(readingKey, kind);
  emitSoon();
}

/** Record the exam's image size, once any slice is in. */
export function setImageSize(key, size) {
  const exam = exams.get(key);
  if (exam && !exam.imageSize) exam.imageSize = size;
}

export function isSliceScanned(key, imageId) {
  return Boolean(exams.get(key)?.boxesByImage.has(imageId));
}

export function isFileScanned(key, url) {
  return Boolean(exams.get(key)?.scannedFiles.has(url));
}

/** Add one file's header findings. The same tag and value are merged. */
export function addHeaderFindings(key, url, findings) {
  const exam = exams.get(key);
  if (!exam) return;
  exam.scannedFiles.add(url);
  let changed = false;
  for (const finding of findings) {
    const existing = exam.headerFindings.get(finding.id);
    if (existing) {
      existing.fileCount += 1;
    } else {
      exam.headerFindings.set(finding.id, { ...finding, fileCount: 1 });
      changed = true;
    }
  }
  if (changed) emitSoon();
}

/**
 * Replace the findings from the details rows.
 *
 * @param {string} key
 * @param {object[]} findings
 * @param {boolean} rowsRead false until the exam's details are in
 */
export function setRowFindings(key, findings, rowsRead) {
  const exam = exams.get(key);
  if (!exam) return;
  const ids = (list) => list.map((finding) => finding.id).join("|");
  if (exam.rowsRead === rowsRead && ids(exam.rowFindings) === ids(findings)) {
    return;
  }
  exam.rowFindings = findings;
  exam.rowsRead = rowsRead;
  emitSoon();
}

/** Record the outcome of looking for a face, with `finding` null if none. */
export function setFaceResult(key, finding) {
  const exam = exams.get(key);
  if (!exam) return;
  exam.faceFinding = finding;
  exam.faceChecked = true;
  emitSoon();
}

export function isFaceChecked(key) {
  return Boolean(exams.get(key)?.faceChecked);
}

const TEXT_FINDING_KINDS = new Set([
  "burned-in-text",
  "projection-text",
  "screen-text",
]);

// What getExamSummary has worked out since the last snapshot, by exam.
let summaries = new Map();
let summariesOfSnapshot = null;

/**
 * What the check has found on exam `key`, in short, for a list of exams such
 * as the IEC Explorer's tiles; null if it has no record of the exam. It counts
 * the flags a curator can act on, as the header chip does.
 *
 * @param {string} key
 * @returns {{phase: string, openCount: number, confirmedCount: number,
 *   severity: "likely" | "possible" | null, hasFace: boolean,
 *   hasText: boolean, faceChecked: boolean} | null} `severity` is the strongest
 *   open flag's, `hasFace` whether an open flag is a face, `hasText` whether
 *   text on the image is flagged and not ruled out, and `faceChecked` whether
 *   the face check has run (volumes only)
 */
export function getExamSummary(key) {
  const exam = exams.get(key);
  if (!exam) return null;
  if (summariesOfSnapshot !== snapshot) {
    summaries = new Map();
    summariesOfSnapshot = snapshot;
  }
  if (!summaries.has(key)) summaries.set(key, summarizeExam(exam));
  return summaries.get(key);
}

/**
 * Where the check's flags on exam `key` lie, for drawing them away from the
 * viewer (the Explorer's preview): each flag the curator hasn't ruled out
 * that has a place on the image, as a box in image pixels over a run of its
 * slice images, named by imageId so any copy of the exam can place it. Null
 * if the check has no record of the exam's images.
 *
 * @param {string} key
 * @returns {{id: string, kind: string, severity: string, title: string,
 *   decision: string | null, firstImageId: string, lastImageId: string,
 *   box: {x: number, y: number, width: number, height: number}}[] | null}
 */
export function getExamFlagPlaces(key) {
  const exam = exams.get(key);
  if (!exam?.imageIds.length) return null;
  const last = exam.imageIds.length - 1;
  const imageAt = (slice) =>
    exam.imageIds[Math.max(0, Math.min(Math.round(slice), last))];
  return allFindings(exam)
    .filter(
      (finding) =>
        finding.severity !== "note" &&
        finding.decision !== DECISION.NOT_PHI &&
        (finding.voxelBox || (finding.box && finding.sliceIndices?.length)),
    )
    .map((finding) => {
      const { i, j, k } = volumeCoordsOf(finding);
      return {
        id: finding.id,
        kind: finding.kind,
        severity: finding.severity,
        title: finding.title,
        decision: finding.decision ?? null,
        firstImageId: imageAt(k.min),
        lastImageId: imageAt(k.max),
        box: {
          x: i.min,
          y: j.min,
          width: i.max - i.min + 1,
          height: j.max - j.min + 1,
        },
      };
    });
}

// Text seen on a slice, a flattened view or the 3D pane, open or confirmed.
const isTextNotRuledOut = (finding) =>
  TEXT_FINDING_KINDS.has(finding.kind) && finding.decision !== DECISION.NOT_PHI;

function summarizeExam(exam) {
  const checkable = allFindings(exam).filter(
    (finding) => finding.severity !== "note",
  );
  const open = checkable
    .filter((finding) => !finding.decision)
    .sort(bySeverityThenTitle);
  return {
    phase: examPhase(exam),
    openCount: open.length,
    confirmedCount: checkable.filter(
      (finding) => finding.decision === DECISION.PHI,
    ).length,
    severity: open[0]?.severity ?? null,
    hasFace: open.some(
      (finding) => finding.kind === "face" || finding.kind === "face-note",
    ),
    hasText: checkable.some(isTextNotRuledOut),
    faceChecked: exam.faceChecked,
  };
}

/** The pixel scan can't run here: say so rather than imply the slices are clean. */
export function markScanFailed(key) {
  const exam = exams.get(key);
  if (!exam || exam.scanFailed) return;
  exam.scanFailed = true;
  emitSoon();
}

/** Choose a flag, moving the view to it if it has a place on the image. */
export function selectFinding(id) {
  selectedId = id;
  selectionNonce += 1;
  emitNow();
}

/** Choose a flag or mask box that's already in view, so the view stays put. */
export function selectFindingInPlace(id) {
  selectedId = id;
  emitNow();
}

function checkableFindings() {
  return snapshot.findings.filter((finding) => finding.severity !== "note");
}

function panelOrder(findings) {
  return snapshot.groups.flatMap((group) =>
    group.items.filter((item) => findings.includes(item)),
  );
}

/**
 * Move to the next or previous flag still to be checked, or through all of them
 * when none is left.
 *
 * @param {1 | -1} step
 */
export function selectAdjacentFinding(step) {
  const checkable = panelOrder(checkableFindings());
  const open = checkable.filter((finding) => !finding.decision);
  const pool = open.length > 0 ? open : checkable;
  if (pool.length === 0) return;
  const everything = panelOrder(snapshot.findings);
  const from = everything.findIndex((finding) => finding.id === selectedId);
  const position = (finding) => everything.indexOf(finding);
  const ahead =
    step > 0
      ? pool.find((finding) => position(finding) > from)
      : [...pool]
          .reverse()
          .find((finding) => from < 0 || position(finding) < from);
  const next = ahead ?? (step > 0 ? pool[0] : pool[pool.length - 1]);
  selectFinding(next.id);
}

function findingById(id) {
  return snapshot.findings.find((finding) => finding.id === id);
}

/**
 * Decide a flag, or take the decision back if it's already that. After a new
 * decision the next open flag is selected, so a curator can keep going from the
 * keyboard.
 *
 * @param {string} id
 * @param {string} decision a DECISION
 * @param {{advance?: boolean}} [options] `advance: false` leaves the view where
 *   it is, for a decision made on the image itself
 */
export function decideFinding(id, decision, { advance = true } = {}) {
  const finding = findingById(id);
  if (!finding || !snapshot.examKey || finding.severity === "note") return;
  const undoing = finding.decision === decision;
  setDecision(snapshot.examKey, finding, undoing ? undefined : decision);
  // Any decision on it overrides having ignored it: an ignored value counts as not
  // PHI, so "PHI" wouldn't show otherwise.
  if (finding.ignored) setIgnoredEverywhere(finding, false);
  snapshot = buildSnapshot();
  if (!advance) {
    emitNow();
  } else if (undoing) {
    selectFinding(id);
  } else if (snapshot.openCount > 0) {
    selectedId = id;
    selectAdjacentFinding(1);
  } else {
    selectedId = null;
    emitNow();
  }
}

/** Decide the selected flag, for the keyboard. */
export function decideSelected(decision) {
  if (snapshot.selectedId) decideFinding(snapshot.selectedId, decision);
}

/**
 * Dismiss this exact value on every exam, for a value that's fine in this
 * collection (a de-identified site name, say).
 *
 * @param {string} id
 */
export function ignoreEverywhere(id) {
  const finding = findingById(id);
  if (!finding?.ignorable) return;
  setIgnoredEverywhere(finding, true);
  snapshot = buildSnapshot();
  if (snapshot.openCount > 0) {
    selectedId = id;
    selectAdjacentFinding(1);
  } else {
    selectedId = null;
    emitNow();
  }
}

/** Show or hide the marks on the image. */
export function setMarksVisible(visible) {
  marksVisible = visible;
  saveMarksVisible();
  emitNow();
}

export function toggleMarks() {
  setMarksVisible(!marksVisible);
}

/** Label text read as a marker or caption "Non-PHI text" on the image, or not. */
export function setEverydayTextLabeled(labeled) {
  everydayTextLabeled = labeled;
  saveEverydayTextLabeled();
  emitNow();
}

/** Make the marks cover everything that's been flagged, whatever's been decided. */
export function setBlackingOut(on) {
  blackingOut = on;
  emitNow();
}

/**
 * Start or stop drawing mask boxes in place of the flags.
 *
 * @param {((findings: object[], frame: object) => object[]) | null} source
 */
export function setMaskBoxSource(source) {
  maskBoxSource = source;
  emitNow();
}

/**
 * Keep every flag's mark off the image, or draw them again.
 *
 * @param {boolean} off
 */
export function setFlagMarksOff(off) {
  flagMarksOff = off;
  emitNow();
}

/**
 * Work out the mask boxes again, after an edit to them. The flags haven't changed,
 * so they aren't worked out again, which a box being dragged relies on.
 */
export function refreshMaskBoxes() {
  snapshot = withMaskBoxes(snapshot);
  listeners.forEach((listener) => listener());
}

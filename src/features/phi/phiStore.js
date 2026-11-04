/**
 * What the PHI scan has found on the exam on screen, for every part of the app
 * that shows it: the header chip, the panel, the marks on the image, the slice
 * scrollbar, the thumbnails and the details rows.
 *
 * It lives outside Redux on purpose. A finding can hold a patient's name, and
 * this way it can't end up in the Redux DevTools or a state dump. It's held in
 * memory only, for the life of the tab; see phiDecisions for what's saved.
 *
 * React reads it through usePhiSnapshot; the viewport marks, which are plain DOM,
 * call subscribe and getPhiSnapshot directly.
 */

import { useSyncExternalStore } from "react";

import { messages } from "@/lib/messages";

import {
  DECISION,
  decisionFor,
  isIgnoredEverywhere,
  setDecision,
  setIgnoredEverywhere,
} from "./phiDecisions";
import { volumeCoordsOf } from "./phiMarkGeometry";
import { textFindings } from "./textRegions";

// Exams kept for a quick return, oldest dropped. They hold no pixels.
const MAX_EXAMS_KEPT = 30;
// How often a scan in progress redraws everything.
const EMIT_INTERVAL_MS = 200;

const SEVERITY_RANK = { likely: 0, possible: 1, note: 2 };
const SOURCE_ORDER = ["image", "view3d", "header", "name"];
const VIEW3D_KEYS = ["front", "side", "top"];

const MARKS_STORAGE_KEY = "mirabelle.phi.marksVisible";
// A flattened view's hit this far inside a text region is that region again.
const MIN_SAME_PLACE_OVERLAP = 0.5;

const exams = new Map();
const listeners = new Set();
let activeKey = null;
let selectedId = null;
// Bumped by every selection, so choosing the same flag again moves the view back.
let selectionNonce = 0;
let marksVisible = readMarksVisible();
let emitTimer = null;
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
  sliceOfImage: new Map(),
  imageIds: [],
  imageSize: null,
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

function createExam(key) {
  return {
    key,
    imageIds: [],
    sliceOfImage: new Map(),
    hidden: 0,
    isVolume: false,
    imageSize: null,
    // Per slice image: the boxes the detector found. Present once it's scanned.
    boxesByImage: new Map(),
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
    ({ voxelBox }) =>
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

function allFindings(exam) {
  const textRegions = textFindings(
    scannedSlices(exam),
    exam.imageSize,
    exam.imageIds.length,
  );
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
  if (exam.imageIds.length === 0) return "waiting";
  const settled = exam.imageIds.filter(
    (id) => exam.boxesByImage.has(id) || exam.failedImages.has(id),
  );
  if (settled.length < exam.imageIds.length) return "scanning";
  if (exam.isVolume && !(exam.faceChecked && exam.projectionsChecked)) {
    return "scanning";
  }
  return "done";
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
  const stateOf = (key) => {
    if (!exam.projectionsChecked) return "pending";
    return openOnView(key) ? "flagged" : "clear";
  };
  return {
    views: VIEW3D_KEYS.map((key) => ({ key, state: stateOf(key) })),
    screen: exam.viewCheck,
  };
}

function buildSnapshot() {
  const exam = activeKey ? exams.get(activeKey) : null;
  if (!exam) {
    return { ...EMPTY_SNAPSHOT, marksVisible };
  }
  const findings = allFindings(exam).sort(bySeverityThenTitle);
  const checkable = findings.filter((finding) => finding.severity !== "note");
  const open = checkable.filter((finding) => !finding.decision);
  return {
    active: true,
    examKey: exam.key,
    phase: examPhase(exam),
    scanned: exam.imageIds.filter((id) => exam.boxesByImage.has(id)).length,
    total: exam.imageIds.length,
    hidden: exam.hidden,
    scanFailed: exam.scanFailed,
    findings,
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
    marksVisible,
    sliceOfImage: exam.sliceOfImage,
    imageIds: exam.imageIds,
    imageSize: exam.imageSize,
  };
}

function emitNow() {
  clearTimeout(emitTimer);
  emitTimer = null;
  snapshot = buildSnapshot();
  listeners.forEach((listener) => listener());
}

// Scan results come in fast; everything downstream redraws a few times a second
// at most.
function emitSoon() {
  if (emitTimer === null) emitTimer = setTimeout(emitNow, EMIT_INTERVAL_MS);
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

/** Make sure `key` has a record, for a scan that starts before the exam opens. */
export function ensureExam(key) {
  if (!exams.has(key)) examFor(key);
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
export function setExamFrames(key, { imageIds, hidden = 0, isVolume = false }) {
  const exam = exams.get(key);
  if (!exam) return;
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
export function clearFailedSlices(key) {
  const exam = exams.get(key);
  if (exam) exam.failedImages.clear();
}

export function isSliceFailed(key, imageId) {
  return Boolean(exams.get(key)?.failedImages.has(imageId));
}

/** Record what the flattened views showed, and that they've been checked. */
export function setProjectionFindings(key, findings) {
  const exam = exams.get(key);
  if (!exam) return;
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
export function addTextResult(key, imageId, boxes) {
  const exam = exams.get(key);
  if (!exam) return;
  exam.boxesByImage.set(imageId, boxes);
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

/** Replace the findings from the details rows. */
export function setRowFindings(key, findings) {
  const exam = exams.get(key);
  if (!exam) return;
  const ids = (list) => list.map((finding) => finding.id).join("|");
  if (ids(exam.rowFindings) === ids(findings)) return;
  exam.rowFindings = findings;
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
 */
export function decideFinding(id, decision) {
  const finding = findingById(id);
  if (!finding || !snapshot.examKey || finding.severity === "note") return;
  const undoing = finding.decision === decision;
  setDecision(snapshot.examKey, finding, undoing ? undefined : decision);
  if (undoing && finding.ignored) setIgnoredEverywhere(finding, false);
  snapshot = buildSnapshot();
  if (undoing) {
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

/**
 * Pauses a DICOM exam's image downloads when the curator leaves it, and
 * resumes them when they come back to it.
 *
 * Cornerstone asks for every frame of an exam at once, and the DICOM loader's
 * requests can't be cancelled once sent. So leaving an exam mid-load used to
 * leave the rest of its download queued in the browser, ahead of the next
 * exam's. Now every DICOM file request is opened through `openDicomRequest`
 * (the loader's `open` hook) and sent from here instead: at most
 * MAX_IN_FLIGHT at a time, oldest first, and requests for an exam the curator
 * has left wait here unsent until that exam is loaded again. The frames
 * waiting on them simply stay pending, so Cornerstone carries on where it
 * left off. Stack files streamed by lib/dicomFileStreams (fetches rather than
 * the loader's XHRs) wait in the same queue, through `queueDownload`.
 *
 * NIfTI files are streamed by the patched NIfTI loader and pause separately
 * (pauseNiftiFileLoad / resumeNiftiFileLoad).
 */

import {
  cornerstone,
  isCornerstoneShutDown,
  whenCornerstoneStops,
} from "@/engine/cornerstoneLink";
import { Enums } from "@/engine/enums";

import { parseImageId } from "@/engine/dicom/imageId";
import { describeError } from "@/lib/describeError";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { imageLoadPoolManager } = cornerstone;

// A couple more than a browser's six HTTP/1.1 connections per host, so the
// connections stay busy, while leaving an exam lets only a handful of its
// frames finish ahead of the next exam's.
const MAX_IN_FLIGHT = 8;

// File URLs of every exam loaded this session, by exam key. Only a few
// thousand strings per exam, so they are kept rather than tracked for expiry.
const examUrls = new Map();
let foregroundExam = null;
let heldUrls = new Set();
// Files the Explorer's 3D preview is showing. They go ahead whichever exam
// they belong to: the curator is looking at them now.
let previewUrls = new Set();

// Downloads not yet started, oldest first: `ready` may go as soon as a slot
// frees, `held` belong to exams the curator has left. Each has a `start`
// that begins it and calls the `onEnd` it is given once it has finished.
let ready = [];
let held = [];
let inFlight = 0;
let requestCount = 0;
// Exams the curator paused (progress line card), by exam key: none of their
// files is sent until they resume that exam. What is already on its way
// finishes, and every other exam and the Explorer's preview carry on.
const pausedExams = new Set();
const pauseListeners = new Set();

/**
 * The DICOM loader's `open` option: opens the request as the default does,
 * but sends it from the queue here rather than at once.
 *
 * @param {XMLHttpRequest} xhr
 * @param {string} url
 */
export function openDicomRequest(xhr, url) {
  xhr.open("get", url, true);
  const send = xhr.send.bind(xhr);
  xhr.send = (body) => {
    // Asked for by a load the curator has left (see below): never sent.
    if (isCornerstoneShutDown()) return;
    const start = (onEnd) => {
      xhr.addEventListener("loadend", onEnd, { once: true });
      send(body);
    };
    enqueue(url, start, { isLoaderRequest: true });
  };
}

// Cornerstone has been shut down (the curator picked the Native renderer):
// what its loader still had waiting here is for images nothing will show.
// Left in the queue, those requests would be sent ahead of the same exam's
// files as the Native renderer asks for them, and each file would download
// twice. The same goes for what its loader asks for while it is shut down:
// a load the curator left can still be waiting for its first files, and
// asks for all the rest once they arrive (openDicomRequest).
whenCornerstoneStops(() => {
  const isOthers = (request) => !request.isLoaderRequest;
  ready = ready.filter(isOthers);
  held = held.filter(isOthers);
});

/**
 * Run a download of `url` from the queue, like the DICOM loader's requests:
 * `download` starts once a slot is free and the exam `url` belongs to is on
 * screen.
 *
 * @template T
 * @param {string} url
 * @param {() => Promise<T>} download
 * @returns {Promise<T>} settles as the download does
 */
export function queueDownload(url, download) {
  return new Promise((resolve, reject) => {
    enqueue(url, async (onEnd) => {
      try {
        resolve(await download());
      } catch (error) {
        reject(error);
      } finally {
        onEnd();
      }
    });
  });
}

function enqueue(url, start, { isLoaderRequest = false } = {}) {
  const request = { url, start, order: requestCount++, isLoaderRequest };
  (heldUrls.has(url) ? held : ready).push(request);
  sendReadyRequests();
}

/**
 * Lift Cornerstone's cap on image loads in progress. Call once at startup.
 *
 * Its image-load pool counts every frame still waiting for its file as a busy
 * slot, up to 1000 per request type. A paused exam's frames wait until the
 * curator comes back, so a few exams left mid-load used to fill the pool, and
 * the exam on screen then could not start a single frame (stuck at 0%). The
 * network is throttled here instead (MAX_IN_FLIGHT), so the pool needs no cap.
 */
export function uncapImageLoadPool() {
  Object.values(Enums.RequestType).forEach((type) =>
    imageLoadPoolManager.setMaxSimultaneousRequests(type, Infinity),
  );
}

/**
 * Make `imageIds` the exam on screen: its downloads go ahead (resuming any
 * paused earlier), and every other exam's wait. Call it before the exam's
 * first image request.
 *
 * @param {string[]} imageIds
 */
export function focusExamDownloads(imageIds) {
  const key = examKey(imageIds);
  if (!examUrls.has(key)) {
    examUrls.set(key, new Set(imageIds.map(fileUrlOf).filter(Boolean)));
  }
  foregroundExam = key;
  refileRequests();
  notifyPauseListeners();
}

/**
 * The curator is leaving the exam on screen: hold its remaining downloads
 * until it is focused again.
 */
export function pauseExamDownloads() {
  foregroundExam = null;
  refileRequests();
  notifyPauseListeners();
}

/**
 * Let these images download now, though the exam they belong to may be one
 * the curator has left: the Explorer's preview is showing them. Each call
 * replaces the last one's; an empty list ends it.
 *
 * @param {string[]} imageIds
 */
export function allowPreviewDownloads(imageIds) {
  previewUrls = new Set(imageIds.map(fileUrlOf).filter(Boolean));
  refileRequests();
}

/**
 * Whether `url` is a file of an exam loaded this session. Its download waits
 * its exam's turn here, so it can stay unsent while the curator is elsewhere.
 *
 * @param {string} url
 */
export function isExamFile(url) {
  for (const examFileUrls of examUrls.values()) {
    if (examFileUrls.has(url)) return true;
  }
  return false;
}

function examKey(imageIds) {
  return `${imageIds.length}|${imageIds[0]}|${imageIds[imageIds.length - 1]}`;
}

// The file a wadouri image id downloads; several frames can share one file.
function fileUrlOf(imageId) {
  if (!imageId?.startsWith("wadouri:")) return null;
  return parseImageId(imageId).url;
}

// URLs of exams other than the one on screen (a URL the on-screen exam also
// uses is not held), and the on-screen exam's own while the curator has it
// paused.
function computeHeldUrls() {
  const isGoingAhead = foregroundExam !== null && !areDownloadsPaused();
  const goingAheadUrls = isGoingAhead ? examUrls.get(foregroundExam) : null;
  const urls = new Set();
  examUrls.forEach((examFileUrls) => {
    if (examFileUrls === goingAheadUrls) return;
    examFileUrls.forEach((url) => {
      if (!goingAheadUrls?.has(url) && !previewUrls.has(url)) urls.add(url);
    });
  });
  return urls;
}

function refileRequests() {
  heldUrls = computeHeldUrls();
  const queued = [...ready, ...held].sort((a, b) => a.order - b.order);
  ready = queued.filter((request) => !heldUrls.has(request.url));
  held = queued.filter((request) => heldUrls.has(request.url));
  sendReadyRequests();
}

/**
 * Pause or resume the downloads of the exam on screen, and of nothing else,
 * at the curator's request. Frames waiting on a paused download stay pending,
 * so a resume carries on where the load stopped. The exam stays paused while
 * the curator is on other exams, and is still paused when they come back.
 *
 * @param {boolean} paused
 */
export function setDownloadsPaused(paused) {
  if (foregroundExam === null || paused === areDownloadsPaused()) return;
  if (paused) pausedExams.add(foregroundExam);
  else pausedExams.delete(foregroundExam);
  refileRequests();
  notifyPauseListeners();
}

/** @returns {boolean} Whether the exam on screen is paused by the curator. */
export function areDownloadsPaused() {
  return pausedExams.has(foregroundExam);
}

function notifyPauseListeners() {
  pauseListeners.forEach((listener) => listener());
}

/**
 * @param {() => void} listener
 * @returns {() => void} Stops listening.
 */
export function subscribeDownloadsPaused(listener) {
  pauseListeners.add(listener);
  return () => pauseListeners.delete(listener);
}

function sendReadyRequests() {
  while (inFlight < MAX_IN_FLIGHT && ready.length > 0) {
    sendRequest(ready.shift());
  }
}

function sendRequest(request) {
  inFlight += 1;
  let ended = false;
  const onEnd = () => {
    if (ended) return;
    ended = true;
    inFlight -= 1;
    sendReadyRequests();
  };
  try {
    request.start(onEnd);
  } catch (error) {
    // Only an unopened or already-sent XHR throws here; neither can happen,
    // but a leaked slot would stall every later download.
    console.error("[examDownloads] could not send", describeError(error));
    onEnd();
  }
}

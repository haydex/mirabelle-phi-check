/**
 * Global safety net for errors that escape component-level handling.
 *
 * Some failures originate deep inside async libraries (e.g. Cornerstone's
 * surface/segmentation render pipeline) and surface as unhandled promise
 * rejections that a local try/catch can't reach. This routes those through the
 * unified toast system instead of letting them blow up as raw runtime errors.
 *
 * Install once at startup (see index.js).
 */

import { describeError, typeName } from "./describeError";
import { notify } from "./notify";
import { messages } from "./messages";

let installed = false;

// Errors from a viewport that was torn down while an async library call was
// still in flight. Cornerstone reads the camera off a renderer that navigation
// has already destroyed, and the message names the camera accessor it tripped
// on ("Cannot read properties of null (reading 'getViewUp')", and the Firefox /
// Safari phrasings of the same null access).
//
// These are unreachable from our code: cornerstone-tools' segmentation render
// loop fires on a requestAnimationFrame and never awaits the per-representation
// render promises, so a rejection there escapes as an unhandled rejection no
// caller can catch. Rapid IEC navigation hits this routinely, and the work it
// abandons belongs to an exam that is already off screen — so log it for
// debugging rather than telling the curator something went wrong.
const TORN_DOWN_VIEWPORT_ACCESSORS = [
  "getViewUp",
  "getViewPlaneNormal",
  "getParallelScale",
];

function isTornDownViewportError(error) {
  const message = typeof error === "string" ? error : error?.message;
  if (!message) return false;
  return TORN_DOWN_VIEWPORT_ACCESSORS.some((accessor) =>
    message.includes(accessor),
  );
}

// Avoid spamming identical toasts when the same error fires repeatedly
// (e.g. once per viewport during a render).
const recent = new Map();
const DEDUPE_MS = 4000;

// Errors a caller already caught and dealt with, whose copy also escaped
// unhandled from inside a library (see markErrorHandled).
const handledErrors = new WeakSet();

/**
 * Tell the safety net that `error` was handled where it was caught, so a copy
 * of it rejecting with no listener isn't reported again. For Cornerstone's
 * loadAndCacheImage: it caches the frame through a second promise it never
 * handles, so a frame that fails to load rejects twice with the same object.
 */
export function markErrorHandled(error) {
  if (error && typeof error === "object") handledErrors.add(error);
}

function report(error) {
  if (!error) {
    console.warn("[errors] ignoring an empty error:", describeError(error));
    return;
  }

  if (typeof error === "object" && handledErrors.has(error)) return;

  if (isTornDownViewportError(error)) {
    console.warn(
      "[errors] ignoring torn-down viewport error",
      describeError(error),
    );
    return;
  }

  // A page already showed this exact error with its own message (e.g. a
  // NIfTI load failure the review page caught from IMAGE_LOAD_FAILED).
  if (notify.wasShown(error)) return;

  // Failed image downloads (e.g. backend 504s on the file server) reject
  // with {error: XMLHttpRequest} deep inside the image loader, where no
  // caller can catch them. Report those as image-load failures under a
  // single dedupe key — a flaky exam can fail many frames at once.
  const isImageDownloadFailure =
    typeof XMLHttpRequest !== "undefined" &&
    (error instanceof XMLHttpRequest || error?.error instanceof XMLHttpRequest);

  const key = isImageDownloadFailure
    ? "image-download-failure"
    : (typeof error === "string" && error) ||
      error.userMessage ||
      error.message ||
      String(error);

  const now = Date.now();
  const last = recent.get(key);
  if (last && now - last < DEDUPE_MS) {
    console.warn("[errors] the same error again:", describeError(error));
    return;
  }
  recent.set(key, now);

  if (isImageDownloadFailure) {
    notify.error(error, messages.errors.framesFailed);
    return;
  }
  reportUnexpected(error);
}

// The error's type ("TypeError"), which says nothing about the exam and gives
// whoever reads a screenshot or the activity log somewhere to start. Not for a
// string: a thrown string is its own message.
function typeDetailOf(error) {
  return typeof error === "object" ? typeName(error) : undefined;
}

// Nothing the curator did failed, so "try again" would mean nothing to them:
// say their work is safe and offer the one thing that helps, a reload.
function reportUnexpected(error) {
  // An error that brings its own message for the curator (an ApiError that
  // nobody caught) says what failed: the reload advice isn't about it.
  if (error?.userMessage) {
    notify.error(error);
    return;
  }
  notify.error(error, messages.errors.unexpected, {
    hint: messages.errors.unexpectedHint,
    detail: typeDetailOf(error),
    action: {
      label: messages.toasts.reload,
      onClick: () => window.location.reload(),
    },
  });
}

export function installGlobalErrorHandlers() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  window.addEventListener("unhandledrejection", (event) => {
    report(event?.reason);
    // Reported above. Without this the browser prints the raw reason too, and
    // that can hold a file's parsed header or a server's reply.
    event.preventDefault();
  });

  window.addEventListener("error", (event) => {
    // Ignore resource-load errors (<img>, <script>, …) which carry no .error.
    if (!event?.error) return;
    report(event.error);
    // As above: the browser would print the error's message ("Uncaught …").
    event.preventDefault();
  });
}

export default installGlobalErrorHandlers;

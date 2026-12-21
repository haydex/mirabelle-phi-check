/**
 * Notification facade over react-hot-toast.
 *
 * All transient user feedback should go through `notify` so that durations,
 * styling, and error handling stay consistent across the app. Use this instead
 * of importing `toast` directly or calling the browser's `alert()`.
 *
 * Visual styling (including light/dark theming) lives in notifications.css and
 * is wired up once on the <Toaster> in AppLayout. Per-type accents are applied
 * here via stable class names so CSS stays in charge of appearance.
 */

import React from "react";
import toast from "react-hot-toast";

import { problemOf, reportProblemOf } from "./connectionProblems";
import { describeError } from "./describeError";
import { messages } from "./messages";
import { addNotification } from "./notificationLog";

const DURATION = {
  success: 2500,
  // Errors stay until the user dismisses them or moves to another image.
  error: Infinity,
  info: 3500,
};

// Transient non-error toasts (success / info) occupy a single "slot": a new one
// dismisses the toast currently in the slot — so react-hot-toast plays that
// box's exit animation — while the new one mounts and plays its entrance
// animation. The whole box visibly leaves as the replacement arrives, with no
// in-place text swap. Errors and loading toasts are exempt: errors require
// manual dismissal, and loading toasts are tied to a specific async op.
const NON_ERROR_TOAST_ID = "app-non-error-toast";

let nonErrorSeq = 0; // makes each slot toast id unique
let activeSlotId = null; // id of the toast most recently put in the slot

// Error objects already shown as a toast. Cornerstone reports some failures
// twice: once through an event a page can act on, and again as an unhandled
// rejection. The global handler checks this so the curator sees one toast.
const shownErrors = new WeakSet();

// Errors raised while an image (an IEC or a NIfTI file) was on screen, by image,
// oldest first. They come back with the image until the curator clears them. In
// memory only, so a refresh starts over.
const errorsByImage = new Map();

// Keys of the lasting errors (notify.imageError) the curator has cleared.
const clearedErrors = new Set();

// The image on screen, or null on a page without one, whose errors aren't saved
// and stay until dismissed.
let currentImage = null;

// Error toasts on screen, newest first, which is also top to bottom. Tracked here
// rather than read with useToasterStore: in react-hot-toast 2.6.0, a subscriber
// that unmounts removes the first subscriber instead of itself. That is the
// <Toaster>, and every toast then stops updating.
let errorsOnScreen = [];
const onScreenListeners = new Set();

/**
 * Show a non-error toast in the shared slot. `show(id)` performs the actual
 * `toast.*` call with the given (unique) id. Dismissing a stale/expired id is a
 * harmless no-op, so the slot needs no expiry bookkeeping. Returns the id.
 *
 * With `keepPrevious`, the current toast is left to finish its own duration
 * and the two show together — for a follow-up that must not hide what came
 * just before it.
 */
function showInSlot(show, { keepPrevious = false } = {}) {
  if (activeSlotId != null && !keepPrevious) {
    toast.dismiss(activeSlotId); // animate the current box out
  }
  const id = `${NON_ERROR_TOAST_ID}-${++nonErrorSeq}`;
  activeSlotId = id;
  show(id); // new box animates in
  return id;
}

// Info toasts use react-hot-toast's plain variant, which has no icon, so we
// supply one (Material Symbols font, colored via the --toast-info token).
const INFO_ICON = React.createElement(
  "span",
  {
    className: "material-symbols-outlined app-toast__info-icon",
    "aria-hidden": "true",
  },
  "info",
);

// An error's icon: the same quiet symbol style as the info one, in the danger
// colour. It is the only part of an error toast that carries colour.
const ERROR_ICON = React.createElement(
  "span",
  {
    className: "material-symbols-outlined app-toast__error-icon",
    "aria-hidden": "true",
  },
  "error",
);

/**
 * Resolve any thrown value to a friendly, user-safe string: a string written
 * for the curator, then an ApiError's `userMessage`, then the fallback. A
 * string that comes with a fallback was caught: a library threw it, and it
 * could quote anything, so the fallback shows instead.
 */
function toUserMessage(error, fallback) {
  if (error && typeof error === "string" && !fallback) return error;
  if (error?.userMessage) return error.userMessage;
  return fallback || messages.errors.generic;
}

/**
 * The technical detail shown beneath the friendly message: a connection
 * problem that stopped the request ("Not signed in to Posda"), then its HTTP
 * status, with its status text if it has one ("HTTP 502 · Bad Gateway"). Or a
 * line the app wrote for the curator itself (`userDetail`, such as how much
 * of a damaged NIfTI file was recovered). Never the server's reply or an
 * error's message: either can quote PHI, such as a header value or a file's
 * path, and this text ends up in screenshots and tickets. ErrorPage shows it
 * too.
 *
 * @param {unknown} error
 * @returns {string | null}
 */
export function toErrorDetail(error) {
  if (typeof error?.userDetail === "string") return error.userDetail;
  const problem = problemOf(error);
  const parts = [
    problem ? messages.connection.cause[problem] : null,
    httpStatusOf(error),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function httpStatusOf(error) {
  const status = error?.status;
  if (!Number.isInteger(status) || status < 400) return null;
  const { statusText } = error;
  return typeof statusText === "string" && statusText
    ? `HTTP ${status} · ${statusText}`
    : `HTTP ${status}`;
}

function setErrorsOnScreen(entries) {
  errorsOnScreen = entries;
  onScreenListeners.forEach((listener) => listener());
}

function subscribeToErrorsOnScreen(listener) {
  onScreenListeners.add(listener);
  return () => onScreenListeners.delete(listener);
}

function showErrorToast(entry) {
  entry.toastId = toast.error(errorToastContent(entry), {
    duration: DURATION.error,
    icon: ERROR_ICON,
    className: "app-toast app-toast--error",
  });
  setErrorsOnScreen([entry, ...errorsOnScreen]);
}

function hideErrorToast(entry) {
  toast.dismiss(entry.toastId);
  setErrorsOnScreen(errorsOnScreen.filter((shown) => shown !== entry));
}

/** The curator is done with this error: off the screen, and off its image. */
function clearError(entry) {
  hideErrorToast(entry);
  if (entry.image === null) return;
  errorsByImage.set(
    entry.image,
    errorsByImage.get(entry.image).filter((saved) => saved !== entry),
  );
  if (entry.lasting) clearedErrors.add(entry.key);
}

/**
 * "Clear all" on the newest error toast, while two or more errors are showing.
 * The toasts on screen are the current image's, so it clears them for this image
 * only. Loading toasts and the timed success and info ones are left alone.
 */
function ClearAllErrors({ entry }) {
  const onScreen = React.useSyncExternalStore(
    subscribeToErrorsOnScreen,
    () => errorsOnScreen,
  );
  if (onScreen.length < 2 || onScreen[0] !== entry) return null;

  return React.createElement(
    "button",
    {
      type: "button",
      className: "app-toast__action",
      onClick: () => onScreen.forEach(clearError),
    },
    messages.toasts.clearAllErrors(onScreen.length),
  );
}

// A line under the message: `hint` says what to do next, `detail` is the
// technical cause in small print.
function toastLine(className, text) {
  if (!text) return null;
  return React.createElement("div", { className }, text);
}

// What the curator can do about the error (reload, say), as a quiet button.
function ErrorAction({ action }) {
  if (!action) return null;
  return React.createElement(
    "button",
    { type: "button", className: "app-toast__action", onClick: action.onClick },
    action.label,
  );
}

// The message, what to do about it, its cause in small print, the buttons
// (the error's own action, Clear all) and a close button.
function errorToastContent(entry) {
  return React.createElement(
    "div",
    { className: "app-toast__content" },
    React.createElement(
      "div",
      { className: "app-toast__text" },
      React.createElement(
        "div",
        { className: "app-toast__message" },
        entry.message,
      ),
      toastLine("app-toast__hint", entry.hint),
      toastLine("app-toast__detail", entry.detail),
      React.createElement(
        "div",
        { className: "app-toast__actions" },
        React.createElement(ErrorAction, { action: entry.action }),
        React.createElement(ClearAllErrors, { entry }),
      ),
    ),
    React.createElement(
      "button",
      {
        type: "button",
        className: "app-toast__close",
        "aria-label": messages.toasts.dismiss,
        title: messages.toasts.dismiss,
        onClick: () => clearError(entry),
      },
      React.createElement(
        "span",
        { className: "material-symbols-outlined", "aria-hidden": "true" },
        "close",
      ),
    ),
  );
}

// Whether this image already has this error on record, so it needs no new toast:
// pages raise their load errors again on every visit. A curator's clear only
// holds for lasting errors; anything else happening again is a new failure.
function isAlreadyKnown(entry) {
  if (entry.image === null) return false;
  if (entry.lasting && clearedErrors.has(entry.key)) return true;
  const saved = errorsByImage.get(entry.image) ?? [];
  return saved.some((other) => other.key === entry.key);
}

function saveError(entry) {
  if (entry.image === null) return;
  const saved = errorsByImage.get(entry.image) ?? [];
  errorsByImage.set(entry.image, [...saved, entry]);
}

/**
 * Log an error and show it, unless its image already has it on record. The
 * console gets its type and where it was thrown (describeError), never its
 * contents; the user only sees a friendly message.
 */
function raiseError(error, fallback, lasting, options = {}) {
  if (error && (typeof error !== "string" || fallback)) {
    console.error("[notify]", describeError(error));
  }
  if (error && typeof error === "object") {
    shownErrors.add(error);
  }
  // Not signed in, Posda out of reach and the like show in the banner under
  // the header, with what to do. A failed load needs nothing more; a failed
  // save keeps its toast, so it can't be taken for saved.
  const problem = reportProblemOf(error);
  if (problem && error.savesChanges !== true) return null;
  const message = toUserMessage(error, fallback);
  const detail = toErrorDetail(error) ?? options.detail ?? null;
  const entry = {
    image: currentImage,
    key: `${currentImage}\n${message}\n${detail}`,
    message,
    hint: options.hint ?? null,
    detail,
    action: options.action ?? null,
    lasting,
    toastId: null,
  };

  if (isAlreadyKnown(entry)) return null;
  saveError(entry);
  showErrorToast(entry);
  addNotification(message, { kind: "error", detail });
  return entry.toastId;
}

export const notify = {
  success(message, { keepPrevious, ...options } = {}) {
    addNotification(message, { kind: "success" });
    return showInSlot(
      (id) =>
        toast.success(message, {
          duration: DURATION.success,
          className: "app-toast app-toast--success",
          ...options,
          id,
        }),
      { keepPrevious },
    );
  },

  info(message, { keepPrevious, ...options } = {}) {
    addNotification(message, { kind: "info" });
    return showInSlot(
      (id) =>
        toast(message, {
          duration: DURATION.info,
          className: "app-toast app-toast--info",
          icon: INFO_ICON,
          ...options,
          id,
        }),
      { keepPrevious },
    );
  },

  /**
   * Put a message in the title bar's notification list without a toast, for
   * news the curator can read when they get to it.
   *
   * @param {string} message
   * @param {{ kind?: "success" | "info" | "error", detail?: string }} [options]
   * @returns {number | null} the notification's id
   */
  add(message, options) {
    return addNotification(message, options);
  },

  loading(message, options) {
    addNotification(message, { kind: "info" });
    return toast.loading(message, {
      className: "app-toast app-toast--loading",
      ...options,
    });
  },

  dismiss(id) {
    errorsOnScreen
      .filter((entry) => id === undefined || entry.toastId === id)
      .forEach(clearError);
    return toast.dismiss(id);
  },

  /**
   * Show an error toast. Accepts an Error/ApiError/string. Raised while an image
   * is on screen, it's saved with that image (see showErrorsFor).
   *
   * @param {unknown} error
   * @param {string} [fallback] Friendly message when `error` has none.
   * @param {object} [options]
   * @param {string} [options.hint] What to do next, on a line under the message.
   * @param {string} [options.detail] Small print for an error with no connection
   *   problem or HTTP status of its own. Never text taken from the error: it
   *   could quote PHI (see toErrorDetail).
   * @param {{ label: string, onClick: () => void }} [options.action] A button.
   */
  error(error, fallback, options) {
    return raiseError(error, fallback, false, options);
  },

  /**
   * Show an error about the image itself, which pages raise on every visit (a
   * damaged file, say). Unlike notify.error, it stays gone once the curator has
   * cleared it for this image. Don't use it for an action that failed: that has
   * to show every time it happens.
   *
   * @param {unknown} error
   * @param {string} [fallback] Friendly message when `error` has none.
   */
  imageError(error, fallback) {
    return raiseError(error, fallback, true);
  },

  /**
   * Switch the error toasts to `image`, the IEC or NIfTI file now on screen, or
   * null on a page without one (useErrorsPerImage). The last image's errors leave
   * the screen and this one's come back.
   *
   * @param {string | null} image
   */
  showErrorsFor(image) {
    if (image === currentImage) return;
    errorsOnScreen
      .filter((entry) => entry.image !== null)
      .forEach(hideErrorToast);
    currentImage = image;
    (errorsByImage.get(image) ?? []).forEach(showErrorToast);
  },

  /**
   * Whether `error` (the same object) was already shown by `notify.error`.
   *
   * @param {unknown} error
   * @returns {boolean}
   */
  wasShown(error) {
    return (
      Boolean(error) && typeof error === "object" && shownErrors.has(error)
    );
  },
};

export default notify;

/**
 * The notification list behind the title bar's bell (NotificationsButton).
 *
 * notify.js adds every success, info, error and loading toast here as it
 * shows, and notify.add() adds one without a toast. Connection problems come
 * from connectionProblems.js, and notes and error pages from
 * useNotifyWhenShown. The curator reads them in the bell's
 * list and deletes them one at a time or all at once.
 *
 * In memory only, like the per-image errors in notify.js: a refresh starts an
 * empty list, so nothing an exam put on screen is kept in the browser.
 */
import { useEffect, useSyncExternalStore } from "react";

// Oldest entries drop off past this, so a long session can't grow it forever.
const MAX_ENTRIES = 100;

// The same message again this soon is one event seen twice (one note per
// pane, say), so it's left out.
const REPEAT_WINDOW_MS = 2000;

/**
 * @typedef {"success" | "info" | "error"} NotificationKind
 * @typedef {{
 *   id: number,
 *   kind: NotificationKind,
 *   message: string,
 *   detail: string | null,
 *   time: number,
 *   read: boolean,
 * }} Notification
 */

/** @type {Notification[]} newest first */
let entries = [];
let nextId = 1;
const listeners = new Set();

function setEntries(next) {
  entries = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getEntries() {
  return entries;
}

/**
 * Add a notification to the top of the list, unread. Anything but a
 * non-empty string is left out: the list shows text only.
 *
 * @param {string} message
 * @param {{ kind?: NotificationKind, detail?: string | null }} [options]
 * @returns {number | null} its id, or null when it wasn't added
 */
export function addNotification(
  message,
  { kind = "info", detail = null } = {},
) {
  if (typeof message !== "string" || message.trim() === "") return null;
  const entry = {
    id: nextId++,
    kind,
    message,
    detail: typeof detail === "string" && detail ? detail : null,
    time: Date.now(),
    read: false,
  };
  if (repeatsNewest(entry)) return null;
  setEntries([entry, ...entries].slice(0, MAX_ENTRIES));
  return entry.id;
}

function repeatsNewest(entry) {
  const newest = entries[0];
  return (
    newest !== undefined &&
    newest.kind === entry.kind &&
    newest.message === entry.message &&
    newest.detail === entry.detail &&
    entry.time - newest.time < REPEAT_WINDOW_MS
  );
}

/**
 * Add `message` to the list each time it comes up on screen outside a toast:
 * a note in a pane, an error page, a problem in a dialog. Pass null while
 * nothing is showing.
 *
 * @param {string | null | undefined} message
 * @param {{ kind?: NotificationKind, detail?: string | null }} [options]
 */
export function useNotifyWhenShown(
  message,
  { kind = "error", detail = null } = {},
) {
  useEffect(() => {
    if (message) addNotification(message, { kind, detail });
  }, [message, kind, detail]);
}

/** Delete one notification. */
export function removeNotification(id) {
  setEntries(entries.filter((entry) => entry.id !== id));
}

/** Delete every notification. */
export function clearNotifications() {
  if (entries.length > 0) setEntries([]);
}

/** Mark them all read, which empties the bell's red count. */
export function markAllNotificationsRead() {
  if (entries.every((entry) => entry.read)) return;
  setEntries(entries.map((entry) => ({ ...entry, read: true })));
}

/** The list, newest first, and how many are unread. */
export function useNotifications() {
  const list = useSyncExternalStore(subscribe, getEntries);
  const unread = list.filter((entry) => !entry.read).length;
  return { list, unread };
}

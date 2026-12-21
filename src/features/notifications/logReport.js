/**
 * The Activity log as a plain-text file the curator can save and send with
 * a bug report: a short header (when, which Mirabelle, which browser, which
 * page), then every entry oldest first, so it reads like a timeline.
 *
 * It holds only what the list already shows: the app's own messages, not
 * pixels or DICOM headers.
 */
import packageInfo from "../../../package.json";

import { messages } from "@/lib/messages";

const copy = messages.notifications.report;

/**
 * @param {import("@/lib/notificationLog").Notification[]} list newest first
 * @param {Date} [now]
 * @returns {string}
 */
export function buildLogReport(list, now = new Date()) {
  const header = [
    copy.heading,
    `${copy.exported}: ${now.toISOString()} (${now.toLocaleString()})`,
    `${copy.version}: v${packageInfo.version}`,
    `${copy.page}: ${window.location.pathname}${window.location.search}`,
    `${copy.browser}: ${navigator.userAgent}`,
    `${copy.entries}: ${list.length}`,
  ];
  const body =
    list.length === 0 ? [copy.empty] : [...list].reverse().map(formatEntry);
  return `${[...header, "", ...body].join("\n")}\n`;
}

function formatEntry({ kind, message, detail, time }) {
  const line = `${new Date(time).toISOString()}  ${kind.toUpperCase().padEnd(7)}  ${message}`;
  return detail ? `${line}\n${" ".repeat(35)}${detail}` : line;
}

/** Save the report as mirabelle-log-YYYY-MM-DD-HHMM.txt. */
export function downloadLogReport(list) {
  const now = new Date();
  const text = buildLogReport(list, now);
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileNameFor(now);
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // The download has its own copy once it starts.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function fileNameFor(now) {
  // The curator's own calendar day ("en-CA" writes YYYY-MM-DD), not UTC's.
  const day = now.toLocaleDateString("en-CA");
  const clock = now
    .toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    .replace(":", "");
  return `mirabelle-log-${day}-${clock}.txt`;
}

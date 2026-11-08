/**
 * The one-line state of the check, shared by the header chip and the panel.
 */

import { messages } from "@/lib/messages";

const RUNNING_PHASES = new Set(["reading", "waiting", "scanning"]);

const toPercent = (part, whole) =>
  whole > 0 ? Math.min(Math.floor((part / whole) * 100), 100) : 0;

// Part of the exam went unchecked: slices Decimate hides, slices that failed to
// load, or the rest of a pixel scan that stopped.
const isPartlyUnscanned = ({ hidden, failedCount, scanFailed }) =>
  hidden > 0 || failedCount > 0 || scanFailed;

/**
 * Whether the check is still going, so nothing it says yet is its last word.
 *
 * @param {object} snapshot
 * @returns {boolean}
 */
export function isCheckRunning({ phase }) {
  return RUNNING_PHASES.has(phase);
}

/**
 * What a running check is busy with, in a few words.
 *
 * @param {object} snapshot
 * @returns {string}
 */
export function checkStage({ phase, scanned, total }) {
  const { status } = messages.phi;
  if (phase === "reading") return status.reading;
  if (phase === "waiting") return status.waiting;
  return scanned >= total ? status.checking3d : status.scanning(scanned, total);
}

function stageChip({ phase, scanned, total }) {
  const { chip } = messages.phi;
  if (phase === "reading") return chip.reading;
  if (phase === "waiting") return chip.waiting;
  return chip.scanning(toPercent(scanned, total));
}

/**
 * @param {object} snapshot from the PHI store
 * @returns {{tone: string, icon: string, chip: string, title: string}} `tone` is
 *   one of scanning, flagged, confirmed, checked or clear
 */
export function phiStatus(snapshot) {
  const { chip, status } = messages.phi;
  const { openCount, confirmedCount, checkableCount, phase } = snapshot;

  if (openCount > 0) {
    return {
      tone: "flagged",
      icon: "gpp_maybe",
      chip: chip.toCheck(openCount),
      title: status.toCheck(openCount),
    };
  }
  if (isCheckRunning(snapshot)) {
    return {
      tone: "scanning",
      icon: "shield",
      chip: stageChip(snapshot),
      title: checkStage(snapshot),
    };
  }
  // A load that failed showed nothing to look at, so it can't read as checked,
  // whatever's been decided.
  if (phase === "failed") {
    return {
      tone: "flagged",
      icon: "gpp_maybe",
      chip: chip.failed,
      title: status.loadFailed,
    };
  }
  if (confirmedCount > 0) {
    return {
      tone: "confirmed",
      icon: "gpp_bad",
      chip: chip.confirmed(confirmedCount),
      title: status.checked,
    };
  }
  // Every flag decided, or nothing found, means little if part of the exam was
  // never looked at. A flag on slices Decimate now hides isn't listed at all.
  if (checkableCount > 0 && !isPartlyUnscanned(snapshot)) {
    return {
      tone: "checked",
      icon: "verified_user",
      chip: chip.allChecked(checkableCount),
      title: status.checked,
    };
  }
  if (phase === "empty") {
    return {
      tone: "clear",
      icon: "shield",
      chip: chip.noImages,
      title: status.noImages,
    };
  }
  if (isPartlyUnscanned(snapshot) || snapshot.scanned === 0) {
    return {
      tone: "flagged",
      icon: "gpp_maybe",
      chip: chip.failed,
      title: status.incomplete,
    };
  }
  return {
    tone: "clear",
    icon: "shield",
    chip: chip.nothing,
    title: status.nothing,
  };
}

/**
 * How far the scan has got through the slices on show, 0 to 1.
 *
 * @param {object} snapshot
 * @returns {number}
 */
export function scanProgress({ scanned, total }) {
  return total > 0 ? scanned / total : 0;
}

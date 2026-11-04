/**
 * The one-line state of the check, shared by the header chip and the panel.
 */

import { messages } from "@/lib/messages";

const toPercent = (part, whole) =>
  whole > 0 ? Math.min(Math.floor((part / whole) * 100), 100) : 0;

/**
 * @param {object} snapshot from the PHI store
 * @returns {{tone: string, icon: string, chip: string, title: string}} `tone` is
 *   one of scanning, flagged, confirmed, checked or clear
 */
export function phiStatus(snapshot) {
  const { chip, status } = messages.phi;
  const { openCount, confirmedCount, checkableCount, phase, scanned, total } =
    snapshot;

  if (openCount > 0) {
    return {
      tone: "flagged",
      icon: "gpp_maybe",
      chip: chip.toCheck(openCount),
      title: status.toCheck(openCount),
    };
  }
  if (phase === "waiting" || phase === "idle") {
    return {
      tone: "scanning",
      icon: "shield",
      chip: chip.waiting,
      title: status.waiting,
    };
  }
  if (phase === "scanning") {
    return {
      tone: "scanning",
      icon: "shield",
      chip: chip.scanning(toPercent(scanned, total)),
      title:
        scanned >= total
          ? status.checking3d
          : scanned > 0
            ? status.scanning(scanned, total)
            : status.waiting,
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
  if (checkableCount > 0) {
    return {
      tone: "checked",
      icon: "verified_user",
      chip: chip.allChecked(checkableCount),
      title: status.checked,
    };
  }
  return {
    tone: "clear",
    icon: "shield",
    chip: snapshot.scanFailed ? chip.failed : chip.nothing,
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

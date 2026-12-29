import { usePhiReading } from "@/features/phi/phiStore";
import {
  checkStage,
  isCheckRunning,
  phiStatus,
} from "@/features/phi/phiStatus";

import { formatCount, shareOf } from "./readoutShape";

// Before this load's scan has a percentage (PhiPanel's ProgressRing).
const isStarting = ({ phase }) => phase === "reading" || phase === "waiting";

function runningReadout(snapshot) {
  if (isStarting(snapshot)) {
    return { value: "…", share: null, tone: "slow", busy: true };
  }
  const share = shareOf(snapshot.scanned, snapshot.total) ?? 0;
  return {
    value: `${Math.floor(share * 100)}`,
    unit: "%",
    share,
    tone: "slow",
    busy: true,
  };
}

// The PHI chip's tones (phiStatus) as ring colours.
function settledReadout(snapshot, tone) {
  const { openCount, confirmedCount, decidedCount, checkableCount } = snapshot;
  if (tone === "flagged" && openCount > 0) {
    return {
      value: formatCount(openCount),
      unit: "open",
      share: shareOf(decidedCount, checkableCount),
      tone: "heavy",
    };
  }
  if (tone === "flagged") return { value: "!", share: 1, tone: "slow" };
  if (tone === "confirmed") {
    return {
      value: formatCount(confirmedCount),
      unit: "PHI",
      share: 1,
      tone: "heavy",
    };
  }
  if (snapshot.phase === "empty") return { value: "–", share: null };
  return { value: "0", unit: "PHI", share: 1, tone: "network" };
}

// A running scan as the icon shows it: at the last whole percent it reached.
// The icon's number is a percentage, so its ring and its tooltip move with
// that number and not with every slice.
function atWholePercent(snapshot) {
  const { scanned, total } = snapshot;
  if (!(total > 0) || scanned >= total) return snapshot;
  const percent = Math.floor((scanned / total) * 100);
  const reached = Math.min(scanned, Math.ceil((percent / 100) * total));
  return { ...snapshot, scanned: reached };
}

function readoutOf(scan) {
  const snapshot = atWholePercent(scan);
  if (!snapshot.active) {
    return { value: "–", share: null, tone: "none", tip: "No exam checked" };
  }
  const status = phiStatus(snapshot);
  const running = isCheckRunning(snapshot) && snapshot.openCount === 0;
  const readout = running
    ? runningReadout(snapshot)
    : settledReadout(snapshot, status.tone);
  return {
    ...readout,
    busy: readout.busy || isCheckRunning(snapshot),
    tip: running ? checkStage(snapshot) : status.title,
  };
}

const sameReadout = (a, b) =>
  a.value === b.value &&
  a.unit === b.unit &&
  a.share === b.share &&
  a.tone === b.tone &&
  Boolean(a.busy) === Boolean(b.busy) &&
  a.tip === b.tip;

/**
 * The PHI Check icon's readout: while the check runs, how far it has got;
 * then the flags still to look at, the PHI confirmed, or 0 when it found
 * nothing or every flag was ruled out. A dash between exams, so the icon
 * keeps its ring. It changes when what it shows does, not with every slice
 * scanned: a rail reads it, and draws all its icons again when it changes.
 *
 * @returns {import("./readoutShape").Readout}
 */
export default function usePhiReadout() {
  return usePhiReading(readoutOf, sameReadout);
}

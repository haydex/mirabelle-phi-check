import { usePhiSnapshot } from "@/features/phi/phiStore";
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

/**
 * The PHI Check icon's readout: while the check runs, how far it has got;
 * then the flags still to look at, the PHI confirmed, or 0 when it found
 * nothing or every flag was ruled out. A dash between exams, so the icon
 * keeps its ring.
 *
 * @returns {import("./readoutShape").Readout}
 */
export default function usePhiReadout() {
  const snapshot = usePhiSnapshot();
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

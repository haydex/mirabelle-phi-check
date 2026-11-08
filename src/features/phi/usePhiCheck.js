/**
 * Connects a route to the PHI check: marks its exam as the one on screen, reads
 * its details rows and turns on the keyboard shortcuts. The route starts the
 * pixel and header scan itself, from its load: see beginPhiCheck and
 * scanExamForPhi.
 */

import { useEffect, useMemo } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { ONE_PRESS } from "@/hooks/useExamAction";

import { scanDetailRows } from "./nameFieldRules";
import { DECISION } from "./phiDecisions";
import { stopPhiScan } from "./phiScanner";
import {
  closeExam,
  decideSelected,
  openExam,
  selectAdjacentFinding,
  setExamLoadFailed,
  setRowFindings,
  toggleMarks,
} from "./phiStore";

function usePhiHotkeys() {
  useHotkeys("j", () => selectAdjacentFinding(1));
  useHotkeys("k", () => selectAdjacentFinding(-1));
  useHotkeys("x", () => decideSelected(DECISION.NOT_PHI), ONE_PRESS);
  useHotkeys("p", () => decideSelected(DECISION.PHI), ONE_PRESS);
  useHotkeys("m", () => toggleMarks(), ONE_PRESS);
}

/**
 * @param {string | null} examKey null until there's an exam. Routes showing the
 *   same pixels share a key, so a curator's checks carry over between them.
 * @param {Object<string, *> | null} detailRows what the details panel shows, or
 *   null until the exam's details are in
 * @param {boolean} [loadFailed] the exam's images aren't coming
 */
export function usePhiCheck(examKey, detailRows, loadFailed = false) {
  usePhiHotkeys();

  useEffect(() => {
    if (!examKey) return undefined;
    openExam(examKey);
    return () => {
      stopPhiScan(examKey);
      closeExam(examKey);
    };
  }, [examKey]);

  // The rows are a new object on every render, and one of them follows the slice
  // on screen, so only their text decides whether they're read again.
  const rowsText = JSON.stringify(detailRows ?? null);
  const rowFindings = useMemo(
    () => scanDetailRows(JSON.parse(rowsText)),
    [rowsText],
  );
  const rowsRead = detailRows != null;
  useEffect(() => {
    if (examKey) setRowFindings(examKey, rowFindings, rowsRead);
  }, [examKey, rowFindings, rowsRead]);

  useEffect(() => {
    if (examKey) setExamLoadFailed(examKey, loadFailed);
  }, [examKey, loadFailed]);
}

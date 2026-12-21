import { useContext, useMemo } from "react";

import { IecExplorerContext } from "@/components/IecExplorerContext";

import { formatCount, plural, shareOf } from "./readoutShape";
import { useReviewTally } from "./reviewTally";

// Each review action (OperationsPanel's ids) and the decision it saves.
const ACTION_DECISIONS = Object.freeze({
  "mark-good": "good",
  "mark-bad": "bad",
  "mark-blank": "blank",
  "mark-scout": "scout",
  "mark-other": "other",
  "flag-for-masking": "flagged",
  "accept-mask": "accepted",
  "reject-mask": "rejected",
  "skip-mask": "skipped",
  nonmaskable: "nonmaskable",
  "accept-selection": "masked",
});

// The ring's colours: green for a pass, red for a fail, amber for a flag,
// the title bar's blue for the rest.
const DECISION_TONES = Object.freeze({
  good: "network",
  accepted: "network",
  masked: "network",
  bad: "heavy",
  rejected: "heavy",
  flagged: "slow",
});

const DECISION_WORDS = Object.freeze({
  good: "Good",
  bad: "Bad",
  blank: "Blank",
  scout: "Scout",
  other: "Other",
  flagged: "flagged for masking",
  accepted: "accepted",
  rejected: "rejected",
  skipped: "skipped",
  nonmaskable: "not maskable",
  masked: "masks submitted",
});

// Lists with no statuses to count.
const UNCOUNTED_KINDS = new Set(["nifti"]);

function tipFor(decision, count, tally, marked) {
  const parts = [
    `${plural(count, "exam")} of ${formatCount(tally.total)} ${DECISION_WORDS[decision]}`,
  ];
  if (tally.known < tally.total) {
    parts.push(`${formatCount(tally.known)} checked so far`);
  }
  if (marked) parts.push("this exam has it");
  return parts.join(" · ");
}

function decisionReadout(decision, tally) {
  if (tally.known === 0) {
    return { value: "–", share: null, tone: "none", tip: "Counting…" };
  }
  const count = tally.counts[decision] ?? 0;
  const marked = tally.current === decision;
  return {
    value: formatCount(count),
    share: shareOf(count, tally.total),
    tone: DECISION_TONES[decision] ?? "memory",
    mark: marked,
    tip: tipFor(decision, count, tally, marked),
  };
}

/**
 * Each review action's readout: how many exams of this review already have
 * its decision, the ring filled by their share of the review, and a dot when
 * the exam on screen is one of them. Empty without a review to count.
 *
 * @returns {Record<string, import("./readoutShape").Readout>} by action id
 */
export default function useDecisionReadouts() {
  const kind = useContext(IecExplorerContext)?.kind ?? null;
  const tally = useReviewTally();
  return useMemo(() => {
    if (!kind || UNCOUNTED_KINDS.has(kind)) return {};
    // Another list's counts, before this one's come: dashes, so the bar has
    // its rings from the start and nothing moves when the numbers come.
    const counted = tally.kind === kind ? tally : { ...tally, known: 0 };
    return Object.fromEntries(
      Object.entries(ACTION_DECISIONS).map(([action, decision]) => [
        action,
        decisionReadout(decision, counted),
      ]),
    );
  }, [kind, tally]);
}

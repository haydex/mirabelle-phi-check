/**
 * How far the review on screen has got: the exams that have a decision, of
 * all of them, from the same tally the review actions read (reviewTally).
 * For the button the review actions wait behind (EdgeHandles).
 */
import { formatCount, plural, shareOf } from "./readoutShape";
import { useReviewTally } from "./reviewTally";

const NO_REVIEW = Object.freeze({ value: "–", tip: "no review on screen" });

function decidedTip(decided, tally) {
  const parts = [
    `${plural(decided, "exam")} of ${formatCount(tally.total)} decided`,
  ];
  if (tally.known < tally.total) {
    parts.push(`${formatCount(tally.known)} checked so far`);
  }
  if (tally.current) parts.push("this exam is decided");
  return parts.join(" · ");
}

/** @returns {import("./readoutShape").Readout} */
export default function useDecidedReadout() {
  const tally = useReviewTally();
  if (!tally.kind || tally.total === 0) return NO_REVIEW;
  const decided = Object.values(tally.counts).reduce(
    (sum, count) => sum + count,
    0,
  );
  return {
    value: formatCount(decided),
    unit: `/${formatCount(tally.total)}`,
    share: shareOf(decided, tally.total),
    tone: "network",
    mark: Boolean(tally.current),
    tip: decidedTip(decided, tally),
  };
}

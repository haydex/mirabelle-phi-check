/**
 * The Mask / Review switch in the header: one pill whose knob carries the icon
 * of the step on screen, with that step's name beside it. A click anywhere on
 * it takes the exam on screen from Create a mask to Mask review, or back, and
 * in a review, every other exam with it (oneExamStep's switchWholeReview): one
 * exam alone is switched from its own small switch on the strip of exams. It
 * is a link, not a checkbox, because it opens another page: it can also be
 * opened in a new tab. It stands where the page title
 * would be (Header.css hides the title beside it), so the step the curator is
 * on always reads in full.
 *
 * It always shows. An exam with no processed mask still opens in Mask
 * review, which says there is nothing to review yet; the tooltip says so
 * beforehand. Whether a mask exists comes from the exam's masking status (see
 * the status order in lib/iecExplorerData.js): masked images exist from
 * process-complete on, and stay through accepted or rejected.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigation } from "react-router-dom";
import MaterialIcon from "@/components/MaterialIcon";
import { useSettings } from "@/features/settings/settingsStore";
import { describeError } from "@/lib/describeError";
import { STEP_ICONS } from "@/lib/stepIcons";
import { getMaskingDetails } from "@/masking";
import { keepsEachExamStep, switchWholeReview } from "./oneExamStep";

import "./MaskReviewSwitch.css";

const REVIEWABLE_STATUSES = new Set([
  "process-complete",
  "accepted",
  "rejected",
]);

/**
 * Where a mask or mask-review address is, or null on any other page. The
 * review routes mirror the mask routes under /mask/review, so the same exam,
 * VR and filters carry across and Next/Previous walk the same list.
 */
export function maskStepTarget(pathname) {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "mask") return null;
  const step = parts[1] === "review" ? "review" : "mask";
  const rest = parts.slice(step === "review" ? 2 : 1);
  const iecIndex = { iec: 1, vr: 2 }[rest[0]];
  if (!iecIndex) return null;
  const iec = rest[iecIndex];
  const tail = rest.join("/");
  return {
    step,
    vr: rest[0] === "vr" ? rest[1] : null,
    iec: iec && iec !== "*" ? iec : null,
    paths: { mask: `/mask/${tail}`, review: `/mask/review/${tail}` },
  };
}

/** true or false once the exam's masking status is known; null until then. */
function useHasMaskReview(iec) {
  const [answer, setAnswer] = useState(null);

  useEffect(() => {
    if (!iec) return undefined;
    let current = true;
    getMaskingDetails(iec)
      .then((details) => {
        if (!current) return;
        setAnswer({
          iec,
          hasReview: REVIEWABLE_STATUSES.has(details?.masking_status),
        });
      })
      .catch((error) => {
        // The mask page reports its own load failures; without a status the
        // tooltip just doesn't say whether a mask is ready.
        console.warn(
          "[MaskReviewSwitch] no masking status:",
          describeError(error),
        );
      });
    return () => {
      current = false;
    };
  }, [iec]);

  // Keyed on the exam, so moving to the next one never shows the last one's answer.
  return answer?.iec === iec ? answer.hasReview : null;
}

function reviewTip(hasReview) {
  if (hasReview === true) return "Switch to Review: check this exam's mask";
  if (hasReview === false) {
    return "Switch to Review (this exam has no mask to review yet)";
  }
  return "Switch to Review";
}

/** What a click does, said before it: in a review it moves every exam. */
function switchTip(target, hasReview) {
  const onReview = target.step === "review";
  if (target.vr && keepsEachExamStep()) {
    return onReview
      ? "Switch every exam in this review to Mask"
      : "Switch every exam in this review to Review";
  }
  return onReview
    ? "Switch to Mask: create or change the mask"
    : reviewTip(hasReview);
}

/**
 * The mask step on screen, or the one on its way: a page's data loads before
 * its address changes, and the knob shouldn't wait for it after a click.
 */
function useMaskStep() {
  const { pathname } = useLocation();
  const { location: next } = useNavigation();
  const current = maskStepTarget(pathname);
  return (current && next && maskStepTarget(next.pathname)) || current;
}

// The crossing under way, on any page's copy of the switch: the step it goes
// to, when a click asked for it, and when a switch began to show it (null
// until one does).
let crossing = null;
// Longer than a crossing at any motion setting (motion.css's --motion-enter).
const LONGEST_CROSSING_MS = 1000;
// A click whose page takes longer than this to come is no longer shown.
const LONGEST_WAIT_MS = 10000;

/** A click asked for the switch to cross to `step`. */
function noteCrossingAsked(step) {
  crossing = { to: step, askedAt: performance.now(), begunAt: null };
}

/** A switch has begun to show the crossing to `step`. */
function noteCrossingBegun(step) {
  crossing = {
    askedAt: null,
    ...crossing,
    to: step,
    begunAt: performance.now(),
  };
}

/**
 * For a switch that comes on `step`: how many milliseconds into the crossing
 * there it comes. 0 when a click asked for it and no switch has shown it yet
 * (the page came first); null when there is none to show.
 */
function crossingAge(step) {
  // No crossing yet: also on a page with no mask step, whose `step` is
  // undefined, as a missing crossing's `to` would be.
  if (!crossing || crossing.to !== step) return null;
  const now = performance.now();
  if (crossing.begunAt === null) {
    return now - crossing.askedAt < LONGEST_WAIT_MS ? 0 : null;
  }
  const age = now - crossing.begunAt;
  return age < LONGEST_CROSSING_MS ? Math.round(age) : null;
}

/** Notes when this switch begins to show a crossing: its own, or one asked. */
function useNotesCrossing(step) {
  const shown = useRef(null);
  useLayoutEffect(() => {
    const from = shown.current;
    shown.current = step;
    const crossed = from && step && from !== step;
    // `crossing &&`, not `?.`: with no crossing and no step (a page with no
    // mask step) both sides would be undefined, and so equal.
    const cameForIt =
      !from && crossing && crossing.to === step && !crossing.begunAt;
    if (crossed || cameForIt) noteCrossingBegun(step);
  }, [step]);
}

/**
 * How a switch moves. The one in the title bar's Navigation group comes anew
 * with each page, so a switch that has just come is one of two things:
 * "still", with nothing to show, or "arriving" in the middle of the crossing
 * the last page's switch began, which it carries on from `age` milliseconds
 * in. Once its own step changes it is "moving", and crosses by itself.
 *
 * @returns {{ motion: "still" | "arriving" | "moving", age: number | null }}
 */
function useSwitchMotion(step) {
  const [age] = useState(() => crossingAge(step));
  const [firstStep] = useState(step);
  const [hasMoved, setHasMoved] = useState(false);
  if (!hasMoved && step !== firstStep) setHasMoved(true);
  useNotesCrossing(step);
  if (hasMoved) return { motion: "moving", age: null };
  return { motion: age === null ? "still" : "arriving", age };
}

export default function MaskReviewSwitch() {
  const target = useMaskStep();
  const { motion, age } = useSwitchMotion(target?.step);
  // The tip names what the switch moves, which the Masking setting decides.
  useSettings();
  const onReview = target?.step === "review";
  // Only asked from the Mask step: the Review step is already showing it.
  const hasReview = useHasMaskReview(target && !onReview ? target.iec : null);

  if (!target) return null;
  const tip = switchTip(target, hasReview);

  return (
    <Link
      to={onReview ? target.paths.mask : target.paths.review}
      onClick={() => {
        noteCrossingAsked(onReview ? "mask" : "review");
        switchWholeReview(target);
      }}
      className="mask-review-switch"
      data-step={target.step}
      data-motion={motion}
      style={age === null ? undefined : { "--crossing-age": `${age}ms` }}
      aria-label={`${onReview ? "Review" : "Mask"} step. ${tip}`}
      data-tip={tip}
    >
      {/* Keyed by step, so the new icon and word each play their entrance. */}
      <span className="mask-review-knob">
        <span key={target.step} className="mask-review-icon">
          <MaterialIcon icon={onReview ? STEP_ICONS.review : STEP_ICONS.mask} />
        </span>
      </span>
      <span key={target.step} className="mask-review-label">
        {onReview ? "Review" : "Mask"}
      </span>
    </Link>
  );
}

/**
 * The Mask / Review switch in the header: one pill whose knob carries the icon
 * of the step on screen, with that step's name beside it. A click anywhere on
 * it takes the exam on screen from Create a mask to Mask review, or back. It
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
import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigation } from "react-router-dom";
import MaterialIcon from "@/components/MaterialIcon";
import { describeError } from "@/lib/describeError";
import { STEP_ICONS } from "@/lib/stepIcons";
import { getMaskingDetails } from "@/masking";
import { noteStepSwitch } from "./oneExamStep";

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

export default function MaskReviewSwitch() {
  const target = useMaskStep();
  const onReview = target?.step === "review";
  // Only asked from the Mask step: the Review step is already showing it.
  const hasReview = useHasMaskReview(target && !onReview ? target.iec : null);

  if (!target) return null;
  const tip = onReview
    ? "Switch to Mask: create or change the mask"
    : reviewTip(hasReview);

  return (
    <Link
      to={onReview ? target.paths.mask : target.paths.review}
      onClick={() => noteStepSwitch(target)}
      className="mask-review-switch"
      data-step={target.step}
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

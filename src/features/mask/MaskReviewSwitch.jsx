/**
 * The "Mask | Review" switch in the header: one click takes the exam on screen
 * from Create a mask to Mask review and back. It stands where the page title
 * would be (Header.css hides the title beside it), so the step the curator is
 * on always reads in full.
 *
 * Both steps always show. An exam with no processed mask still opens in Mask
 * review, which says there is nothing to review yet; the tooltip says so
 * beforehand. Whether a mask exists comes from the exam's masking status (see
 * the status order in lib/iecExplorerData.js): masked images exist from
 * process-complete on, and stay through accepted or rejected.
 */
import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import MaterialIcon from "@/components/MaterialIcon";
import { describeError } from "@/lib/describeError";
import { getMaskingDetails } from "@/masking";

import "./MaskReviewSwitch.css";

const REVIEWABLE_STATUSES = new Set([
  "process-complete",
  "accepted",
  "rejected",
]);

const STEPS = [
  { key: "mask", label: "Mask", icon: "edit_square" },
  { key: "review", label: "Review", icon: "fact_check" },
];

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
  if (hasReview === true) return "Review this exam's mask";
  if (hasReview === false) {
    return "Open Mask review (this exam has no mask to review yet)";
  }
  return "Open Mask review";
}

export default function MaskReviewSwitch() {
  const { pathname } = useLocation();
  const target = maskStepTarget(pathname);
  // Only asked from the Mask step: the Review step is already showing it.
  const hasReview = useHasMaskReview(
    target?.step === "mask" ? target.iec : null,
  );

  if (!target) return null;
  const tips = {
    mask: "Create or change the mask",
    review: reviewTip(hasReview),
  };

  return (
    <nav className="mask-review-switch" aria-label="Masking step">
      {STEPS.map(({ key, label, icon }) =>
        key === target.step ? (
          <span
            key={key}
            className="mask-review-step"
            aria-current="page"
            data-tip={`${label} (the step on screen)`}
          >
            <MaterialIcon icon={icon} />
            <span className="mask-review-step-label">{label}</span>
          </span>
        ) : (
          <Link
            key={key}
            to={target.paths[key]}
            className="mask-review-step"
            aria-label={tips[key]}
            data-tip={tips[key]}
          >
            <MaterialIcon icon={icon} />
            <span className="mask-review-step-label">{label}</span>
          </Link>
        ),
      )}
    </nav>
  );
}

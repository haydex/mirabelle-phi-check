/**
 * "Review mask": on a Create-a-mask page, opens the same exam in Mask review
 * once it has a mask to review. It sits in the header beside the page title.
 *
 * Whether a review exists comes from the exam's masking status (see the
 * status order in lib/iecExplorerData.js): masked images exist from
 * process-complete on, and stay through accepted or rejected. Before that,
 * Mask review would open empty, so the link isn't shown.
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

/**
 * The exam open on a mask page and its Mask review address, or null on any
 * other page. The review routes mirror the mask routes under /mask/review,
 * so a VR keeps its filters and Next/Previous walk the same list there.
 */
export function maskReviewTarget(pathname) {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "mask") return null;
  const iecIndex = { iec: 2, vr: 3 }[parts[1]];
  const iec = iecIndex && parts[iecIndex];
  if (!iec || iec === "*") return null;
  return { iec, path: `/mask/review/${parts.slice(1).join("/")}` };
}

function useHasMaskReview(iec) {
  const [reviewableIec, setReviewableIec] = useState(null);

  useEffect(() => {
    if (!iec) return undefined;
    let current = true;
    getMaskingDetails(iec)
      .then((details) => {
        if (current && REVIEWABLE_STATUSES.has(details?.masking_status)) {
          setReviewableIec(iec);
        }
      })
      .catch((error) => {
        // The mask page reports its own load failures; without a status the
        // link just stays hidden.
        console.warn(
          "[MaskReviewSwitch] no masking status:",
          describeError(error),
        );
      });
    return () => {
      current = false;
    };
  }, [iec]);

  // Keyed on the exam, so moving to the next one never shows the last one's link.
  return Boolean(iec) && reviewableIec === iec;
}

export default function MaskReviewSwitch() {
  const { pathname } = useLocation();
  const target = maskReviewTarget(pathname);
  const hasReview = useHasMaskReview(target?.iec ?? null);

  if (!target || !hasReview) return null;
  return (
    <Link
      to={target.path}
      className="mask-review-switch"
      data-tip="Open this exam in Mask review"
    >
      <MaterialIcon icon="fact_check" />
      <span>Review mask</span>
    </Link>
  );
}

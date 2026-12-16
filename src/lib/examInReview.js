/**
 * Opens an exam inside its visual review, so the Navigation panel has the
 * review's other exams. For the loaders of the pages that open one DICOM exam
 * alone ("/mask/iec/7"): they run before the viewer is on screen, so the exam
 * isn't loaded twice and no mask in progress is lost.
 *
 * The review's page may not list the exam: Mask lists only the exams flagged
 * for masking. It opens there all the same, and Next goes to the first one
 * listed.
 */
import { redirect } from "react-router-dom";

import { numberId, viewerPathOf } from "@/features/explorer/explorerPlaces";
import { moveExplorerReturn } from "@/features/explorer/explorerReturn";
import { describeError } from "@/lib/describeError";
import { getDicomDetails } from "@/visualreview";

/**
 * A redirect to the exam in its review, or null to open it alone: it has no
 * review, or Posda couldn't say. The exam's own page reports a failure.
 *
 * @param {string} workflow "review", "mask" or "check"
 * @param {string} iec
 * @returns {Promise<Response | null>}
 */
export async function redirectToReview(workflow, iec) {
  let vr;
  try {
    const details = await getDicomDetails(iec);
    vr = numberId(details?.visual_review_instance_id);
  } catch (error) {
    console.warn(
      "[examInReview] couldn't look up the exam's review:",
      describeError(error),
    );
    return null;
  }
  if (!vr) return null;
  const alone = { scope: "exam", format: "dicom", workflow, id: iec };
  moveExplorerReturn(alone, { ...alone, vr });
  return redirect(viewerPathOf({ ...alone, vr }));
}

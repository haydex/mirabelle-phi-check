/**
 * Where a review or exam number typed in the Navigation panel opens
 * (components/NavigationNumber). The number is checked on Posda first, so a
 * wrong one leaves the curator on the exam they were on.
 */
import { numberId, viewerPathOf } from "@/features/explorer/explorerPlaces";
import { getExamIds } from "@/features/explorer/reviewDirectory";
import { getRowInfo } from "@/lib/iecExplorerData";

/**
 * The one number in what was typed or pasted ("1998", "IEC 1607568"), or null
 * when it holds none, or several (an address), which could mean either.
 *
 * @param {string} text
 * @returns {string | null}
 */
export function numberIn(text) {
  const numbers = text.match(/\d+/g) ?? [];
  return numbers.length === 1 ? numberId(numbers[0]) : null;
}

/**
 * The review's page in this workflow, or null when it has no exams there. The
 * page itself picks the exam: the last one the curator was on, or the first.
 *
 * @param {{ format: string, workflow: string }} page the page on screen
 * @param {string} id
 * @returns {Promise<string | null>}
 */
export async function findReviewPath({ format, workflow }, id) {
  const place = { scope: "vr", format, workflow, id };
  const exams = await getExamIds(place, { fresh: true });
  return exams.length > 0 ? viewerPathOf(place) : null;
}

/**
 * The exam's page in this workflow: inside its review, or on its own
 * (`alone`) when it has none. Rejects when Posda has no such exam. Posda
 * doesn't say which review a NIfTI file is in.
 *
 * @param {{ format: string, workflow: string }} page the page on screen
 * @param {string} id
 * @returns {Promise<{ path: string, alone: boolean }>}
 */
export async function findExamPath({ format, workflow }, id) {
  const kind = format === "nifti" ? "nifti" : "dicom-review";
  const { reviewId } = await getRowInfo(kind, id, { urgent: true });
  const vr = numberId(reviewId);
  const place = { scope: "exam", format, workflow, id, vr };
  return { path: viewerPathOf(place), alone: !vr };
}

/**
 * Finds other series a curator may want beside the one under review.
 *
 * No endpoint lists a study's IECs, so this combines two approximations: series
 * sharing the frame of reference, which different DBT views may not, and the
 * IECs nearest this one in the visual review, kept if they're the same patient
 * and modality. Neither has been checked against a real visual review, so the
 * panel also takes an IEC number, for anything this misses.
 */

import { describeError } from "@/lib/describeError";
import { getIECsForDicomVR, getOtherIECsForFOR } from "@/utilities";
import { getDicomDetails } from "@/visualreview";

// IECs checked on each side of this one, each a separate request.
const NEIGHBOURS_EACH_SIDE = 6;

function nearestIecs(allIecs, iec) {
  const position = allIecs.findIndex((id) => String(id) === String(iec));
  if (position < 0) return [];
  return allIecs
    .slice(
      Math.max(position - NEIGHBOURS_EACH_SIDE, 0),
      position + NEIGHBOURS_EACH_SIDE + 1,
    )
    .filter((id) => String(id) !== String(iec));
}

const describeSeries = ({
  image_equivalence_class_id,
  series_description,
}) => ({
  iec: image_equivalence_class_id,
  description: series_description ?? "",
});

async function seriesInFrameOfReference(iec, modality) {
  const series = await getOtherIECsForFOR(iec);
  return series.filter((item) => item.modality === modality);
}

async function neighbouringSeriesOfPatient(iec, details) {
  const { patient_id: patientId, modality } = details;
  if (!patientId) return [];
  const allIecs = await getIECsForDicomVR(details.visual_review_instance_id);
  const results = await Promise.allSettled(
    nearestIecs(allIecs, iec).map(getDicomDetails),
  );
  return results
    .filter((result) => result.status === "fulfilled")
    .map((result) => result.value)
    .filter(
      (item) => item.patient_id === patientId && item.modality === modality,
    );
}

// Either source can fail without costing the other's suggestions. Nothing from
// the responses goes in the log, as they can hold patient details.
async function suggestionsFrom(request) {
  try {
    return await request;
  } catch (error) {
    console.warn("[linkableSeries] couldn't list series", describeError(error));
    return [];
  }
}

/**
 * Other series to offer for the linked pane.
 *
 * @param {string|number} iec the series under review
 * @param {object} details its /iecs/:iec/info
 * @returns {Promise<{iec: number, description: string}[]>}
 */
export async function findLinkableSeries(iec, details) {
  const [sameFrame, neighbours] = await Promise.all([
    suggestionsFrom(seriesInFrameOfReference(iec, details.modality)),
    suggestionsFrom(neighbouringSeriesOfPatient(iec, details)),
  ]);
  const byIec = new Map(
    [...sameFrame, ...neighbours]
      .map(describeSeries)
      .map((series) => [series.iec, series]),
  );
  return [...byIec.values()];
}

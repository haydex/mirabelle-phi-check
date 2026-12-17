/**
 * The orders the IEC Explorer can show its exams in. Only the grid follows
 * them: Previous and Next, and the list bar, keep the review's own order.
 */
import { useMemo } from "react";

import { examOpenTimes } from "@/features/explorer/recentPlaces";
import { getCachedSizeEstimate } from "@/lib/iecExplorerData";
import { getLoadedExamSizeBytes } from "@/lib/loadedExams";
import { parsePosdaTime } from "@/lib/whoWhen";

export const REVIEW_ORDER = "review";

// `value` reads what an exam is ordered by: a number, null when it has none
// (it then goes last), or undefined while its details haven't arrived.
// `needsDetails` orders are left out for NIfTI files, whose details have
// neither a size nor a review time.
export const EXAM_ORDERS = Object.freeze({
  [REVIEW_ORDER]: {
    label: "Review order",
    icon: "format_list_numbered",
    title: "As the review lists them",
  },
  opened: {
    label: "Recently opened",
    icon: "history",
    title: "The exams opened last in this browser first",
    value: ({ openedAt }) => openedAt ?? null,
  },
  reviewed: {
    label: "Recently reviewed",
    icon: "rate_review",
    title: "The exams whose review status was set last first, by anyone",
    needsDetails: true,
    value: ({ info }) =>
      info ? (parsePosdaTime(info.reviewedAt)?.getTime() ?? null) : undefined,
  },
  largest: {
    label: "Largest first",
    icon: "south",
    title:
      "By size in memory. Exams not seen yet go by their number of images; choose it again to use the sizes found since",
    needsDetails: true,
    value: sizeToOrderBy,
  },
  smallest: {
    label: "Smallest first",
    icon: "north",
    title:
      "By size in memory. Exams not seen yet go by their number of images; choose it again to use the sizes found since",
    needsDetails: true,
    ascending: true,
    value: sizeToOrderBy,
  },
});

/** The orders a list of `kind` can be shown in. */
export function ordersFor(kind) {
  return Object.keys(EXAM_ORDERS).filter(
    (order) => kind !== "nifti" || !EXAM_ORDERS[order].needsDetails,
  );
}

// An exam's size isn't known until its thumbnail has been drawn. Until then
// its place comes from its image count and a usual image of its modality.
// Never shown as a size.
const USUAL_IMAGE_BYTES = { MR: 256 * 256 * 2, PT: 200 * 200 * 2 };
const LARGE_XRAY_BYTES = 3000 * 2500 * 2;
["CR", "DX", "MG"].forEach((modality) => {
  USUAL_IMAGE_BYTES[modality] = LARGE_XRAY_BYTES;
});
const DEFAULT_IMAGE_BYTES = 512 * 512 * 2;

function sizeToOrderBy({ id, info }) {
  const known = getLoadedExamSizeBytes(id) || getCachedSizeEstimate(id);
  if (known) return known;
  if (!info) return undefined;
  if (!info.count) return null;
  return info.count * (USUAL_IMAGE_BYTES[info.modality] ?? DEFAULT_IMAGE_BYTES);
}

/**
 * `ids` in the chosen order. Exams with the same value, or none, keep the
 * review's order.
 *
 * An exam's value is held from when it's first known, so tiles don't move as
 * exams are opened and rated or sizes land. A new `refreshKey` reads them all
 * again.
 *
 * @param {object} options
 * @param {string} options.kind the list's name in lib/iecExplorerData
 * @param {string[]} options.ids the exams to show, in the review's order
 * @param {string} options.order a key of EXAM_ORDERS
 * @param {(id: string) => object | null} options.infoFor an exam's row
 * @param {(id: string) => boolean} options.awaitsDetails whether a row not
 *   here yet is on its way; the others stay where they are when it comes
 * @param {unknown} options.refreshKey compared by identity
 * @returns {string[]}
 */
export function useExamOrder({
  kind,
  ids,
  order,
  infoFor,
  awaitsDetails,
  refreshKey,
}) {
  const held = useMemo(
    () => ({
      values: new Map(),
      openTimes: examOpenTimes(kind === "nifti" ? "nifti" : "dicom"),
    }),
    // A new order or refreshKey starts again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, order, refreshKey],
  );
  return useMemo(() => {
    const { value: readValue, ascending = false } = EXAM_ORDERS[order];
    if (!readValue) return ids;
    const valueOf = (id) => {
      if (held.values.has(id)) return held.values.get(id);
      const openedAt = held.openTimes.get(id);
      const value = readValue({ id, info: infoFor(id), openedAt });
      if (value === undefined && awaitsDetails(id)) return null;
      held.values.set(id, value ?? null);
      return value ?? null;
    };
    return sortByValue(ids, valueOf, ascending);
  }, [ids, order, infoFor, awaitsDetails, held]);
}

function sortByValue(ids, valueOf, ascending) {
  const values = new Map(ids.map((id) => [id, valueOf(id)]));
  // Array.prototype.sort keeps equal items in the order they came.
  return [...ids].sort((a, b) => {
    const first = values.get(a);
    const second = values.get(b);
    if (first === null || second === null) {
      return (first === null) - (second === null);
    }
    return ascending ? first - second : second - first;
  });
}

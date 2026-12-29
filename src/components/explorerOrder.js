/**
 * The orders the IEC Explorer can show its exams in. In the viewer the title
 * bar's strip of exams and First, Last, Next and Previous follow the order
 * too (components/explorerShown); the list bar keeps the review's own.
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
// Shown only as an estimate, by the library's Largest list.
const USUAL_IMAGE_BYTES = { MR: 256 * 256 * 2, PT: 200 * 200 * 2 };
const LARGE_XRAY_BYTES = 3000 * 2500 * 2;
["CR", "DX", "MG"].forEach((modality) => {
  USUAL_IMAGE_BYTES[modality] = LARGE_XRAY_BYTES;
});
const DEFAULT_IMAGE_BYTES = 512 * 512 * 2;

/**
 * An exam's size in memory: measured if it has been, else worked out from
 * `info.count` images of `info.modality`. Undefined without `info`, null
 * for an exam with no images.
 */
export function sizeToOrderBy({ id, info }) {
  const known = getLoadedExamSizeBytes(id) || getCachedSizeEstimate(id);
  if (known) return known;
  if (!info) return undefined;
  if (!info.count) return null;
  return info.count * (USUAL_IMAGE_BYTES[info.modality] ?? DEFAULT_IMAGE_BYTES);
}

function newHold(format) {
  return { values: new Map(), openTimes: examOpenTimes(format) };
}

// The values a walked list was last sorted by, by `holdName` and order. They
// outlast the explorer: each exam page has its own, and Mask and Mask review
// are two pages, so Next from an exam on one step to an exam on the other
// starts a new explorer. Reading the values again there moved the exam just
// opened to the front of "Recently opened", and Next then went back to the
// exam before it.
const MOST_WALKS_HELD = 4;
const walkHolds = new Map();

function walkHold(key, format) {
  if (!walkHolds.has(key)) {
    walkHolds.set(key, newHold(format));
    if (walkHolds.size > MOST_WALKS_HELD) {
      walkHolds.delete(walkHolds.keys().next().value);
    }
  }
  return walkHolds.get(key);
}

/**
 * Forgets the values the walked lists were sorted by, so the next draw sorts
 * from what is known now. For the curator's own asks: an order chosen (the
 * same one again too), or the explorer opened or folded.
 */
export function sortWalksAgain() {
  walkHolds.clear();
}

/**
 * `ids` in the chosen order. Exams with the same value, or none, keep the
 * review's order.
 *
 * An exam's value is held from when it's first known, so tiles don't move as
 * exams are opened and rated or sizes land. A new `refreshKey` reads them all
 * again; a list with a `holdName` keeps them until sortWalksAgain.
 *
 * @param {object} options
 * @param {string} options.kind the list's name in lib/iecExplorerData
 * @param {string[]} options.ids the exams to show, in the review's order
 * @param {string} options.order a key of EXAM_ORDERS
 * @param {(id: string) => object | null} options.infoFor an exam's row
 * @param {(id: string) => boolean} options.awaitsDetails whether a row not
 *   here yet is on its way; the others stay where they are when it comes
 * @param {unknown} options.refreshKey compared by identity
 * @param {string | null} [options.holdName] names a list that Next and
 *   Previous walk (the viewer's): its values are also kept from one explorer
 *   to the next
 * @returns {string[]}
 */
export function useExamOrder({
  kind,
  ids,
  order,
  infoFor,
  awaitsDetails,
  refreshKey,
  holdName = null,
}) {
  const format = kind === "nifti" ? "nifti" : "dicom";
  const held = useMemo(
    () =>
      holdName === null
        ? newHold(format)
        : walkHold(`${holdName}|${order}`, format),
    // A new order or refreshKey starts again, or finds the walk's values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [format, order, refreshKey, holdName],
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

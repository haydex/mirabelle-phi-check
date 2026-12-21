import { useEffect, useState, useSyncExternalStore } from "react";

import { formatSize } from "@/components/IecExplorer";
import { examTypeOf } from "@/lib/examType";
import {
  getCachedSizeEstimate,
  getRowInfo,
  getSizeEstimatesVersion,
  peekRowInfo,
  subscribeSizeEstimates,
} from "@/lib/iecExplorerData";
import {
  getLoadedExamIds,
  getLoadedExamSizeBytes,
  subscribeLoadedExams,
} from "@/lib/loadedExams";

/**
 * An exam's row as the IEC Explorer knows it, or null until it is known. The
 * explorer asks for every exam of the review through the same cache, so an
 * exam in view only moves to the front of that queue.
 */
function useListedRow(kind, id) {
  const [answer, setAnswer] = useState(null);
  useEffect(() => {
    // A page with no list (a single exam) has no row to ask for.
    if (!kind || id == null) return undefined;
    let current = true;
    getRowInfo(kind, id, { urgent: true }).then(
      (info) => current && setAnswer({ kind, id, info }),
      () => {
        // Logged by the data layer. The facts stay dashes.
      },
    );
    return () => {
      current = false;
    };
  }, [kind, id]);
  const isForThisExam = answer?.kind === kind && answer.id === id;
  return isForThisExam ? answer.info : peekRowInfo(kind, id);
}

/** The exact size once the exam is loaded; a ~estimate before that. */
function sizeLabelOf(id) {
  const loaded = formatSize(getLoadedExamSizeBytes(id));
  if (loaded) return loaded;
  const estimate = formatSize(getCachedSizeEstimate(id));
  return estimate ? `~${estimate}` : null;
}

function imagesLabel(count) {
  if (count == null) return null;
  return `${count.toLocaleString()} ${count === 1 ? "image" : "images"}`;
}

/**
 * Draws the caller again as exam sizes become known: estimates, then loaded
 * exams. Called once by a list, so each exam in it needn't subscribe.
 */
export function useExamSizeUpdates() {
  useSyncExternalStore(subscribeSizeEstimates, getSizeEstimatesVersion);
  useSyncExternalStore(subscribeLoadedExams, getLoadedExamIds);
}

/**
 * What a strip of exams says about one: its type (Volume, Stack…), its
 * modality (CT, MR…), its number of images (as a number and as words) and its
 * size, each null until known.
 *
 * @param {string} kind the list's kind (lib/iecExplorerData)
 * @param {string} id
 * @returns {{ type: { label: string, icon: string, title: string } | null,
 *   modality: string | null, count: number | null, images: string | null,
 *   size: string | null }}
 */
export default function useExamFacts(kind, id) {
  const info = useListedRow(kind, id);
  return {
    type: examTypeOf(info),
    modality: info?.modality ?? null,
    count: info?.count ?? null,
    images: imagesLabel(info?.count),
    size: sizeLabelOf(id),
  };
}

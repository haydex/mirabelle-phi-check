import { useEffect, useState } from "react";
import { useSelector } from "react-redux";

import { examLoadShare, learnExamImages } from "@/lib/examLoadShare";
import { getLoadingDetail } from "@/lib/loadingProgress";

// Slices arrive many a second; the bars need not keep up with each one.
const READ_EVERY_MS = 400;

// Whole percents: a bar a few pixels tall shows no finer step, and it keeps
// the strip from drawing again for every slice.
const rounded = (share) => Math.round(share * 100) / 100;

/**
 * The open exam's share while nothing held can tell yet (a stack whose list
 * of images hasn't arrived, a file being read): the loading line's own
 * percentage, which is this exam's while it loads.
 */
function shareBeingLoaded(isLoading) {
  const percent = isLoading ? getLoadingDetail()?.percent : null;
  return percent == null ? null : percent / 100;
}

function readShares(kind, ids, current, isLoading) {
  return ids.map((id) => {
    const held = examLoadShare(kind, id);
    const share =
      held ?? (id === current ? shareBeingLoaded(isLoading) : null) ?? 0;
    return rounded(share);
  });
}

const sameNumbers = (a, b) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

/**
 * How much of each of these exams is in memory, 0 to 1, read a few times a
 * second while they are shown (lib/examLoadShare).
 *
 * @param {string} kind the list's kind (lib/iecExplorerData)
 * @param {string[]} ids the exams shown
 * @param {string} current the open exam
 * @returns {Map<string, number>}
 */
export default function useExamLoadShares(kind, ids, current) {
  const isLoading = useSelector((state) => state.options.loading);
  const [shares, setShares] = useState(() => ({ ids, values: [] }));
  const idsKey = ids.join(" ");

  useEffect(() => {
    if (current) learnExamImages(kind, current);
  }, [kind, current]);

  useEffect(() => {
    const read = () => {
      const values = readShares(kind, ids, current, isLoading);
      setShares((last) =>
        last.ids === ids && sameNumbers(last.values, values)
          ? last
          : { ids, values },
      );
    };
    read();
    const timer = setInterval(read, READ_EVERY_MS);
    return () => clearInterval(timer);
    // idsKey stands for ids: the list is a new array on every draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, idsKey, current, isLoading]);

  return new Map(
    shares.ids.map((id, index) => [id, shares.values[index] ?? 0]),
  );
}

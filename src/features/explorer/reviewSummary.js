/**
 * Small pieces the Explorer's pages share: a review's counts in words, and
 * hooks for the facts that arrive after a card or page is already showing.
 */
import { useEffect, useRef, useState } from "react";

const plural = (count, one, many) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

const MAX_MODALITIES = 3;

function modalitiesInWords(modalities) {
  if (!modalities?.length) return null;
  const names = modalities.map(({ modality }) => modality);
  const shown = names.slice(0, MAX_MODALITIES).join(", ");
  const more = names.length - MAX_MODALITIES;
  return more > 0 ? `${shown} +${more}` : shown;
}

/**
 * A review's counts (reviewDirectory.getReviewCounts) as one line: "60 exams
 * · 12 reviewed · CT, MR". Null until they have loaded.
 *
 * @param {"dicom" | "nifti"} format
 * @param {{ exams: number, reviewed: number | null, modalities: object[] } | null} counts
 * @returns {string | null}
 */
export function reviewSummary(format, counts) {
  if (!counts) return null;
  if (format === "nifti") {
    return `${plural(counts.exams, "file", "files")} waiting`;
  }
  return [
    plural(counts.exams, "exam", "exams"),
    counts.reviewed != null && `${counts.reviewed.toLocaleString()} reviewed`,
    modalitiesInWords(counts.modalities),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The share of a review's exams that are rated, 0 to 1, or null if unknown. */
export function reviewedShare(counts) {
  if (!counts?.exams || counts.reviewed == null) return null;
  return Math.min(1, counts.reviewed / counts.exams);
}

/** `count` ids spread evenly over a list, the first always among them. */
export function spreadOver(ids, count) {
  if (ids.length <= count) return ids;
  const step = (ids.length - 1) / (count - 1);
  return Array.from(
    { length: count },
    (_, index) => ids[Math.round(index * step)],
  );
}

/**
 * What `ask()` resolves to: undefined while it's on its way, and null if it
 * fails or there's nothing to tell. These are extras a page shows only when
 * it has them. `ask` may return null for "nothing to ask". It is asked
 * again when `deps` change.
 */
export function usePromised(ask, deps) {
  const [answer, setAnswer] = useState(undefined);
  useEffect(() => {
    let current = true;
    setAnswer(undefined);
    Promise.resolve(ask()).then(
      (value) => {
        if (current) setAnswer(value ?? null);
      },
      () => {
        // The request's own module forgets a failure, so it's asked again.
        if (current) setAnswer(null);
      },
    );
    return () => {
      current = false;
    };
    // `ask` is new on every render; `deps` say when its answer can change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return answer;
}

// A card asks for its facts and pictures once it has stayed in view this
// long, so scrolling past a long list doesn't ask for every card on the way.
const SEEN_AFTER_MS = 200;

/**
 * Whether an element has been on screen yet. Returns `[ref, seen]`: `seen`
 * turns true once, after the element has stayed in view for a moment.
 */
export function useSeenOnScreen() {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || seen) return undefined;
    let timer = null;
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(timer);
      if (entry.isIntersecting) {
        timer = setTimeout(() => setSeen(true), SEEN_AFTER_MS);
      }
    });
    observer.observe(element);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [seen]);

  return [ref, seen];
}

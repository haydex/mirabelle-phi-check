import { useEffect, useRef, useSyncExternalStore } from "react";
import { useSelector } from "react-redux";
import { useLocation } from "react-router-dom";

import { useSettings, settingValue } from "@/features/settings/settingsStore";

/**
 * The slideshow of a visual review: Next by itself, a few seconds after each
 * exam has loaded (or has opened, with the setting "Move on while loading"),
 * and from the last exam back to the first, until the
 * curator pauses it. Paused until the curator presses Play.
 *
 * Whether it is playing is kept here and not in the Navigation panel, which
 * is mounted again for every exam. It is kept per review, so leaving for
 * another review doesn't carry it along, and only in memory, so a reload
 * never starts walking the list by itself.
 */
let playingReview = null;
const listeners = new Set();

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setPlayingReview(review) {
  if (review === playingReview) return;
  playingReview = review;
  listeners.forEach((listener) => listener());
}

/**
 * "/review/dicom/vr/1515/iec/7" is the review "/review/dicom/vr/1515". The
 * Mask and Review steps of one VR are one review: with "Each exam", Next can
 * move from "/mask/vr/1515/…" to "/mask/review/vr/1515/…", and the slideshow
 * must keep playing across it.
 */
function reviewOf(pathname) {
  const match = pathname.match(/^(.*?\/vr\/[^/]+)/);
  return match ? match[1].replace("/mask/review/vr/", "/mask/vr/") : null;
}

function subscribeTabVisibility(listener) {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}

function useTabHidden() {
  return useSyncExternalStore(subscribeTabVisibility, () => document.hidden);
}

/**
 * Calls `advance` once the wait is over. The wait starts again whenever
 * `waiting` comes back on, so a hidden tab or a slow exam never eats into it.
 */
function useAdvanceAfter(waiting, milliseconds, advance) {
  // The page hands a new onNext on every render; the timer keeps to its wait.
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => advanceRef.current(), milliseconds);
    return () => clearTimeout(timer);
  }, [waiting, milliseconds]);
}

/**
 * The slideshow of the review on screen.
 *
 * @param {object} exam
 * @param {string | null} exam.examId the exam on screen
 * @param {boolean} exam.hasNext
 * @param {() => void} exam.onNext the page's own Next
 * @param {(() => void) | null} exam.onRestart opens the first exam, or null
 *   where there is no other exam to go back to
 * @returns {{ playing: boolean, counting: boolean, seconds: number,
 *   toggle: () => void }} `counting` is true while the exam on screen is
 *   using up its seconds (it has loaded, and the tab is showing)
 */
export function useExamSlideshow({ examId, hasNext, onNext, onRestart }) {
  const review = reviewOf(useLocation().pathname);
  useSettings();
  const playing = useSyncExternalStore(
    subscribe,
    () => review !== null && playingReview === review,
  );
  const loading = useSelector((state) => state.options.loading);
  const hidden = useTabHidden();
  const seconds = settingValue("slideshowSeconds");
  // Off by default: a slow exam keeps its full seconds once it shows.
  const waitsForLoad = !settingValue("slideshowWhileLoading");

  const counting =
    playing && examId != null && !(waitsForLoad && loading) && !hidden;
  // The last exam gets its seconds too, then the list starts over. A list of
  // one exam has nowhere to go, so the slideshow stops there.
  const advance = () => {
    if (hasNext) onNext();
    else if (onRestart) onRestart();
    else setPlayingReview(null);
  };
  // Keyed by exam, so each one starts its own wait.
  useAdvanceAfter(counting ? examId : null, seconds * 1000, advance);

  return {
    playing,
    counting,
    seconds,
    toggle: () => setPlayingReview(playing ? null : review),
  };
}

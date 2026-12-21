import { useEffect, useRef, useState } from "react";

import { walkOf } from "@/features/explorer/explorerPlaces";
import { isFavoriteExam } from "@/features/explorer/favoritePlaces";
import {
  getReviewCounts,
  getReviewCreated,
  peekReviewCreated,
} from "@/features/explorer/reviewDirectory";
import { reviewedShare } from "@/features/explorer/reviewSummary";
import { describeError } from "@/lib/describeError";
import { getRowInfo, peekRowInfo, statusKind } from "@/lib/iecExplorerData";
import { parsePosdaTime } from "@/lib/whoWhen";

/*
 * The home Explorer box's filters: format, status, who, when and favorites.
 * "Favorites" keeps the starred exams (features/explorer/favoritePlaces):
 * reviews have no star, so none shows while it is on.
 *
 * Who and when are an exam's last rating (Posda's update_user/update_date)
 * and a review's scheduling (visual_review_scheduler and its time): staff
 * usernames and days, nothing read from an exam. Posda tells neither for
 * NIfTI, so a NIfTI place shows only while those two are left on "any".
 */

export const FILTER_CHOICES = Object.freeze({
  format: [
    { key: "all", label: "All formats" },
    { key: "dicom", label: "DICOM" },
    { key: "nifti", label: "NIfTI" },
  ],
  status: [
    { key: "all", label: "Any status" },
    { key: "todo", label: "To do" },
    { key: "done", label: "Done" },
  ],
  who: [
    { key: "all", label: "Anyone" },
    { key: "mine", label: "Mine" },
  ],
  when: [
    { key: "all", label: "Any time" },
    { key: "today", label: "Today" },
    { key: "week", label: "Last 7 days" },
    { key: "older", label: "Older" },
  ],
  favorite: [
    { key: "all", label: "All" },
    { key: "only", label: "Favorites only" },
  ],
});

export const NO_FILTERS = Object.freeze({
  format: "all",
  status: "all",
  who: "all",
  when: "all",
  favorite: "all",
});

const DAY_MS = 24 * 60 * 60 * 1000;
// Coalesces the re-filters as many answers arrive together.
const REFILTER_DELAY_MS = 250;

/** Whether any filter that needs Posda's answers is on. */
export function needsFacts(filters) {
  return (
    filters.status !== "all" || filters.who !== "all" || filters.when !== "all"
  );
}

/** Whether who or when is on: those need every review's scheduler. */
export function needsWhoWhen(filters) {
  return filters.who !== "all" || filters.when !== "all";
}

function statusOfExam(place) {
  const { kind } = walkOf(place.format, place.workflow);
  const info = peekRowInfo(kind, place.id);
  const bucket = info ? statusKind(kind, info.status) : null;
  return {
    status: bucket && (bucket === "pending" ? "todo" : "done"),
    who: info?.reviewedBy ?? null,
    when: info?.reviewedAt ?? null,
  };
}

function statusOfReview(place, countsByKey, inProgress) {
  const created = peekReviewCreated(place.id);
  const share = reviewedShare(countsByKey.get(reviewKey(place)));
  let status = null;
  if (inProgress) status = "todo";
  else if (share != null) status = share >= 1 ? "done" : "todo";
  return { status, who: created?.who ?? null, when: created?.when ?? null };
}

function reviewKey(place) {
  return `${place.format}:${place.id}`;
}

/**
 * What the filters go by for one place: `{ status, who, when }`, each null
 * while unknown.
 */
function factsOf(place, countsByKey, inProgress) {
  return place.scope === "vr"
    ? statusOfReview(place, countsByKey, inProgress)
    : statusOfExam(place);
}

function isFavoritePlace(place) {
  return place.scope === "exam" && isFavoriteExam(place.format, place.id);
}

function whenBucket(text, now) {
  const date = parsePosdaTime(text);
  if (!date) return null;
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  if (date >= startOfToday) return "today";
  return now - date.getTime() <= 7 * DAY_MS ? "week" : "older";
}

function matchesWhen(choice, text, now) {
  if (choice === "all") return true;
  const bucket = whenBucket(text, now);
  if (!bucket) return false;
  // "Last 7 days" holds today as well.
  return choice === "week" ? bucket !== "older" : bucket === choice;
}

/**
 * A test for the places these filters let through. A fact Posda hasn't
 * told yet doesn't match, until it does.
 *
 * @param {typeof NO_FILTERS} filters
 * @param {{ username?: string | null, countsByKey: Map, inProgress?: boolean }} context
 */
export function filterTest(filters, { username, countsByKey, inProgress }) {
  const now = Date.now();
  const me = username?.toLowerCase() ?? null;
  return (place) => {
    if (filters.format !== "all" && place.format !== filters.format) {
      return false;
    }
    if (filters.favorite === "only" && !isFavoritePlace(place)) return false;
    if (!needsFacts(filters)) return true;
    const facts = factsOf(place, countsByKey, inProgress);
    if (filters.status !== "all" && facts.status !== filters.status) {
      return false;
    }
    if (filters.who === "mine") {
      if (!me || facts.who?.toLowerCase() !== me) return false;
    }
    return matchesWhen(filters.when, facts.when, now);
  };
}

function warn(what) {
  return (error) =>
    console.warn(`[homeFilters] ${what} didn't load:`, describeError(error));
}

/** Asks Posda what the filters need to know about one recent place. */
function askAbout(place, countsByKey, onAnswer) {
  if (place.scope !== "vr") {
    const { kind } = walkOf(place.format, place.workflow);
    if (peekRowInfo(kind, place.id)) return;
    getRowInfo(kind, place.id).then(onAnswer, warn("An exam's status"));
    return;
  }
  const key = reviewKey(place);
  if (!countsByKey.has(key)) {
    getReviewCounts(place.format, place.id).then((counts) => {
      countsByKey.set(key, counts);
      onAnswer();
    }, warn("A review's counts"));
  }
  if (place.format === "dicom" && !peekReviewCreated(place.id)) {
    getReviewCreated(place.id).then(onAnswer, warn("A review's scheduler"));
  }
}

/**
 * While a filter needs them, asks Posda about the recent places' statuses,
 * who and when. Returns `{ countsByKey, version }`: the reviews' counts, and
 * a number that changes as answers arrive, to filter again.
 */
export function useRecentFacts(places, active) {
  const countsByKey = useRef(new Map()).current;
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!active) return undefined;
    let current = true;
    let timer = null;
    const onAnswer = () => {
      if (!current || timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        if (current) setVersion((count) => count + 1);
      }, REFILTER_DELAY_MS);
    };
    places.forEach((place) => askAbout(place, countsByKey, onAnswer));
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [places, active, countsByKey]);

  return { countsByKey, version };
}

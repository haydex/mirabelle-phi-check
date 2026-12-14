import { useEffect, useState } from "react";

import { examLabel, numberId, walkOf } from "./explorerPlaces";
import {
  loadReviewActivities,
  lookUpNumber,
  peekReviewActivity,
} from "./reviewDirectory";

/*
 * The Explorer's search, shared by its library page and the home page's
 * Explorer box: the words a place is found by, a number looked up on Posda,
 * and the reviews' activity names learnt in the background.
 *
 * What is typed is never saved: it is held in memory for this visit only,
 * so no patient name or number can end up in storage or a setup file.
 */

// A number is looked up once typing has paused this long.
const LOOKUP_DELAY_MS = 350;
// The reviews' activities are asked for once the page has had this long to
// show its first cards.
const NAMES_DELAY_MS = 1500;

export function dicomReview(id) {
  return { scope: "vr", format: "dicom", workflow: "review", id };
}

/** The words a place can be found by: its number, its kind, its activity. */
export function searchTextOf(place) {
  const isReview = place.scope === "vr";
  return [
    place.id,
    place.format,
    isReview ? "vr review" : `exam ${examLabel(place.format)}`,
    walkOf(place.format, place.workflow)?.tab,
    isReview && place.format === "dicom" && peekReviewActivity(place.id),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

/** Whether a place is in `format` ("all" for any) and has every word typed. */
export function placeFilter(query, format) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (place) => {
    if (format !== "all" && place.format !== format) return false;
    const text = searchTextOf(place);
    return words.every((word) => text.includes(word));
  };
}

/**
 * What a number typed into the search box names on Posda: `{ id, places }`,
 * with `places` null while it's being looked up. `id` is null when the
 * search isn't a number.
 */
export function useNumberLookup(query) {
  const id = numberId(query);
  const [found, setFound] = useState({ id: null, places: null });

  useEffect(() => {
    setFound({ id, places: null });
    if (!id) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      lookUpNumber(id).then((places) => {
        if (current) setFound({ id, places });
      });
    }, LOOKUP_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [id]);

  return found.id === id ? found : { id, places: null };
}

/** The cards for what a number names, with the review an IEC belongs to. */
export function lookupCards(found) {
  return (found.places ?? []).flatMap((place) => {
    const cards = [{ place }];
    if (place.reviewId) {
      cards.push({
        place: dicomReview(place.reviewId),
        findExam: place.id,
        note: `Holds IEC ${place.id}`,
      });
    }
    return cards;
  });
}

/**
 * Learns which activity each listed review belongs to, and who scheduled it,
 * a little after the list shows, so a search by name covers every review and
 * not only the cards seen so far. The browser remembers them, so this is
 * quick after the first visit. Returns `{ version }`, which changes as names
 * arrive, for the list to filter and count again.
 */
export function useReviewNames(reviewIds) {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (reviewIds.length === 0) return undefined;
    let stop = null;
    const timer = setTimeout(() => {
      stop = loadReviewActivities(reviewIds, () =>
        setVersion((count) => count + 1),
      );
    }, NAMES_DELAY_MS);
    return () => {
      clearTimeout(timer);
      stop?.();
    };
  }, [reviewIds]);

  return { version };
}

// A search started somewhere else (the home page) for the library to open
// with. Memory only, taken once.
let handedSearch = null;

/** Opens the library next time on this search. */
export function handOverSearch(query) {
  handedSearch = query;
}

/** The search handed over, once, or null. */
export function takeHandedSearch() {
  const query = handedSearch;
  handedSearch = null;
  return query;
}

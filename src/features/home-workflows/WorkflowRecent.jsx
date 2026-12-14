import React, { useMemo } from "react";
import { Link } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import {
  examLabel,
  placeKey,
  viewerPathOf,
  walkOf,
} from "@/features/explorer/explorerPlaces";
import { CoverPicture } from "@/features/explorer/PlaceCard";
import { splitRecent, useRecentPlaces } from "@/features/explorer/recentPlaces";
import {
  getExamIds,
  getReviewCreated,
} from "@/features/explorer/reviewDirectory";
import {
  usePromised,
  useSeenOnScreen,
} from "@/features/explorer/reviewSummary";
import { getRowInfo } from "@/lib/iecExplorerData";
import { whoWhenLine, whoWhenShort } from "@/lib/whoWhen";

import "@/features/explorer/Explorer.css";

/*
 * A workflow tile's recent images: the reviews and exams this browser opened
 * lately in that workflow, each as one exam's picture, its number, and who
 * last touched it and when (a staff username and a day). Nothing read from
 * an exam is written; Safe Screenshot hides the pictures as it hides every
 * picture.
 */

// How many a tile shows, so they stay clear of its picture: a narrow tile
// has room beside it for two.
const SHOWN_ON_WIDE_TILE = 3;
const SHOWN_ON_NARROW_TILE = 2;

// Which of the Explorer's places each tile of workflows.js holds.
const TILE_WALKS = Object.freeze({
  dicom: { format: "dicom", workflow: "review" },
  nifti: { format: "nifti", workflow: "review" },
  mask: { format: "dicom", workflow: "mask" },
  check: { format: "dicom", workflow: "check" },
});

/**
 * The exam a place is pictured by once it is on screen: an exam's own, a
 * review's first. Undefined while that's unknown, null if there is none.
 */
function useExamToPicture(place, seen) {
  const isReview = place.scope === "vr";
  const examIds = usePromised(
    () => (seen && isReview ? getExamIds(place) : null),
    [seen, isReview, place.format, place.workflow, place.id],
  );
  if (!seen) return undefined;
  if (!isReview) return place.id;
  if (examIds === undefined) return undefined;
  return examIds?.[0] ?? null;
}

/**
 * Who scheduled a review, or last rated an exam, and when, once it is on
 * screen: `{ verb, who, when }`, or null while unknown. Posda says nothing
 * of the kind for NIfTI.
 */
function useWhoWhen(place, seen) {
  const isReview = place.scope === "vr";
  const { kind } = walkOf(place.format, place.workflow);
  const asks = seen && place.format === "dicom";
  const created = usePromised(
    () => (asks && isReview ? getReviewCreated(place.id) : null),
    [asks, isReview, place.id],
  );
  const info = usePromised(
    () => (asks && !isReview ? getRowInfo(kind, place.id) : null),
    [asks, isReview, kind, place.id],
  );
  if (isReview) return created ? { verb: "Created", ...created } : null;
  if (!info) return null;
  return { verb: "Reviewed", who: info.reviewedBy, when: info.reviewedAt };
}

function RecentPicture({ place, pictureRef, seen }) {
  const examId = useExamToPicture(place, seen);
  const { kind } = walkOf(place.format, place.workflow);
  return (
    <span ref={pictureRef} className="home-tile-recent__picture">
      {examId ? (
        <CoverPicture key={examId} kind={kind} id={examId} />
      ) : (
        <span
          className={`place-card__blank${
            examId === undefined ? " is-loading" : ""
          }`}
        >
          <MaterialIcon icon="image" />
        </span>
      )}
    </span>
  );
}

/**
 * One recent place: its picture and number, and who and when, opening where
 * it was left.
 */
function RecentItem({ place }) {
  const [pictureRef, seen] = useSeenOnScreen();
  const whoWhen = useWhoWhen(place, seen);
  const name = place.scope === "vr" ? "VR" : examLabel(place.format);
  const short = whoWhen && whoWhenShort(whoWhen);
  return (
    <li>
      <Link
        to={viewerPathOf(place)}
        className="home-tile-recent__item"
        title={(whoWhen && whoWhenLine(whoWhen)) || undefined}
      >
        <RecentPicture place={place} pictureRef={pictureRef} seen={seen} />
        <span className="home-tile-recent__name">
          {name} <strong>{place.id}</strong>
        </span>
        {short && <span className="home-tile-recent__who">{short}</span>}
      </Link>
    </li>
  );
}

/**
 * One labelled row of recent places, or nothing while it has none.
 */
function RecentRow({ title, label, places }) {
  if (places.length === 0) return null;
  return (
    <div className="home-tile-recent__row">
      <span className="home-tile-recent__title" aria-hidden="true">
        {title}
      </span>
      <ul aria-label={label}>
        {places.map((place) => (
          <RecentItem key={placeKey(place)} place={place} />
        ))}
      </ul>
    </div>
  );
}

/**
 * The images, then the VRs, opened lately in the workflow of `workflow`
 * (one of workflows.js), newest first, each in its own row. Nothing until
 * there are some.
 */
export default function WorkflowRecent({ workflow }) {
  const recent = useRecentPlaces();
  const walk = TILE_WALKS[workflow.id];
  const shown = workflow.wide ? SHOWN_ON_WIDE_TILE : SHOWN_ON_NARROW_TILE;
  const { images, reviews } = useMemo(
    () =>
      splitRecent(
        recent.filter(
          (place) =>
            place.format === walk?.format && place.workflow === walk?.workflow,
        ),
      ),
    [recent, walk],
  );
  if (images.length === 0 && reviews.length === 0) return null;
  return (
    <div className="home-tile-recent">
      <RecentRow
        title="Recent images"
        label={`Recent images in ${workflow.title}`}
        places={images.slice(0, shown)}
      />
      <RecentRow
        title="Recent VRs"
        label={`Recent VRs in ${workflow.title}`}
        places={reviews.slice(0, shown)}
      />
    </div>
  );
}

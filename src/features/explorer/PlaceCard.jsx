import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import ModalityChip from "@/components/ModalityChip";
import useFourViews from "@/hooks/useFourViews";
import {
  getCachedThumbnail,
  getRowInfo,
  getThumbnailFailure,
  requestThumbnail,
} from "@/lib/iecExplorerData";
import { examTypeOf } from "@/lib/examType";
import { whoWhenLine } from "@/lib/whoWhen";

import ExamSteps from "./ExamSteps";
import {
  examLabel,
  explorerPathOf,
  viewerPathOf,
  walkOf,
} from "./explorerPlaces";
import { FORMAT_LOOKS, SCOPE_ICONS, WORKFLOW_LOOKS } from "./explorerTones";
import { PlaceFavoriteStar } from "./FavoriteStar";
import { useCardChoice } from "./libraryChoice";
import { cardListOf, useCards3d } from "./preview/cards3d";
import CardHover3D from "./preview/CardHover3D";
import {
  getExamIds,
  getReviewActivity,
  getReviewCounts,
  getReviewCreated,
} from "./reviewDirectory";
import { reviewedShare, usePromised, useSeenOnScreen } from "./reviewSummary";

// A review's card shows this many of its exams, spread across the list.
const COVER_EXAMS = 4;

/** `count` ids spread evenly over a list, the first always among them. */
function spreadOver(ids, count) {
  if (ids.length <= count) return ids;
  const step = (ids.length - 1) / (count - 1);
  return Array.from(
    { length: count },
    (_, index) => ids[Math.round(index * step)],
  );
}

// The exams a card pictures: undefined until it has been seen and they are
// known, null if a review's list couldn't be asked for.
function coverExamIds(place, seen, examIds) {
  if (!seen) return undefined;
  if (place.scope === "exam") return [place.id];
  return examIds && spreadOver(examIds, COVER_EXAMS);
}

/**
 * One exam's thumbnail, drawn by the IEC Explorer's own queue. A volume's
 * becomes its four views once they are drawn, unless it is `oneOfSeveral`:
 * a review's cover is already four exams' pictures in one square.
 */
export function CoverPicture({ kind, id, oneOfSeveral = false }) {
  const [src, setSrc] = useState(() => getCachedThumbnail(kind, id));
  const fourViews = useFourViews(kind, id, Boolean(src) && !oneOfSeveral);
  const [failed, setFailed] = useState(() =>
    Boolean(getThumbnailFailure(kind, id)),
  );

  useEffect(() => {
    if (src) return undefined;
    return requestThumbnail(kind, id, (dataUrl, failure) => {
      if (dataUrl) setSrc(dataUrl);
      else if (failure) setFailed(true);
    });
  }, [kind, id, src]);

  if (src) return <img src={fourViews ?? src} alt="" draggable={false} />;
  return (
    <span className={`place-card__blank${failed ? "" : " is-loading"}`}>
      <MaterialIcon icon={failed ? "broken_image" : "image"} />
    </span>
  );
}

function cornerLook(isReview, previews) {
  if (isReview) return { icon: "arrow_forward", title: "Open this VR" };
  if (previews) return { icon: "picture_in_picture", title: "Preview" };
  return { icon: "open_in_new", title: "Open in the viewer" };
}

// `examIds` is undefined until the card's exams are known, and null if
// they couldn't be asked for. On top of the pictures: a tick once every
// exam is reviewed, and, while the pointer or the keyboard is on the card,
// its corner button: where it leads (a review's grid, or the viewer), or on
// a page that `previews`, the exam's preview. With `hover3d`, an exam's
// picture turns in 3D while the pointer rests on it. An exam's also has the
// star that makes it a favorite.
function Cover({ place, examIds, share, previews, hover3d, warm3d }) {
  const { kind } = walkOf(place.format, place.workflow);
  const isReview = place.scope === "vr";
  const corner = cornerLook(isReview, previews);
  return (
    <span className={`place-card__cover has-${examIds?.length || 1}`}>
      {examIds === undefined && (
        <span className="place-card__blank is-loading">
          <MaterialIcon icon="image" />
        </span>
      )}
      {(examIds === null || examIds?.length === 0) && (
        <span className="place-card__blank">
          <MaterialIcon icon={examIds ? "inbox" : "cloud_off"} />
        </span>
      )}
      {examIds?.map((id) => (
        <CoverPicture
          key={id}
          kind={kind}
          id={id}
          oneOfSeveral={examIds.length > 1}
        />
      ))}
      {hover3d && <CardHover3D kind={kind} id={place.id} warm={warm3d} />}
      {!isReview && <PlaceFavoriteStar place={place} />}
      {share === 1 && (
        <MaterialIcon
          icon="check_circle"
          className="place-card__done"
          title="Every exam is reviewed"
        />
      )}
      <MaterialIcon
        icon={corner.icon}
        className="place-card__go"
        title={corner.title}
      />
      {share != null && (
        <span className="place-card__progress" aria-hidden="true">
          <span style={{ width: `${share * 100}%` }} />
        </span>
      )}
    </span>
  );
}

/** A format or a workflow on a card: its icon and name in its colour. */
function Tag({ look, label }) {
  return (
    <span className={`place-card__tag explorer-tone is-${look.tone}`}>
      <MaterialIcon icon={look.icon} />
      {label}
    </span>
  );
}

/** What a review's card shows once it has been seen: its exams and counts. */
function useReviewFacts(place, seen) {
  const isReview = place.scope === "vr";
  const { format, workflow, id } = place;
  const examIds = usePromised(
    () => (seen && isReview ? getExamIds(place) : null),
    [seen, isReview, format, workflow, id],
  );
  const counts = usePromised(
    () => (seen && isReview ? getReviewCounts(format, id) : null),
    [seen, isReview, format, id],
  );
  const activity = usePromised(
    () =>
      seen && isReview && format === "dicom" ? getReviewActivity(id) : null,
    [seen, isReview, format, id],
  );
  // Posda says who scheduled a DICOM review; a NIfTI one it doesn't tell.
  const created = usePromised(
    () =>
      seen && isReview && format === "dicom" ? getReviewCreated(id) : null,
    [seen, isReview, format, id],
  );
  return { examIds, counts, activity, created };
}

/**
 * Who made the place what it is, and when: who scheduled a review, or who
 * last rated an exam. Null when Posda doesn't say.
 */
function bylineOf(place, created, examInfo) {
  if (place.scope === "vr") {
    return whoWhenLine({ verb: "Created", ...created });
  }
  return whoWhenLine({
    verb: "Reviewed",
    who: examInfo?.reviewedBy,
    when: examInfo?.reviewedAt,
  });
}

// What a review's card says on its first line's right: how many are
// reviewed, or for NIfTI, how many files are waiting.
function reviewCount(format, counts) {
  if (!counts) return null;
  if (format === "nifti") return `${counts.exams.toLocaleString()} waiting`;
  if (counts.reviewed == null) return counts.exams.toLocaleString();
  return `${counts.reviewed.toLocaleString()} / ${counts.exams.toLocaleString()}`;
}

/** What an exam's card shows once it has been seen: its series line. */
function useExamFacts(place, seen) {
  const isExam = place.scope === "exam";
  const { format, workflow, id } = place;
  const kind = walkOf(format, workflow)?.kind;
  return usePromised(
    () => (seen && isExam ? getRowInfo(kind, id, { urgent: true }) : null),
    [seen, isExam, kind, id],
  );
}

/** "Created by jsmith · 3 Dec 2026" under the card's line, when known. */
function Byline({ text }) {
  if (!text) return null;
  return (
    <span className="place-card__byline">
      <MaterialIcon icon="person" />
      {text}
    </span>
  );
}

/** How an exam opens (Volume, Stack, Tomo…), before its modality. */
function ExamType({ info }) {
  const type = examTypeOf(info);
  if (!type) return null;
  return (
    <span className="place-card__type" title={type.title}>
      <MaterialIcon icon={type.icon} />
      {type.label}
    </span>
  );
}

/**
 * One place of the Explorer's library as a card: up to four of its exams'
 * pictures, its kind as an icon in its format's colour, its number, and one
 * line about it (the review's activity, or the exam's series). A review opens as a grid of its exams; an exam opens
 * in its viewer, whose close button comes back to `from`.
 *
 * Its words come from Posda, so none of them are headings or buttons, which
 * a safe screenshot would show.
 *
 * @param {object} props
 * @param {object} props.place a place of explorerPlaces.js
 * @param {string} props.from the Explorer address the card is shown on
 * @param {string} [props.findExam] an exam for the review's grid to choose
 * @param {string} [props.note] a line of the Explorer's own about the place
 * @param {boolean} [props.steps] whether a DICOM exam's card also offers to
 *   review or mask it (ExamSteps)
 */
export default function PlaceCard({ place, from, findExam, note, steps }) {
  const [ref, seen] = useSeenOnScreen();
  const { examIds, counts, activity, created } = useReviewFacts(place, seen);
  const examInfo = useExamFacts(place, seen);
  const isReview = place.scope === "vr";
  const walk = walkOf(place.format, place.workflow);

  const coverIds = coverExamIds(place, seen, examIds);
  const to = isReview
    ? `${explorerPathOf(place)}${findExam ? `?exam=${findExam}` : ""}`
    : viewerPathOf(place);
  const tags = [
    place.format === "nifti" && {
      look: FORMAT_LOOKS.nifti,
      label: FORMAT_LOOKS.nifti.label,
    },
    place.workflow !== "review" && {
      look: WORKFLOW_LOOKS[place.workflow],
      label: walk.tab,
    },
  ].filter(Boolean);
  const line = isReview
    ? (note ?? activity)
    : (note ??
      (examInfo?.modality ? examInfo.description : examInfo?.secondary));

  const { previews, chosen, onClick } = useCardChoice(place, from);
  // A stack of separate images has no 3D to turn.
  const [cards3dOn] = useCards3d(cardListOf(from));
  const hover3d = cards3dOn && !isReview && examInfo?.volumetric !== false;

  const card = (
    <Link
      ref={ref}
      to={to}
      className={`place-card is-${place.scope} is-${place.format}${
        chosen ? " is-chosen" : ""
      }`}
      aria-current={chosen || undefined}
      onClick={onClick}
    >
      <Cover
        place={place}
        examIds={coverIds}
        share={reviewedShare(counts)}
        previews={previews}
        hover3d={hover3d}
        // Home's few cards make their 3D copies ahead, so hover is instant.
        warm3d={from === "/"}
      />
      <span className="place-card__body">
        <span className="place-card__head">
          <span
            className={`place-card__kind explorer-tone is-${
              FORMAT_LOOKS[place.format].tone
            }`}
          >
            <MaterialIcon icon={SCOPE_ICONS[place.scope]} />
          </span>
          <span className="place-card__name">
            {isReview ? "VR" : examLabel(place.format)}
            <span className="explorer-id">{place.id}</span>
          </span>
          {tags.map(({ look, label }) => (
            <Tag key={label} look={look} label={label} />
          ))}
          <span className="place-card__count">
            {isReview ? (
              reviewCount(place.format, counts)
            ) : (
              <>
                <ExamType info={examInfo} />
                <ModalityChip modality={examInfo?.modality} />
              </>
            )}
          </span>
        </span>
        <span className="place-card__note">{line}</span>
        <Byline text={bylineOf(place, created, examInfo)} />
      </span>
    </Link>
  );
  if (!steps || isReview || place.format !== "dicom") return card;
  return (
    <div className="place-card-frame">
      {card}
      <ExamSteps place={place} from={from} />
    </div>
  );
}

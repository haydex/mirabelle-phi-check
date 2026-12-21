import React from "react";
import { useLocation } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";

import { walkOfKind } from "./explorerPlaces";
import {
  examOfKind,
  examOfViewerPath,
  reviewOfPath,
  toggleFavoriteExam,
  useIsFavorite,
} from "./favoritePlaces";

import "./FavoriteStar.css";

const wordsFor = (favorite) =>
  favorite ? "Remove from favorites" : "Add to favorites";

/**
 * The star on an exam's picture: filled once the exam is a favorite, and
 * shown then; otherwise it shows with the pointer on the picture (the CSS of
 * the card or tile it sits on).
 *
 * The picture is a link or a button already, so this is a span with the
 * button role. Stopping the click keeps it from opening the exam, and the
 * press is held back so the picture doesn't take the focus.
 *
 * @param {object} props
 * @param {object} props.exam the exam's place (favoritePlaces.js)
 * @param {boolean} props.favorite whether it is starred now
 * @param {string} [props.className]
 */
export function FavoriteStar({ exam, favorite, className }) {
  const words = wordsFor(favorite);
  return (
    <span
      role="button"
      className={`favorite-star${favorite ? " is-on" : ""}${
        className ? ` ${className}` : ""
      }`}
      title={words}
      aria-label={`${words}: ${exam.id}`}
      aria-pressed={favorite}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        toggleFavoriteExam(exam);
      }}
    >
      <MaterialIcon icon="star" />
    </span>
  );
}

/** A star that reads for itself whether its exam is a favorite. */
export function PlaceFavoriteStar({ place, className }) {
  const favorite = useIsFavorite(place.format, place.id);
  return (
    <FavoriteStar exam={place} favorite={favorite} className={className} />
  );
}

/**
 * The star of one exam of a list of `kind` (lib/iecExplorerData), on its
 * picture in the Navigation panel. Starred in the review the page shows.
 * Nothing for a kind the Explorer doesn't walk.
 */
export function ListedFavoriteStar({ kind, id, className }) {
  const { pathname } = useLocation();
  const exam = examOfKind(kind, id, reviewOfPath(pathname));
  const favorite = useIsFavorite(exam?.format, id);
  if (!exam) return null;
  return <FavoriteStar exam={exam} favorite={favorite} className={className} />;
}

/**
 * The star on an exam's block in the title bar's strip of numbers: press it
 * to make the exam a favorite, or to take it off the list. Hollow until it
 * is one, filled after. On the open exam it is always in sight; on the
 * others a favorite's shows, and the rest show under the pointer
 * (FavoriteStar.css).
 *
 * The block is a button already, so this is a span with the button role, as
 * the star on a picture is. Nothing for a kind the Explorer doesn't walk.
 */
export function TrailFavoriteStar({ kind, id, className }) {
  const { pathname } = useLocation();
  const exam = examOfKind(kind, id, reviewOfPath(pathname));
  const favorite = useIsFavorite(exam?.format, id);
  if (!exam) return null;
  const words = wordsFor(favorite);
  return (
    <span
      role="button"
      className={`favorite-toggle${favorite ? " is-on" : ""}${
        className ? ` ${className}` : ""
      }`}
      title={words}
      aria-label={`${words}: ${id}`}
      aria-pressed={favorite}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        toggleFavoriteExam(exam);
      }}
    >
      <MaterialIcon icon="star" />
    </span>
  );
}

/**
 * A filled star where a favorite is only named, not starred from: the hover
 * cards and the list of exams visited. Nothing for an exam that isn't one.
 */
export function FavoriteMark({ kind, id, className }) {
  const favorite = useIsFavorite(walkOfKind(kind)?.format, id);
  if (!favorite) return null;
  return (
    <span
      className={`favorite-mark${className ? ` ${className}` : ""}`}
      role="img"
      aria-label="Favorite"
      title="Favorite"
    >
      <MaterialIcon icon="star" />
    </span>
  );
}

/** What the title bar's menu says under "Favorite". */
export function FavoriteExamStatus() {
  const { pathname } = useLocation();
  const exam = examOfViewerPath(pathname);
  const favorite = useIsFavorite(exam?.format, exam?.id);
  if (!exam) return "No exam on this page";
  return favorite ? "This exam is a favorite" : "This exam isn't one yet";
}

/**
 * The title bar's star for the exam on screen. Not shown on a page with no
 * exam open.
 */
export default function FavoriteExamButton() {
  const { pathname } = useLocation();
  const exam = examOfViewerPath(pathname);
  const favorite = useIsFavorite(exam?.format, exam?.id);
  if (!exam) return null;
  const words = wordsFor(favorite);
  return (
    // It looks like the gear in every style, so it shares the gear's class.
    <button
      type="button"
      className={`settings-button favorite-exam-button${
        favorite ? " is-on" : ""
      }`}
      data-tip={words}
      aria-label={words}
      aria-pressed={favorite}
      onClick={() => toggleFavoriteExam(exam)}
    >
      <MaterialIcon icon="star" />
    </button>
  );
}

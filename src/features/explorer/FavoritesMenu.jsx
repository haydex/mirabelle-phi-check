import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { ExamPicture } from "@/components/ExamPeek";
import { useExplorerShown } from "@/components/explorerShown";
import MaterialIcon from "@/components/MaterialIcon";
import { anchorOf, placePopover } from "@/lib/placePopover";

import {
  examLabel,
  placeOfViewerPath,
  viewerPathOf,
  walkOf,
} from "./explorerPlaces";
import {
  examOfViewerPath,
  toggleFavoriteExam,
  useFavoritePlaces,
} from "./favoritePlaces";

import "./FavoritesMenu.css";

const isSameExam = (a, b) => a.format === b.format && a.id === b.id;

/** Where a favorite opens: its workflow, and its review if it has one. */
function whereOf(place) {
  const title = walkOf(place.format, place.workflow)?.title ?? "";
  return place.vr ? `${title} · Review ${place.vr}` : title;
}

/**
 * The favorite `offset` places from the open exam, going round at the ends.
 * From an exam that isn't a favorite: the first going on, the last going back.
 */
function favoriteAt(favorites, at, offset) {
  if (favorites.length === 0) return null;
  if (at < 0) return offset > 0 ? favorites[0] : favorites.at(-1);
  const index = (at + offset + favorites.length) % favorites.length;
  return index === at ? null : favorites[index];
}

/** Previous and Next through the favorites, with the open one's place. */
function FavoriteSteps({ favorites, at, onOpen }) {
  const previous = favoriteAt(favorites, at, -1);
  const next = favoriteAt(favorites, at, 1);
  return (
    <div className="favorites-menu__steps" role="group" aria-label="Favorites">
      <button
        type="button"
        aria-label="Previous favorite"
        data-tip="Previous favorite"
        disabled={!previous}
        onClick={() => onOpen(previous)}
      >
        <MaterialIcon icon="chevron_backward" />
      </button>
      <span className="favorites-menu__place">
        {at < 0 ? "–" : (at + 1).toLocaleString()} of{" "}
        {favorites.length.toLocaleString()}
      </span>
      <button
        type="button"
        aria-label="Next favorite"
        data-tip="Next favorite"
        disabled={!next}
        onClick={() => onOpen(next)}
      >
        <MaterialIcon icon="chevron_forward" />
      </button>
    </div>
  );
}

/** Stars the exam on screen, or takes its star away. */
function OpenExamRow({ exam, isFavorite }) {
  const name = `${examLabel(exam.format)} `;
  return (
    <button
      type="button"
      className="favorites-menu__action"
      onClick={() => toggleFavoriteExam(exam)}
    >
      <MaterialIcon icon={isFavorite ? "star" : "star_border"} />
      <span>
        {isFavorite ? "Remove " : "Add "}
        {name}
        {/* A tile's class, so Safe Screenshot hides the number. */}
        <span className="iec-tile__id">{exam.id}</span>
        {isFavorite ? " from favorites" : " to favorites"}
      </span>
    </button>
  );
}

/**
 * Whether Next and Previous walk only this review's favorites: the IEC
 * Explorer's Favorites filter, switched from here. Not shown outside a
 * review, or while none of its exams is starred.
 */
function OnlyFavoritesSwitch({ explorer, onChange }) {
  const count = explorer.favoritesHere.length;
  const isOn = explorer.favoritesOnly;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      className="favorites-menu__action favorites-menu__only"
      title="Next, Previous and the strips of exams then show only this review's favorites. It is the Explorer's Favorites filter."
      onClick={() => onChange(!isOn)}
    >
      <MaterialIcon icon={isOn ? "toggle_on" : "toggle_off"} />
      <span>
        Walk only this review&rsquo;s favorites ({count.toLocaleString()})
      </span>
    </button>
  );
}

/** One favorite: picture, number and where it opens, and its star. */
function FavoriteRow({ place, isCurrent, onOpen }) {
  const kind = walkOf(place.format, place.workflow)?.kind;
  return (
    <li className="favorites-menu__item">
      <button
        type="button"
        className={`exam-history__row${isCurrent ? " is-current" : ""}`}
        aria-current={isCurrent ? "page" : undefined}
        onClick={() => onOpen(place)}
      >
        {kind ? (
          <ExamPicture kind={kind} id={place.id} />
        ) : (
          <MaterialIcon icon="image" />
        )}
        <span className="exam-history__text">
          {/* A tile's class, so Safe Screenshot hides the number. */}
          <span className="iec-tile__id">{place.id}</span>
          <span className="exam-history__page">
            {isCurrent ? `Open now · ${whereOf(place)}` : whereOf(place)}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="favorites-menu__remove"
        aria-label={`Remove ${place.id} from favorites`}
        data-tip="Remove from favorites"
        onClick={() => toggleFavoriteExam(place)}
      >
        <MaterialIcon icon="star" />
      </button>
    </li>
  );
}

/**
 * The title bar's Favorites list, on every page: each exam the curator
 * starred, newest first, to open or to take off the list. Previous and Next
 * at its head step through the favorites alone, wherever each one is; on an
 * exam page the list also stars the exam on screen, and in a review it can
 * keep Next and Previous to that review's favorites. The rows (and their
 * pictures) are only made while it is open.
 */
export default function FavoritesMenu() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const favorites = useFavoritePlaces();
  const explorer = useExplorerShown();
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const listId = useId();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const list = listRef.current;
    const onToggle = (event) => setOpen(event.newState === "open");
    list.addEventListener("toggle", onToggle);
    return () => list.removeEventListener("toggle", onToggle);
  }, []);
  // Placed once its rows are in, so its size is known.
  useLayoutEffect(() => {
    if (open) placePopover(listRef.current, anchorOf(buttonRef.current));
  }, [open, favorites.length]);

  const openExam = examOfViewerPath(pathname);
  const at = openExam
    ? favorites.findIndex((place) => isSameExam(place, openExam))
    : -1;
  const openFavorite = (place) => {
    const path = place && viewerPathOf(place);
    if (path && path !== pathname) navigate(path);
  };
  // Turned on from an exam that isn't a favorite, Next would have no place
  // to step from (explorerShown): the review's first favorite opens.
  const walkOnlyFavorites = (isOn) => {
    explorer.setFavoritesOnly(isOn);
    const review = placeOfViewerPath(pathname);
    const [first] = explorer.favoritesHere;
    const isOnOne = explorer.favoritesHere.includes(review?.examId);
    if (isOn && !isOnOne && review?.scope === "vr" && first) {
      navigate(viewerPathOf(review, first));
    }
  };
  const canWalkOnly =
    explorer?.setFavoritesOnly &&
    (explorer.favoritesOnly || explorer.favoritesHere.length > 0);
  const tip = `Favorites (${favorites.length.toLocaleString()})`;
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`settings-button favorites-menu__button${
          explorer?.favoritesOnly ? " is-walking" : ""
        }`}
        popoverTarget={listId}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={tip}
        data-tip={open ? undefined : tip}
      >
        <MaterialIcon icon="folder_special" />
        {/* How many favorites there are, on the button's corner. */}
        {favorites.length > 0 && (
          <span className="favorites-menu__count" aria-hidden="true">
            {favorites.length > 99 ? "99+" : favorites.length}
          </span>
        )}
      </button>
      <div
        ref={listRef}
        id={listId}
        className="exam-history__list favorites-menu"
        popover="auto"
        role="dialog"
        aria-label="Favorites"
      >
        <div className="favorites-menu__head">
          <h3>Favorites</h3>
          <FavoriteSteps favorites={favorites} at={at} onOpen={openFavorite} />
        </div>
        {openExam && <OpenExamRow exam={openExam} isFavorite={at >= 0} />}
        {canWalkOnly && (
          <OnlyFavoritesSwitch
            explorer={explorer}
            onChange={walkOnlyFavorites}
          />
        )}
        {open &&
          (favorites.length ? (
            <ol>
              {favorites.map((place, index) => (
                <FavoriteRow
                  key={`${place.format}:${place.id}`}
                  place={place}
                  isCurrent={index === at}
                  onOpen={openFavorite}
                />
              ))}
            </ol>
          ) : (
            <p className="exam-history__empty">
              No favorites yet. The star on an exam&rsquo;s picture adds it.
            </p>
          ))}
      </div>
    </>
  );
}

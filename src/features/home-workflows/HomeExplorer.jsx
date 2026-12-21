import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import CardSizeControl from "@/features/explorer/CardSizeControl";
import { useCardSize } from "@/features/explorer/cardSize";
import ExplorerGlyph from "@/features/explorer/ExplorerGlyph";
import { numberId, placeKey } from "@/features/explorer/explorerPlaces";
import {
  dicomReview,
  handOverSearch,
  lookupCards,
  placeFilter,
  useNumberLookup,
  useReviewNames,
} from "@/features/explorer/explorerSearch";
import { SCOPE_ICONS, SOURCE_LOOKS } from "@/features/explorer/explorerTones";
import { useFavoritePlaces } from "@/features/explorer/favoritePlaces";
import { useWidePreview } from "@/features/explorer/ExplorerReview";
import { usePageChoice } from "@/features/explorer/libraryChoice";
import LibraryPreview from "@/features/explorer/LibraryPreview";
import PlaceCard from "@/features/explorer/PlaceCard";
import { Cards3dButton } from "@/features/explorer/preview/CardHover3D";
import { splitRecent, useRecentPlaces } from "@/features/explorer/recentPlaces";
import { peekReviewCreated } from "@/features/explorer/reviewDirectory";
import useOpenReviews from "@/features/explorer/useOpenReviews";
import { useAccount } from "@/lib/posdaSession";

import {
  FILTER_CHOICES,
  NO_FILTERS,
  filterTest,
  needsFacts,
  needsWhoWhen,
  useRecentFacts,
} from "./homeFilters";
import { PillArrow } from "./PillArrow";
import { ExplorerArt } from "./WorkflowArt";

import "@/features/explorer/Explorer.css";
import "./HomeWorkflows.css";

/*
 * Inside the tile, under its words and picture, four of the Explorer's
 * lists cut to one line each: the curator's favorites,
 * recent images, recent VRs, and the reviews in progress on Posda. The
 * cards are the Explorer's own (pictures and Posda's line, as on /explore);
 * Safe Screenshot hides their pictures as it does there.
 *
 * Above them, the Explorer's search and five filters. What is typed and
 * chosen is held for this visit only, never saved.
 */

// How many cards a list shows here, by their size: one full row on a wide
// page (--cards-across in CardSizeControl.css). "See all" opens the Explorer.
const CARDS_SHOWN = { small: 6, medium: 4, large: 3 };
// Where an exam's viewer closes back to: here, where it was opened.
const HERE = "/";

const LIBRARY = "/explore";
const NO_REVIEWS = Object.freeze([]);

// As the curator left them, for coming back to the home page this visit.
const remembered = { query: "", filters: NO_FILTERS };

/**
 * The other way in: start from the images, not from a workflow. Its top is
 * the tile as it was; `children` go under it, inside the same box.
 */
function ExplorerTile({ children }) {
  return (
    <div className="home-tile home-tile--explore">
      <div className="home-explorer-top">
        <div className="home-tile-art" aria-hidden="true">
          <ExplorerArt />
        </div>
        <div className="home-tile-copy">
          <span className="home-tile-number" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            >
              <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
              <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
              <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
              <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
            </svg>
          </span>
          <h3 id="home-explorer-heading">Explorer</h3>
          <p>Browse every review as pictures, then open any exam.</p>
        </div>
        <div className="home-tile-routes">
          <Link
            to="/explore"
            className="home-pill"
            aria-describedby="home-explorer-heading"
          >
            Open Explorer
            <PillArrow />
          </Link>
        </div>
      </div>
      {children}
    </div>
  );
}

/**
 * One list in the tile: its icon, name and count, its `tools`, "See all",
 * and its first cards, or `children` while it has none to show.
 */
function PlaceList({
  id,
  icon,
  tone,
  title,
  places,
  tools,
  onSeeAll,
  children,
}) {
  const [cardSize] = useCardSize();
  const cardsShown = CARDS_SHOWN[cardSize];
  const count = places?.length ?? 0;
  const headingId = `home-places-${id}`;
  return (
    <section className="home-places" aria-labelledby={headingId}>
      <div className="home-places__head">
        <h3 id={headingId}>
          <ExplorerGlyph icon={icon} tone={tone} />
          {title}
          {count > 0 && (
            <span className="home-places__count">{count.toLocaleString()}</span>
          )}
        </h3>
        {tools}
        {count > cardsShown && (
          <Link to={LIBRARY} className="home-places__all" onClick={onSeeAll}>
            See all
            <MaterialIcon icon="chevron_right" />
          </Link>
        )}
      </div>
      {count > 0 ? (
        <div className="explorer-cards" data-card-size={cardSize}>
          {places.slice(0, cardsShown).map((place) => (
            <PlaceCard
              key={`${placeKey(place)}:${place.findExam ?? ""}`}
              place={place}
              from={HERE}
              findExam={place.findExam}
              note={place.note}
              steps
            />
          ))}
        </div>
      ) : (
        <p className="home-places__quiet">{children}</p>
      )}
    </section>
  );
}

/** The exams the curator starred: left out while there are none. */
function FavoritesList({ favorites, matches, searching, onSeeAll }) {
  if (favorites.length === 0) return null;
  const look = SOURCE_LOOKS.favorites;
  return (
    <PlaceList
      id="favorites"
      icon={look.icon}
      tone={look.tone}
      title="Favorites"
      places={favorites.filter(matches.recent)}
      onSeeAll={onSeeAll}
    >
      {searching && "None of them match."}
    </PlaceList>
  );
}

/**
 * Recent images, then recent VRs: each left out while this browser has
 * opened none, and saying so when the search or filters let none through.
 */
function RecentLists({ matches, searching, onSeeAll }) {
  const recent = useRecentPlaces();
  const { images, reviews } = useMemo(() => splitRecent(recent), [recent]);
  const tone = SOURCE_LOOKS.recent.tone;
  return (
    <>
      {images.length > 0 && (
        <PlaceList
          id="recent-images"
          icon={SCOPE_ICONS.exam}
          tone={tone}
          title="Recent images"
          places={images.filter(matches.recent)}
          tools={<Cards3dButton list="home" />}
          onSeeAll={onSeeAll}
        >
          {searching && "None of them match."}
        </PlaceList>
      )}
      {reviews.length > 0 && (
        <PlaceList
          id="recent-vrs"
          icon={SCOPE_ICONS.vr}
          tone={tone}
          title="Recent VRs"
          places={reviews.filter(matches.recent)}
          onSeeAll={onSeeAll}
        >
          {searching && "None of them match."}
        </PlaceList>
      )}
    </>
  );
}

// While who scheduled each review is still being asked: until then, the
// who and when filters can miss some.
function schedulersHint(ids) {
  const known = ids.filter((id) => peekReviewCreated(id)).length;
  if (known >= ids.length) return null;
  return ` Read ${known.toLocaleString()} of ${ids.length.toLocaleString()} so far.`;
}

/** The reviews Posda still tracks as unfinished. */
function InProgressList({ open, matches, searching, whoWhenOn, onSeeAll }) {
  const places = useMemo(
    () => (Array.isArray(open.ids) ? open.ids.map(dicomReview) : null),
    [open.ids],
  );
  const shown = places?.filter(matches.inProgress) ?? null;
  const look = SOURCE_LOOKS.open;
  return (
    <PlaceList
      id="in-progress"
      icon={look.icon}
      tone={look.tone}
      title="In progress"
      places={shown}
      onSeeAll={onSeeAll}
    >
      {open.failed && (
        <>
          Posda&apos;s list didn&apos;t load.{" "}
          <button type="button" onClick={open.retry}>
            Try again
          </button>
        </>
      )}
      {!open.failed && !places && "Asking Posda…"}
      {places?.length === 0 && "Posda lists none right now."}
      {places?.length > 0 && searching && "None of them match."}
      {places?.length > 0 && searching && whoWhenOn && schedulersHint(open.ids)}
    </PlaceList>
  );
}

/** What a number typed names on Posda, as on the Explorer's page. */
function LookupList({ found, onSeeAll }) {
  if (!found.id) return null;
  const places = lookupCards(found).map(({ place, findExam, note }) => ({
    ...place,
    findExam,
    note,
  }));
  return (
    <PlaceList
      id="lookup"
      icon={SOURCE_LOOKS.lookup.icon}
      tone={SOURCE_LOOKS.lookup.tone}
      title={`Number ${found.id} on Posda`}
      places={found.places === null ? null : places}
      onSeeAll={onSeeAll}
    >
      {found.places === null
        ? "Looking it up…"
        : "No review, IEC or NIfTI file with this number was found."}
    </PlaceList>
  );
}

/** One filter: a small menu of its choices. */
function FilterMenu({ name, label, value, onChange }) {
  return (
    <label className={`home-explorer-filter${value !== "all" ? " is-on" : ""}`}>
      <span className="home-explorer-filter__label">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(name, event.target.value)}
      >
        {FILTER_CHOICES[name].map(({ key, label: words }) => (
          <option key={key} value={key}>
            {words}
          </option>
        ))}
      </select>
      <MaterialIcon icon="expand_more" />
    </label>
  );
}

/**
 * The Explorer's search box, the five filters and the cards' size. Enter opens the Explorer
 * on the same search.
 */
function FindBar({ query, onQuery, filters, onFilter, onClear, onOpenAll }) {
  const searching = query.trim() !== "" || filters !== NO_FILTERS;
  return (
    <div className="home-explorer-find" role="search">
      <div className="explorer-search home-explorer-find__search">
        <MaterialIcon icon="search" />
        <input
          type="search"
          placeholder="Search, or type a VR, IEC or NIfTI file number"
          aria-label="Search, or type a VR, IEC or NIfTI file number"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && query.trim() !== "") onOpenAll();
          }}
        />
      </div>
      <FilterMenu
        name="format"
        label="Format"
        value={filters.format}
        onChange={onFilter}
      />
      <FilterMenu
        name="status"
        label="Status"
        value={filters.status}
        onChange={onFilter}
      />
      <FilterMenu
        name="who"
        label="Who"
        value={filters.who}
        onChange={onFilter}
      />
      <FilterMenu
        name="when"
        label="When"
        value={filters.when}
        onChange={onFilter}
      />
      <FilterMenu
        name="favorite"
        label="Favorites"
        value={filters.favorite}
        onChange={onFilter}
      />
      {searching && (
        <button
          type="button"
          className="home-explorer-find__clear"
          onClick={onClear}
        >
          <MaterialIcon icon="close" />
          Clear
        </button>
      )}
      <CardSizeControl />
    </div>
  );
}

/** The search and filters, and the tests they make for each list. */
function useFind() {
  const [query, setQuery] = useState(remembered.query);
  const [filters, setFilters] = useState(remembered.filters);
  useEffect(() => {
    Object.assign(remembered, { query, filters });
  }, [query, filters]);
  const setFilter = (name, value) =>
    setFilters((now) => {
      const next = { ...now, [name]: value };
      const none = Object.keys(NO_FILTERS).every(
        (key) => next[key] === NO_FILTERS[key],
      );
      return none ? NO_FILTERS : next;
    });
  const clear = () => {
    setQuery("");
    setFilters(NO_FILTERS);
  };
  return { query, setQuery, filters, setFilter, clear };
}

/**
 * The home page's first section: the Explorer's tile, as it was, holding
 * under its words and picture what was opened lately and what is in
 * progress.
 */
export default function HomeExplorer() {
  const navigate = useNavigate();
  const account = useAccount();
  const find = useFind();
  const { query, filters } = find;
  const searching = query.trim() !== "" || filters !== NO_FILTERS;

  const recent = useRecentPlaces();
  const favorites = useFavoritePlaces();
  // What the filters ask Posda about: a favorite may not be a recent place.
  const listed = useMemo(() => [...favorites, ...recent], [favorites, recent]);
  const open = useOpenReviews();
  // The corner button of an image's card shows its preview.
  const [chosen, choose] = usePageChoice(HERE);
  const [wide, flipWide] = useWidePreview();
  // Activity names and schedulers, for the reviews in progress, are asked
  // for only once a word is typed or who/when is chosen: Posda can list
  // over a thousand.
  const typedWords = query.trim() !== "" && !numberId(query);
  const namesNeeded = typedWords || needsWhoWhen(filters);
  const namedIds = useMemo(
    () => (namesNeeded && open.ids ? open.ids : NO_REVIEWS),
    [namesNeeded, open.ids],
  );
  const names = useReviewNames(namedIds);
  const facts = useRecentFacts(listed, needsFacts(filters));
  const found = useNumberLookup(query);

  const matches = useMemo(() => {
    const typed = placeFilter(query, "all");
    const context = {
      username: account?.username,
      countsByKey: facts.countsByKey,
    };
    const recentTest = filterTest(filters, context);
    const inProgressTest = filterTest(filters, {
      ...context,
      inProgress: true,
    });
    return {
      recent: (place) => typed(place) && recentTest(place),
      inProgress: (place) => typed(place) && inProgressTest(place),
    };
    // Answers and names that arrive can make more places match. So can a
    // star: "Favorites only" reads the list as it is now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filters, account, facts.version, names.version, favorites]);

  // The Explorer's page, on the same search.
  const carrySearch = () => {
    if (query.trim() !== "") handOverSearch(query);
  };
  const openAll = () => {
    carrySearch();
    navigate(LIBRARY);
  };

  return (
    <section className="home-explorer" aria-labelledby="home-explorer-heading">
      <ExplorerTile>
        <FindBar
          query={query}
          onQuery={find.setQuery}
          filters={filters}
          onFilter={find.setFilter}
          onClear={find.clear}
          onOpenAll={openAll}
        />
        <div className="home-explorer-body">
          <div className="home-explorer-lists">
            <LookupList found={found} onSeeAll={carrySearch} />
            <FavoritesList
              favorites={favorites}
              matches={matches}
              searching={searching}
              onSeeAll={carrySearch}
            />
            <RecentLists
              matches={matches}
              searching={searching}
              onSeeAll={carrySearch}
            />
            <InProgressList
              open={open}
              matches={matches}
              searching={searching}
              whoWhenOn={needsWhoWhen(filters)}
              onSeeAll={carrySearch}
            />
          </div>
          {chosen && (
            // Under the Explorer page's id, so the preview's controls take
            // the Explorer's looks (Explorer.css scopes them to #explorer).
            // Empty while the preview floats (FloatingPreview).
            <div id="explorer" className="home-explorer-side">
              <LibraryPreview
                place={chosen}
                from={HERE}
                wide={wide}
                onToggleWide={flipWide}
                onClose={() => choose(null)}
              />
            </div>
          )}
        </div>
      </ExplorerTile>
    </section>
  );
}

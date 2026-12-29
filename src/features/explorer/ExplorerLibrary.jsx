import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import { WORKFLOWS } from "@/features/home-workflows/workflows";
import { shortcutProps, useShortcut } from "@/features/shortcuts";
import { readSavedChoice, saveChoice } from "@/lib/savedChoice";

import CardSizeControl from "./CardSizeControl";
import { useCardSize } from "./cardSize";
import ExplorerGlyph from "./ExplorerGlyph";
import ExplorerIntro from "./ExplorerIntro";
import ExplorerKeys, { KeyHintsButton, useKeyHints } from "./ExplorerKeys";
import { placeKey, placeOfViewerPath, viewerPathOf } from "./explorerPlaces";
import { useFavoritePlaces } from "./favoritePlaces";
import {
  dicomReview,
  lookupCards,
  placeFilter,
  takeHandedSearch,
  useNumberLookup,
  useReviewNames,
} from "./explorerSearch";
import { rememberExplorerReturn } from "./explorerReturn";
import { FORMAT_LOOKS, SOURCE_LOOKS } from "./explorerTones";
import { useWidePreview } from "./ExplorerReview";
import { largestNote, useLargestReviews } from "./largestExams";
import { useLibraryChoice } from "./libraryChoice";
import LibraryPreview from "./LibraryPreview";
import { Cards3dButton } from "./preview/CardHover3D";
import PlaceCard from "./PlaceCard";
import { splitRecent, useRecentPlaces } from "./recentPlaces";
import Segmented from "./Segmented";
import useCardKeys from "./useCardKeys";
import useOpenReviews from "./useOpenReviews";
import { countKnownActivities } from "./reviewDirectory";

import "./Explorer.css";

const HERE = "/explore";

const FORMATS = [
  { key: "all", label: "All formats", icon: "category", tone: null },
  { key: "dicom", ...FORMAT_LOOKS.dicom },
  { key: "nifti", ...FORMAT_LOOKS.nifti },
];

// The library's lists, each with the key that shows it. "all" shows every
// one.
const SOURCES = [
  { key: "all", label: "All", shortcut: "explorer.listAll" },
  { key: "favorites", label: "Favorites" },
  { key: "recent", label: "Recent", shortcut: "explorer.listRecent" },
  { key: "open", label: "In progress", shortcut: "explorer.listOpen" },
  { key: "largest", label: "Largest" },
  { key: "examples", label: "Examples", shortcut: "explorer.listExamples" },
].map((source) => ({ ...source, ...SOURCE_LOOKS[source.key] }));

// A long list shows this many cards, and this many more each time the
// curator asks: Posda can list over a thousand reviews.
const SHOWN_AT_FIRST = 24;
const SHOWN_PER_STEP = 48;

function uniquePlaces(places) {
  const byKey = new Map();
  places.forEach((place) => {
    if (!byKey.has(placeKey(place))) byKey.set(placeKey(place), place);
  });
  return [...byKey.values()];
}

// The home page's examples, one card for each review or exam they open.
const EXAMPLE_PLACES = uniquePlaces(
  WORKFLOWS.flatMap((workflow) =>
    workflow.routes.map((route) => placeOfViewerPath(route.to)),
  ).filter(Boolean),
);

// The format and the list chosen, and which sections are folded, kept for
// this browser. What was typed in the search box is kept for this visit
// only, so no patient name or number can end up in a setup file.
const CHOICES_STORAGE_KEY = "mirabelle.explorerLibrary";
const FORMAT_KEYS = FORMATS.map(({ key }) => key);
const SOURCE_KEYS = SOURCES.map(({ key }) => key);
// "recent" was one list before images and VRs had their own; kept so
// choices saved then still load.
const SECTION_IDS = [
  "lookup",
  "favorites",
  "open",
  "recent",
  "recent-images",
  "recent-vrs",
  "largest",
  "examples",
];

const isLibraryChoices = (value) =>
  Boolean(value) &&
  FORMAT_KEYS.includes(value.format) &&
  SOURCE_KEYS.includes(value.source) &&
  Array.isArray(value.folded) &&
  value.folded.every((id) => SECTION_IDS.includes(id));

const savedChoices = readSavedChoice(
  CHOICES_STORAGE_KEY,
  { format: "all", source: "all", folded: [] },
  isLibraryChoices,
);

// As the curator left them, so they are still so when they come back from a
// review.
const remembered = {
  query: "",
  format: savedChoices.format,
  source: savedChoices.source,
  folded: new Set(savedChoices.folded),
};

function saveLibraryChoices() {
  saveChoice(CHOICES_STORAGE_KEY, {
    format: remembered.format,
    source: remembered.source,
    folded: [...remembered.folded],
  });
}

/** Whether the section named `id` is folded, and what folds or opens it. */
function useFolded(id) {
  const [folded, setFolded] = useState(() => remembered.folded.has(id));
  const flip = () => {
    setFolded((was) => {
      if (was) remembered.folded.delete(id);
      else remembered.folded.add(id);
      saveLibraryChoices();
      return !was;
    });
  };
  return [folded, flip];
}

/**
 * One of the library's lists under its heading: the list's icon in its
 * colour, its name and how many it holds. A click on the heading folds it.
 *
 * @param {object} props
 * @param {string} props.id a list of SOURCE_LOOKS: "recent", "open"…
 * @param {object} [props.look] its icon and colour, if not SOURCE_LOOKS[id]
 */
function Section({
  id,
  look = SOURCE_LOOKS[id],
  title,
  count,
  hint,
  children,
}) {
  const [folded, flip] = useFolded(id);
  return (
    <section className={`explorer-section${folded ? " is-folded" : ""}`}>
      <h2>
        <button
          type="button"
          className="explorer-section__fold"
          aria-expanded={!folded}
          title={folded ? "Show this list" : "Fold this list"}
          onClick={flip}
        >
          <ExplorerGlyph icon={look.icon} tone={look.tone} />
          <span>{title}</span>
          {count != null && (
            <span className="explorer-section-count">{count}</span>
          )}
          <MaterialIcon
            icon="expand_more"
            className="explorer-section__chevron"
          />
        </button>
      </h2>
      {!folded && hint && <p className="explorer-section-hint">{hint}</p>}
      {!folded && children}
    </section>
  );
}

// `detailOf(place)` gives a card more to say or do: PlaceCard's `findExam`
// and `note`.
function Cards({ places, detailOf }) {
  const [limit, setLimit] = useState(SHOWN_AT_FIRST);
  const shown = places.slice(0, limit);
  const left = places.length - shown.length;
  return (
    <>
      <div className="explorer-cards">
        {shown.map((place) => (
          <PlaceCard
            key={placeKey(place)}
            place={place}
            from={HERE}
            {...detailOf?.(place)}
          />
        ))}
      </div>
      {left > 0 && (
        <button
          type="button"
          className="explorer-more"
          onClick={() => setLimit((count) => count + SHOWN_PER_STEP)}
        >
          <MaterialIcon icon="expand_more" />
          Show {Math.min(left, SHOWN_PER_STEP)} more
          <span className="explorer-more-left">
            {left.toLocaleString()} not shown
          </span>
        </button>
      )}
    </>
  );
}

function LookupSection({ found }) {
  if (!found.id) return null;
  const cards = lookupCards(found);
  return (
    <Section id="lookup" title={`Number ${found.id} on Posda`}>
      {found.places === null && (
        <p className="explorer-quiet">Looking it up…</p>
      )}
      {found.places !== null && cards.length === 0 && (
        <p className="explorer-quiet">
          No review, IEC or NIfTI file with this number was found. A NIfTI
          review shows only while it has files waiting to be rated.
        </p>
      )}
      {cards.length > 0 && (
        <div className="explorer-cards">
          {cards.map(({ place, findExam, note }) => (
            <PlaceCard
              key={`${placeKey(place)}:${findExam ?? ""}`}
              place={place}
              from={HERE}
              findExam={findExam}
              note={note}
            />
          ))}
        </div>
      )}
    </Section>
  );
}

// Said while the reviews' activities are still being asked for: until
// then, a search by name can miss some.
function namesHint(open, namesKnown) {
  const total = open.ids?.length ?? 0;
  if (namesKnown >= total) return null;
  return `Reading their names for search: ${namesKnown.toLocaleString()} of ${total.toLocaleString()}`;
}

function OpenReviewsSection({ open, places, searching, namesKnown }) {
  const listed = Array.isArray(open.ids);
  // While searching, a list with nothing that matches just isn't shown.
  if (searching && (!listed || places.length === 0)) return null;
  return (
    <Section
      id="open"
      title="In progress on Posda"
      count={listed ? places.length.toLocaleString() : null}
      hint={namesHint(open, namesKnown)}
    >
      {!listed && !open.failed && (
        <p className="explorer-quiet">Asking Posda…</p>
      )}
      {open.failed && (
        <p className="explorer-quiet">
          Posda&apos;s list didn&apos;t load.{" "}
          <button type="button" className="explorer-link" onClick={open.retry}>
            Try again
          </button>
        </p>
      )}
      {listed && places.length === 0 && (
        <p className="explorer-quiet">Posda lists none right now.</p>
      )}
      {listed && places.length > 0 && <Cards places={places} />}
    </Section>
  );
}

// The search for more: what starts it, or how far it is and what stops it.
function LargestSearch({ search, unsearched, start, stop }) {
  if (search.running) {
    return (
      <p className="explorer-quiet">
        Looking through Posda&apos;s reviews: {search.looked.toLocaleString()}{" "}
        of {search.total.toLocaleString()}.{" "}
        <button type="button" className="explorer-link" onClick={stop}>
          Stop
        </button>
      </p>
    );
  }
  if (unsearched === 0) return null;
  return (
    <p className="explorer-quiet">
      Posda can&apos;t rank exams by size, so this lists the biggest exam seen
      in each VR so far.{" "}
      <button type="button" className="explorer-link" onClick={start}>
        Look through {unsearched.toLocaleString()}{" "}
        {unsearched === 1 ? "review" : "reviews"} in progress
      </button>{" "}
      to find more: it asks Posda about a few exams of each, and can be stopped.
    </p>
  );
}

/**
 * DICOM reviews by their biggest exam known, biggest first. Each card says
 * which exam that is and opens the review with it chosen.
 */
function LargestSection({ largest, reviews, searching }) {
  // While searching, a list with nothing that matches just isn't shown.
  if (searching && reviews.length === 0) return null;
  const byId = new Map(reviews.map((review) => [review.id, review]));
  const detailOf = ({ id }) => ({
    findExam: byId.get(id).examId,
    note: largestNote(byId.get(id)),
  });
  return (
    <Section
      id="largest"
      title="VRs with the largest exams"
      count={reviews.length.toLocaleString()}
      hint={
        reviews.length > 0
          ? "Sizes are in memory once loaded, estimated from an exam's number of images until its picture has been drawn."
          : null
      }
    >
      {!searching && <LargestSearch {...largest} />}
      {reviews.length > 0 && (
        <Cards
          places={reviews.map(({ id }) => dicomReview(id))}
          detailOf={detailOf}
        />
      )}
    </Section>
  );
}

/**
 * The Explorer's front page: every review and exam it can list, to search,
 * filter and open. Posda can't list all of its reviews, so the page shows
 * the ones it tracks as unfinished, what this browser opened lately, and the
 * home page's examples, and looks up any number typed into the search box.
 *
 * One row of controls at the top, the cards across the page, and a row of
 * key hints at the foot. The arrows move from card to card, 1 to 4 choose
 * the list and F the format.
 */
export default function ExplorerLibrary() {
  const navigate = useNavigate();
  const [hintsShown, flipHints] = useKeyHints();
  // The image whose card's corner button was pressed, shown in the preview.
  const [chosen, choose] = useLibraryChoice();
  const [wide, flipWide] = useWidePreview();
  useShortcut("panel.right", () => {
    if (!chosen) return false;
    choose(null);
    return "Preview closed";
  });
  // A search started on the home page, else the one left here.
  const [query, setQuery] = useState(
    () => takeHandedSearch() ?? remembered.query,
  );
  const [format, setFormat] = useState(remembered.format);
  const [source, setSource] = useState(remembered.source);
  useEffect(() => {
    remembered.query = query;
  }, [query]);
  useEffect(() => {
    Object.assign(remembered, { format, source });
    saveLibraryChoices();
  }, [format, source]);

  const recent = useRecentPlaces();
  const favorites = useFavoritePlaces();
  const open = useOpenReviews();
  const openPlaces = useMemo(
    () => (open.ids ?? []).map(dicomReview),
    [open.ids],
  );
  const namedReviewIds = useMemo(
    () =>
      [...recent, ...openPlaces, ...EXAMPLE_PLACES]
        .filter((place) => place.scope === "vr" && place.format === "dicom")
        .map((place) => place.id),
    [recent, openPlaces],
  );
  const names = useReviewNames(namedReviewIds);
  const openNamesKnown = useMemo(
    () => countKnownActivities(open.ids ?? []),
    // Counted again as names arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open.ids, names.version],
  );
  const found = useNumberLookup(query);
  const largest = useLargestReviews(open.ids);

  const searchRef = useRef(null);
  useShortcut("explorer.search", () => {
    searchRef.current?.focus();
    searchRef.current?.select();
    return false;
  });

  const [cardSize] = useCardSize();
  const cardsRef = useRef(null);
  useCardKeys(cardsRef);

  const listKey = (key, label) => () => {
    if (source === key) return false;
    setSource(key);
    return `${label} list`;
  };
  useShortcut("explorer.listAll", listKey("all", "Every"));
  useShortcut("explorer.listRecent", listKey("recent", "Recent"));
  useShortcut("explorer.listOpen", listKey("open", "In progress"));
  useShortcut("explorer.listExamples", listKey("examples", "Examples"));
  useShortcut("explorer.format", () => {
    const index = FORMATS.findIndex(({ key }) => key === format);
    const next = FORMATS[(index + 1) % FORMATS.length];
    setFormat(next.key);
    return next.label;
  });

  // The place opened last, and the way straight back into its viewer.
  const latest = recent[0] ?? null;
  useShortcut(
    "explorer.resume",
    () => {
      rememberExplorerReturn(latest, HERE);
      navigate(viewerPathOf(latest));
    },
    { enabled: Boolean(latest) },
  );

  const clearSearch = () => {
    setQuery("");
    setFormat("all");
    setSource("all");
  };

  const matches = useMemo(
    () => placeFilter(query, format),
    // Names that arrive can make more places match.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, format, names.version],
  );
  const searching = query.trim() !== "" || format !== "all";
  const shown = {
    favorites: favorites.filter(matches),
    recent: recent.filter(matches),
    open: openPlaces.filter(matches),
    largest: largest.reviews.filter(({ id }) => matches(dicomReview(id))),
    examples: EXAMPLE_PLACES.filter(matches),
  };
  const recentShown = splitRecent(shown.recent);
  const countOf = (key) =>
    key === "all"
      ? shown.favorites.length +
        shown.recent.length +
        shown.open.length +
        shown.largest.length +
        shown.examples.length
      : shown[key].length;
  const shows = (key) => source === "all" || source === key;
  const nothingListed = countOf(source) === 0;
  // These two lists say for themselves why they are empty.
  const explainsItself = source === "open" || source === "largest";

  return (
    <main id="explorer" className="explorer explorer--library">
      <header className="explorer-top">
        <div className="explorer-search">
          <MaterialIcon icon="search" />
          <input
            ref={searchRef}
            type="search"
            placeholder="Search, or type a VR, IEC or NIfTI file number"
            aria-label="Search, or type a VR, IEC or NIfTI file number"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            {...shortcutProps("explorer.search")}
          />
        </div>
        <Segmented
          label="List"
          items={SOURCES.map(({ key, label, icon, tone, shortcut }) => ({
            id: key,
            label,
            icon,
            tone,
            shortcut,
            active: source === key,
            onClick: () => setSource(key),
          }))}
        />
        <Segmented
          label="Format"
          items={FORMATS.map(({ key, label, icon, tone }) => ({
            id: key,
            label,
            icon,
            tone,
            active: format === key,
            onClick: () => setFormat(key),
          }))}
        />
        <CardSizeControl />
        <Cards3dButton list="library" />
        {!hintsShown && <KeyHintsButton onShow={flipHints} />}
      </header>

      <div
        className="explorer-library"
        data-card-size={cardSize}
        ref={cardsRef}
      >
        {!searching && <ExplorerIntro latest={latest} from={HERE} />}

        <LookupSection found={found} />

        {shows("favorites") && shown.favorites.length > 0 && (
          <Section
            id="favorites"
            title="Favorites"
            count={shown.favorites.length}
          >
            <Cards places={shown.favorites} />
          </Section>
        )}

        {shows("recent") && recentShown.images.length > 0 && (
          <Section
            id="recent-images"
            look={SOURCE_LOOKS.recent}
            title="Recent images"
            count={recentShown.images.length}
          >
            <Cards places={recentShown.images} />
          </Section>
        )}

        {shows("recent") && recentShown.reviews.length > 0 && (
          <Section
            id="recent-vrs"
            look={SOURCE_LOOKS.recent}
            title="Recent VRs"
            count={recentShown.reviews.length}
          >
            <Cards places={recentShown.reviews} />
          </Section>
        )}

        {shows("open") && (
          <OpenReviewsSection
            open={open}
            places={shown.open}
            searching={searching}
            namesKnown={openNamesKnown}
          />
        )}

        {shows("largest") && (
          <LargestSection
            largest={largest}
            reviews={shown.largest}
            searching={searching}
          />
        )}

        {shows("examples") && shown.examples.length > 0 && (
          <Section id="examples" title="Examples" count={shown.examples.length}>
            <Cards places={shown.examples} />
          </Section>
        )}

        {nothingListed && !found.id && (searching || !explainsItself) && (
          <div className="explorer-message" role="status">
            <ExplorerGlyph icon="search_off" tone="amber" size="large" />
            <p>
              {source === "favorites" && favorites.length === 0
                ? "No favorites yet. The star on an exam's picture keeps it here."
                : "Nothing listed here matches. Type a VR, IEC or NIfTI file number to look it up on Posda."}
            </p>
            {(searching || source !== "all") && (
              <button type="button" onClick={clearSearch}>
                <MaterialIcon icon="filter_alt_off" />
                Clear the search
              </button>
            )}
          </div>
        )}
      </div>

      {hintsShown && <ExplorerKeys page="library" onHide={flipHints} />}

      {chosen && (
        <LibraryPreview
          place={chosen}
          from={HERE}
          wide={wide}
          onToggleWide={flipWide}
          onClose={() => choose(null)}
        />
      )}
    </main>
  );
}

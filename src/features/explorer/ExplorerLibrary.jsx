import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import { WORKFLOWS } from "@/features/home-workflows/workflows";
import { shortcutProps, useShortcut } from "@/features/shortcuts";
import { describeError } from "@/lib/describeError";
import { readSavedChoice, saveChoice } from "@/lib/savedChoice";

import ExplorerGlyph from "./ExplorerGlyph";
import ExplorerIntro from "./ExplorerIntro";
import ExplorerKeys, { KeyHintsButton, useKeyHints } from "./ExplorerKeys";
import {
  examLabel,
  numberId,
  placeKey,
  placeOfViewerPath,
  viewerPathOf,
  walkOf,
} from "./explorerPlaces";
import { rememberExplorerReturn } from "./explorerReturn";
import { FORMAT_LOOKS, SOURCE_LOOKS } from "./explorerTones";
import PlaceCard from "./PlaceCard";
import { useRecentPlaces } from "./recentPlaces";
import Segmented from "./Segmented";
import useCardKeys from "./useCardKeys";
import {
  countKnownActivities,
  getOpenReviewIds,
  loadReviewActivities,
  lookUpNumber,
  peekReviewActivity,
} from "./reviewDirectory";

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
  { key: "recent", label: "Recent", shortcut: "explorer.listRecent" },
  { key: "open", label: "In progress", shortcut: "explorer.listOpen" },
  { key: "examples", label: "Examples", shortcut: "explorer.listExamples" },
].map((source) => ({ ...source, ...SOURCE_LOOKS[source.key] }));

// A long list shows this many cards, and this many more each time the
// curator asks: Posda can list over a thousand reviews.
const SHOWN_AT_FIRST = 24;
const SHOWN_PER_STEP = 48;
// The reviews' activities are asked for once the page has had this long to
// show its first cards.
const NAMES_DELAY_MS = 1500;
// A number is looked up once typing has paused this long.
const LOOKUP_DELAY_MS = 350;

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
const SECTION_IDS = ["lookup", "open", "recent", "examples"];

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

function dicomReview(id) {
  return { scope: "vr", format: "dicom", workflow: "review", id };
}

/** The words a place can be found by: its number, its kind, its activity. */
function searchTextOf(place) {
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

function placeFilter(query, format) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (place) => {
    if (format !== "all" && place.format !== format) return false;
    const text = searchTextOf(place);
    return words.every((word) => text.includes(word));
  };
}

/** The reviews Posda still tracks as unfinished: null until they load. */
function useOpenReviews() {
  const [state, setState] = useState({ ids: null, failed: false });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setState({ ids: null, failed: false });
    getOpenReviewIds().then(
      (ids) => {
        if (current) setState({ ids, failed: false });
      },
      (error) => {
        if (!current) return;
        console.warn(
          "[ExplorerLibrary] Posda's open reviews didn't load:",
          describeError(error),
        );
        setState({ ids: null, failed: true });
      },
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  return { ...state, retry: () => setAttempt((count) => count + 1) };
}

/**
 * What a number typed into the search box names on Posda: `{ id, places }`,
 * with `places` null while it's being looked up. `id` is null when the
 * search isn't a number.
 */
function useNumberLookup(query) {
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

/**
 * Learns which activity each listed review belongs to, a little after the
 * list shows, so a search by name covers every review and not only the cards
 * seen so far. The browser remembers them, so this is quick after the first
 * visit. Returns `{ version }`, which changes as names arrive, for the list
 * to filter and count again.
 */
function useReviewNames(reviewIds) {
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
 */
function Section({ id, title, count, hint, children }) {
  const [folded, flip] = useFolded(id);
  const look = SOURCE_LOOKS[id];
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

function Cards({ places }) {
  const [limit, setLimit] = useState(SHOWN_AT_FIRST);
  const shown = places.slice(0, limit);
  const left = places.length - shown.length;
  return (
    <>
      <div className="explorer-cards">
        {shown.map((place) => (
          <PlaceCard key={placeKey(place)} place={place} from={HERE} />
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

/** The cards for what a number names, with the review an IEC belongs to. */
function lookupCards(found) {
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
  const [query, setQuery] = useState(remembered.query);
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

  const searchRef = useRef(null);
  useShortcut("explorer.search", () => {
    searchRef.current?.focus();
    searchRef.current?.select();
    return false;
  });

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
    recent: recent.filter(matches),
    open: openPlaces.filter(matches),
    examples: EXAMPLE_PLACES.filter(matches),
  };
  const countOf = (key) =>
    key === "all"
      ? shown.recent.length + shown.open.length + shown.examples.length
      : shown[key].length;
  const shows = (key) => source === "all" || source === key;
  const nothingListed = countOf(source) === 0;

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
        {!hintsShown && <KeyHintsButton onShow={flipHints} />}
      </header>

      <div className="explorer-library" ref={cardsRef}>
        {!searching && <ExplorerIntro latest={latest} from={HERE} />}

        <LookupSection found={found} />

        {shows("recent") && shown.recent.length > 0 && (
          <Section id="recent" title="Recent" count={shown.recent.length}>
            <Cards places={shown.recent} />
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

        {shows("examples") && shown.examples.length > 0 && (
          <Section id="examples" title="Examples" count={shown.examples.length}>
            <Cards places={shown.examples} />
          </Section>
        )}

        {nothingListed && !found.id && (searching || source !== "open") && (
          <div className="explorer-message" role="status">
            <ExplorerGlyph icon="search_off" tone="amber" size="large" />
            <p>
              Nothing listed here matches. Type a VR, IEC or NIfTI file number
              to look it up on Posda.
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
    </main>
  );
}

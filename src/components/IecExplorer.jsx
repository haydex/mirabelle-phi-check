import React, {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { useDispatch, useSelector } from "react-redux";
import { useLocation } from "react-router-dom";

import ExplorerFilterMenu, {
  MenuSection,
} from "@/components/ExplorerFilterMenu";
import {
  EXAM_ORDERS,
  ordersFor,
  REVIEW_ORDER,
  sortWalksAgain,
  useExamOrder,
} from "@/components/explorerOrder";
import ExplorerOrderMenu from "@/components/ExplorerOrderMenu";
import { setExplorerShown } from "@/components/explorerShown";
import ExamListTrack from "@/components/ExamListTrack";
import { ExamPeekCard } from "@/components/ExamPeek";
import { IecExplorerContext } from "@/components/IecExplorerContext";
import MaterialIcon from "@/components/MaterialIcon";
import ModalityChip from "@/components/ModalityChip";
import { offerExplorerSearch } from "./navigationSearch";
import {
  TITLE_BAR_SLIDER,
  useNavigationSlot,
} from "@/components/navigationLayout";
import useGridKeys from "@/components/useGridKeys";
import { placeOfViewerPath } from "@/features/explorer/explorerPlaces";
import {
  examOfKind,
  reviewOfPath,
  useFavoriteIds,
} from "@/features/explorer/favoritePlaces";
import { FavoriteStar } from "@/features/explorer/FavoriteStar";
import { useCards3d } from "@/features/explorer/preview/cards3d";
import CardHover3D, {
  Cards3dButton,
} from "@/features/explorer/preview/CardHover3D";
import { getExamSummary, usePhiSnapshot } from "@/features/phi/phiStore";
import { setCompactPanel } from "@/features/presentationSlice";
import { setReviewTally, tallyReview } from "@/features/readouts/reviewTally";
import { settingValue, useSettings } from "@/features/settings/settingsStore";
import useExamThumbnail from "@/hooks/useExamThumbnail";
import { describeError } from "@/lib/describeError";
import { examTypeOf } from "@/lib/examType";
import {
  getCachedSizeEstimate,
  getRowInfo,
  getSizeEstimatesVersion,
  peekRowInfo,
  requestThumbnail,
  setExplorerExamLoading,
  statusKind,
  subscribeSizeEstimates,
} from "@/lib/iecExplorerData";
import {
  getThumbnailText,
  getThumbnailTextVersion,
  subscribeThumbnailText,
} from "@/lib/thumbnailText";
import {
  checkExamLoaded,
  getLoadedExamIds,
  getLoadedExamSizeBytes,
  pruneLoadedExams,
  subscribeLoadedExams,
} from "@/lib/loadedExams";
import { getMaskDraftIds, subscribeMaskDrafts } from "@/lib/maskDrafts";
import {
  isBoolean,
  isOneOf,
  readSavedChoice,
  saveChoice,
} from "@/lib/savedChoice";
import {
  getTileFindingsVersion,
  phiExamKey,
  subscribeTileFindings,
  tilePhiFlag,
} from "@/lib/tilePhi";

// The PHI marks' tones (phi-tone-*), shared with the viewer's marks.
import "@/features/phi/phiMarks.css";
import "./IecExplorer.css";

// The status filter for "has an unsubmitted mask selection". Only the mask
// route records drafts, so it's the only one that offers it.
const DRAFT_FILTER = "drafts";

// Rows past this are listed and open as usual, but fetch their details only
// when scrolled to: a VR of thousands mustn't send thousands of requests.
const MAX_BACKGROUND_ENRICH = 400;

// Tile sizes: columns across the card, and whether a caption line sits
// under the thumbnail. The caption's height is CAPTION_PX in the CSS.
const TILE_SIZES = {
  small: { columns: 3, caption: false, icon: "apps", label: "Small tiles" },
  medium: {
    columns: 2,
    caption: true,
    icon: "grid_view",
    label: "Medium tiles",
  },
  large: {
    columns: 1,
    caption: true,
    icon: "crop_square",
    label: "Large tiles",
  },
};
const CAPTION_PX = 22;
const GAP_PX = 8;
// As a whole page (features/explorer) the grid takes as many columns as fit
// tiles about this wide, with more room between them.
const PAGE_TILE_PX = { small: 140, medium: 200, large: 290 };
const PAGE_GAP_PX = 16;
const OVERSCAN_ROWS = 2;
// The list's width until it has been measured.
const DEFAULT_WIDTH_PX = 222;
// How often the exam on screen is checked for being wholly in the cache.
const LOADED_CHECK_MS = 2000;

const FOLDED_KEY = "mirabelle.iecExplorer.folded";
const TILE_SIZE_KEY = "mirabelle.iecExplorer.tileSize";
const PAGE_TILE_SIZE_KEY = "mirabelle.explorerPage.tileSize";

function columnsThatFit(width, tileWidth, gap) {
  return Math.max(2, Math.floor((width + gap) / (tileWidth + gap)));
}

// A page's search and filters, by its `memoryKey`, so they are still set
// when the curator comes back to it from the viewer. This session only.
const rememberedFilters = new Map();

// The filters last chosen on any list, kept for this browser: a list not
// seen yet this session starts with them. Never the search text, which can be
// a patient's name or number, and nothing by review.
const FILTERS_STORAGE_KEY = "mirabelle.iecExplorer.filters";

const isFilterRecord = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

function readKeptFilters() {
  return readSavedChoice(FILTERS_STORAGE_KEY, {}, isFilterRecord);
}

/** The kept value of filter `name`, or `fallback`. */
function keptFilter(name, fallback) {
  const value = readKeptFilters()[name];
  return KEPT_FILTERS[name](value) ? value : fallback;
}

function keepFilter(name, value) {
  saveChoice(FILTERS_STORAGE_KEY, { ...readKeptFilters(), [name]: value });
}

// useState, remembered under `memoryKey` when there is one. A filter is also
// kept for this browser.
function useRememberedState(memoryKey, name, fallback) {
  const key = memoryKey ? `${memoryKey}:${name}` : null;
  const isKept = Object.hasOwn(KEPT_FILTERS, name);
  const [value, setValue] = useState(() => {
    if (key && rememberedFilters.has(key)) return rememberedFilters.get(key);
    return isKept ? keptFilter(name, fallback) : fallback;
  });
  useEffect(() => {
    if (key) rememberedFilters.set(key, value);
    if (isKept) keepFilter(name, value);
  }, [key, isKept, name, value]);
  return [value, setValue];
}

const STATUS_FILTERS = [
  { key: "all", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "done", label: "Done" },
  { key: "skipped", label: "Skipped" },
];

const STATUS_LABELS = {
  pending: "Pending",
  done: "Done",
  skipped: "Skipped",
};

// The filters kept for this browser, and the values each may take.
const KEPT_FILTERS = {
  status: isOneOf([...STATUS_FILTERS.map(({ key }) => key), DRAFT_FILTER]),
  type: isOneOf(["all", "volume", "stack"]),
  loaded: isBoolean,
  phi: isBoolean,
  favorite: isBoolean,
  order: isOneOf(Object.keys(EXAM_ORDERS)),
};

// A tile whose thumbnail has only markers or captions on it. Its PHI flags,
// and why, come from lib/tilePhi.
const NOTE_TEXT_TITLE = "Non-PHI text on this thumbnail (markers or captions)";

function readPreference(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function writePreference(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode or a full quota: the setting just lasts this session.
  }
}

// Decoded in-memory size, so larger than the compressed files on disk.
export function formatSize(bytes) {
  if (!bytes || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  if (mb >= 10) return `${Math.round(mb)} MB`;
  if (mb >= 0.1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// The list endpoints return bare ids today; tolerate richer items the way
// the DICOM review route's idOf does.
function idOf(item) {
  if (item == null) return null;
  if (typeof item === "object") {
    return String(
      item.image_equivalence_class_id ?? item.IEC ?? item.id ?? item.value,
    );
  }
  return String(item);
}

function typeIcon(volumetric) {
  return volumetric ? "deployed_code" : "layers";
}

// A badge for each kind of PHI that's on the image. Anything else flagged
// (the details, a file's header) has no picture of its own, so it gets "!".
function phiBadgeIcons(face, text) {
  const icons = [face && "face", text && "text_fields"].filter(Boolean);
  return icons.length > 0 ? icons : ["priority_high"];
}

// The list bar asks for the thumbnails of this many exams nearest the
// pointer, so a drag finds them drawn.
const TRACK_WARM_EXAMS = 100;

// The warm-up's requests want no answer: the drawn thumbnail is cached.
function warmedThumbnail() {}

/** List positions from `index` outwards: index, index+1, index-1, ... */
function positionsNearest(total, index, count) {
  const order = [index];
  const wanted = Math.min(count, total);
  for (let step = 1; order.length < wanted && step < total; step += 1) {
    if (index + step < total) order.push(index + step);
    if (index - step >= 0 && order.length < wanted) order.push(index - step);
  }
  return order;
}

/**
 * Once the pointer is on the list's bar, asks for the thumbnails of the
 * TRACK_WARM_EXAMS exams nearest it, nearest last: the queue draws the
 * newest request first, so the exam under the pointer goes next and its
 * neighbours after. Each move asks again in the new order and lets go of
 * exams that are no longer near. The requests are kept after the pointer
 * leaves, so the list goes on filling in, until the card goes.
 */
function useWarmTrackThumbnails(kind, ids, pointerIndex) {
  const heldRef = useRef(new Map()); // id -> release

  useEffect(() => {
    const held = heldRef.current;
    return () => {
      held.forEach((release) => release());
      held.clear();
    };
  }, [kind]);

  useEffect(() => {
    if (pointerIndex == null || pointerIndex >= ids.length) return;
    const held = heldRef.current;
    const near = positionsNearest(ids.length, pointerIndex, TRACK_WARM_EXAMS);
    const nearIds = near.map((index) => ids[index]);
    const nearSet = new Set(nearIds);
    held.forEach((release, id) => {
      if (nearSet.has(id)) return;
      release();
      held.delete(id);
    });
    for (let index = nearIds.length - 1; index >= 0; index -= 1) {
      const id = nearIds[index];
      held.set(id, requestThumbnail(kind, id, warmedThumbnail));
    }
  }, [kind, ids, pointerIndex]);
}

const ExplorerTile = memo(function ExplorerTile({
  kind,
  id,
  order,
  info,
  status,
  selected,
  hasDraft,
  loaded,
  text,
  phiSeverity,
  phiFace,
  phiText,
  phiTitle,
  sizeLabel,
  showCaption,
  showType,
  hover3d,
  favoriteExam,
  favorite,
  onSelect,
  onPreview,
}) {
  // `loaded` asks again once the exam is in the cache: a frame of an exam
  // opened earlier is only drawn once that exam has it.
  const { src, failure } = useExamThumbnail(kind, id, { retryKey: loaded });

  const series = info?.secondary;
  const type = showType ? examTypeOf(info) : null;
  return (
    <button
      type="button"
      className={`iec-tile${selected ? " is-selected" : ""}${
        phiSeverity ? ` has-phi phi-tone-${phiSeverity}` : ""
      }`}
      data-exam-id={id}
      onClick={() => onSelect(id)}
      title={[
        `Exam ${order}`,
        id,
        series,
        STATUS_LABELS[status],
        phiTitle,
        text?.severity === "note" ? NOTE_TEXT_TITLE : null,
        !src && failure ? `No thumbnail: ${failure}` : null,
      ]
        .filter(Boolean)
        .join(" · ")}
      aria-current={selected ? "true" : undefined}
    >
      <span className="iec-tile__image">
        {src ? (
          <img src={src} alt="" draggable={false} />
        ) : (
          <span
            className={`iec-tile__placeholder${
              failure ? " is-failed" : " is-loading"
            }`}
          >
            <MaterialIcon
              icon={
                failure
                  ? "broken_image"
                  : info
                    ? typeIcon(info.volumetric)
                    : "image"
              }
            />
          </span>
        )}
        {/* A stack of separate images has no 3D to turn. */}
        {hover3d && info?.volumetric !== false && (
          <CardHover3D kind={kind} id={id} />
        )}
        {status && <span className={`iec-tile__status is-${status}`} />}
        {/* Its place in the whole list, the number Navigation counts by. */}
        <span className="iec-tile__order">{order}</span>
        {favoriteExam && (
          <FavoriteStar exam={favoriteExam} favorite={favorite} />
        )}
        {onPreview && (
          // The tile is a button already, so this one is a span with the
          // button role; stopping the click keeps it from opening the exam.
          // The press is held back so the tile doesn't take the focus: Enter
          // would then open it even after the arrows had moved on.
          <span
            role="button"
            className="iec-tile__preview"
            title="Preview"
            aria-label={`Preview ${id}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.stopPropagation();
              onPreview(id);
            }}
          >
            <MaterialIcon icon="picture_in_picture" />
          </span>
        )}
        {(hasDraft || loaded || phiSeverity) && (
          <span className="iec-tile__badges">
            {phiSeverity &&
              phiBadgeIcons(phiFace, phiText).map((icon) => (
                <MaterialIcon
                  key={icon}
                  icon={icon}
                  className="iec-tile__phi"
                  title={phiTitle}
                />
              ))}
            {hasDraft && (
              <MaterialIcon
                icon="brush"
                className="iec-tile__draft"
                title="Unsubmitted mask selection"
              />
            )}
            {loaded && (
              <MaterialIcon
                icon="check_circle"
                className="iec-tile__loaded"
                title="Loaded: reopens instantly"
              />
            )}
          </span>
        )}
        <span className="iec-tile__label">
          <span className="iec-tile__id">{id}</span>
          {type && (
            <span className="iec-tile__kind" title={type.title}>
              <MaterialIcon icon={type.icon} />
              {type.label}
            </span>
          )}
          {(info?.count != null || sizeLabel) && (
            <span className="iec-tile__amounts">
              {info?.count != null && (
                <span className="iec-tile__count">{info.count}</span>
              )}
              {sizeLabel && (
                <span
                  className="iec-tile__size"
                  title={
                    sizeLabel.startsWith("~")
                      ? "Estimated size in memory once loaded"
                      : "Size in memory"
                  }
                >
                  {sizeLabel}
                </span>
              )}
            </span>
          )}
        </span>
      </span>
      {showCaption && (
        <span className="iec-tile__caption">
          {info && (
            <MaterialIcon
              icon={typeIcon(info.volumetric)}
              className="iec-tile__type"
              title={info.volumetric ? "Volume (3D)" : "Stack (2D series)"}
            />
          )}
          {/* Rows remembered from before modalities were kept apart have
              only the one line. */}
          <span className="iec-tile__series">
            <ModalityChip modality={info?.modality} />
            {info?.modality ? info.description : series}
          </span>
        </span>
      )}
    </button>
  );
});

function SkeletonTiles({ columns }) {
  return (
    <div
      className="iec-explorer__skeleton"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      aria-hidden="true"
    >
      {Array.from({ length: columns * 3 }, (_, index) => (
        <span key={index} className="iec-tile__image is-skeleton" />
      ))}
    </div>
  );
}

/**
 * The VR's exams as a searchable, filterable grid of thumbnails, in a card
 * under Navigation. Tiles fill in their details and a middle-frame thumbnail
 * as they come into view; clicking one opens that exam. The route sets what
 * it shows through IecExplorerContext.
 */
/** Each status's count with its colour, as a key to the bar's colours. */
function StatusCounts({ counts }) {
  const shown = ["pending", "done", "skipped"].filter(
    (status) => status === "done" || counts[status] > 0,
  );
  return (
    <span className="iec-explorer__position-counts">
      {shown.map((status) => (
        <span key={status} className={`is-${status}`}>
          {`${counts[status].toLocaleString()} ${status}`}
        </span>
      ))}
    </span>
  );
}

/** How many exams have each status, and how many have one at all. */
function countStatuses(ids, statusOf) {
  const result = { pending: 0, done: 0, skipped: 0, known: 0 };
  ids.forEach((id) => {
    const status = statusOf(id);
    if (!status) return;
    result.known += 1;
    result[status] += 1;
  });
  return result;
}

/**
 * The position text. While a search or filter is on (`matching`), the list
 * is its matches, so the text counts those.
 */
function positionText({ at, total, matching }) {
  const all = total.toLocaleString();
  if (matching && total === 0) return "No matches";
  const matches = matching ? (total === 1 ? " match" : " matches") : "";
  if (at > 0) return `${at.toLocaleString()} of ${all}${matches}`;
  return matching ? `Not in the ${all}${matches}` : `${all} in this list`;
}

/**
 * How many exams the list has, at the end of its search. While a search or
 * filter is on it's filled, and says how many of them are left. `short` is
 * for a narrow search with the total in view elsewhere: the matches alone,
 * and nothing while there is no search, which leaves the room for typing.
 */
function ListCount({ shown, total, filtered, idLabel, short }) {
  const noun = idLabel === "File" ? "file" : "exam";
  const all = total.toLocaleString();
  if (short && !filtered) return null;
  return (
    <span
      className={`iec-explorer__list-count${filtered ? " is-filtered" : ""}`}
      role="status"
    >
      {filtered
        ? `${shown.toLocaleString()}${short ? "" : ` of ${all}`}`
        : `${all} ${noun}${total === 1 ? "" : "s"}`}
    </span>
  );
}

/**
 * Under the card of the exam pointed at on the title bar's slider: where the
 * open exam is, and how many are done, skipped and still pending, each after
 * a dot in its status colour. The slider itself is only its line, so this is
 * where those numbers are. Without statuses (a list that has none), the
 * place alone.
 */
function TrackSummary({ at, total, matching, counts }) {
  const place = positionText({ at, total, matching });
  const shown = counts
    ? ["done", "skipped", "pending"].filter(
        (status) => status === "done" || counts[status] > 0,
      )
    : [];
  return (
    <span className="exam-peek__summary">
      <span>{at > 0 ? `Open: ${place}` : place}</span>
      {shown.length > 0 && (
        <span className="exam-peek__counts">
          {shown.map((status) => (
            <span key={status} className="exam-peek__status">
              <span className={`iec-explorer__dot is-${status}`} />
              {`${counts[status].toLocaleString()} ${status}`}
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

/**
 * Where the open exam is in the list, and each exam's status, as a bar to
 * scrub through the list with (ExamListTrack), then one line: "6 of 43" and
 * how many have each status. While the pointer is on the bar, a card shows
 * the exam under it; dragging opens the exam the pointer rests on
 * (`onDragOpen`). Under Navigation's box when that's laid out search first,
 * in it with the exam slider layout. `compact`, under the title bar's strip
 * of exams, it is the bar alone: the line's words go on the card instead
 * (TrackSummary), shown while the pointer is on the bar.
 */
function ListPosition({
  kind,
  ids,
  current,
  counts,
  hasStatuses,
  statusOf,
  onPick,
  onDragOpen,
  matching = false,
  reordered = false,
  compact = false,
}) {
  const total = ids.length;
  const at = ids.indexOf(current) + 1;
  const [previewed, setPreviewed] = useState(null);
  useWarmTrackThumbnails(kind, ids, previewed);
  // Settings > Reviews: the pause before a drag opens an exam.
  useSettings();
  const dragOpenDelayMs = settingValue("examBarDragDelayMs");
  return (
    <div
      className={`iec-explorer__position${compact ? " is-compact" : ""}${
        compact && matching ? " is-matching" : ""
      }${compact && reordered ? " is-reordered" : ""}`}
      // Compact, the marks on the bar are an exam wide (NavigationPanel.css).
      style={compact ? { "--total": Math.max(total, 1) } : undefined}
    >
      <ExamListTrack
        ids={ids}
        current={current}
        statusOf={statusOf}
        onPick={onPick}
        onPreview={setPreviewed}
        renderPreview={(id, index) => (
          <>
            <ExamPeekCard
              kind={kind}
              id={id}
              place={index + 1}
              total={total}
              status={statusOf(id)}
            />
            {compact && (
              <TrackSummary
                at={at}
                total={total}
                matching={matching}
                counts={hasStatuses ? counts : null}
              />
            )}
          </>
        )}
        onDragOpen={onDragOpen}
        dragOpenDelayMs={dragOpenDelayMs}
      />
      {!compact && (
        <div className="iec-explorer__position-text">
          <span>{positionText({ at, total, matching })}</span>
          {hasStatuses && <StatusCounts counts={counts} />}
        </div>
      )}
    </div>
  );
}

/** One button that steps through the tile sizes, showing the one in use. */
function TileSizeCycle({ tileSize, onChoose }) {
  const sizes = Object.keys(TILE_SIZES);
  const next = sizes[(sizes.indexOf(tileSize) + 1) % sizes.length];
  const label = `${TILE_SIZES[tileSize].label}. Press for ${TILE_SIZES[
    next
  ].label.toLowerCase()}`;
  return (
    <button
      type="button"
      className="iec-explorer__icon-button"
      title={label}
      aria-label={label}
      onClick={() => onChoose(next)}
    >
      <MaterialIcon icon={TILE_SIZES[tileSize].icon} />
    </button>
  );
}

export default function IecExplorer() {
  const explorer = useContext(IecExplorerContext);
  if (!explorer?.kind) return null;
  return <ExplorerCard {...explorer} />;
}

/**
 * The grid itself. In a side panel it's a card (`layout` "card"). The
 * Explorer's pages (features/explorer) show the same grid as a whole page
 * (`layout` "page"): columns to fit the width, no title or fold of its own,
 * and its search and filters remembered under `memoryKey`. There a click or
 * Enter opens an exam (`onOpen`), the button in a tile's corner previews it
 * (`onPreview`), and the arrow keys move the choice along the grid
 * (`onSelect`).
 */
export function ExplorerCard({
  kind,
  items,
  currentId,
  onSelect,
  onOpen,
  onPreview,
  idLabel = "IEC",
  layout = "card",
  memoryKey = null,
}) {
  const dispatch = useDispatch();
  const isPage = layout === "page";
  // On a page, tiles can turn in 3D under the pointer (the "3D" switch).
  const [cards3dOn] = useCards3d("review");
  const listLoading = !Array.isArray(items);
  const ids = useMemo(
    () => (Array.isArray(items) ? items.map(idOf).filter(Boolean) : []),
    [items],
  );
  const orderOf = useMemo(
    () => new Map(ids.map((id, index) => [id, index + 1])),
    [ids],
  );
  const current = currentId == null ? null : String(currentId);

  const tileSizeKey = isPage ? PAGE_TILE_SIZE_KEY : TILE_SIZE_KEY;
  // Folded until the curator opens it: in the Navigation card, Previous and
  // Next are the everyday way on, and the grid is there to jump.
  const [foldChosen, setFolded] = useState(
    () => readPreference(FOLDED_KEY, "1") === "1",
  );
  // A page has nothing to fold into.
  const folded = foldChosen && !isPage;
  const [tileSize, setTileSize] = useState(() => {
    const stored = readPreference(tileSizeKey, "medium");
    return TILE_SIZES[stored] ? stored : "medium";
  });
  // Set when typing a search opened the thumbnails, so clearing it folds
  // them again. Opening or folding by hand clears it.
  const openedBySearchRef = useRef(false);
  const toggleFolded = () => {
    openedBySearchRef.current = false;
    sortWalksAgain();
    setFolded((wasFolded) => {
      writePreference(FOLDED_KEY, wasFolded ? "0" : "1");
      return !wasFolded;
    });
  };
  const chooseTileSize = (size) => {
    setTileSize(size);
    writePreference(tileSizeKey, size);
  };

  // Details fetched this session. Rows without any yet show the ones
  // remembered from earlier sessions (peekRowInfo).
  const [infos, setInfos] = useState({});
  const [query, setQuery] = useRememberedState(memoryKey, "query", "");
  // A search shows its results: typing opens folded thumbnails for the
  // while, and not as the saved choice.
  const changeQuery = (value) => {
    setQuery(value);
    if (isPage) return;
    const searching = value.trim() !== "";
    if (searching && foldChosen) {
      openedBySearchRef.current = true;
      setFolded(false);
    } else if (!searching && openedBySearchRef.current) {
      openedBySearchRef.current = false;
      setFolded(true);
    }
  };
  const [statusFilter, setStatusFilter] = useRememberedState(
    memoryKey,
    "status",
    "all",
  );
  // Type, Loaded and PHI? combine (AND) with the status filter.
  const [typeFilter, setTypeFilter] = useRememberedState(
    memoryKey,
    "type",
    "all",
  );
  const [loadedFilter, setLoadedFilter] = useRememberedState(
    memoryKey,
    "loaded",
    false,
  );
  const [phiFilter, setPhiFilter] = useRememberedState(memoryKey, "phi", false);
  const [favoriteFilter, setFavoriteFilter] = useRememberedState(
    memoryKey,
    "favorite",
    false,
  );
  // The grid's order. One kept from another kind of list may not be offered
  // here: the review's order then.
  const [orderChosen, setOrderChosen] = useRememberedState(
    memoryKey,
    "order",
    REVIEW_ORDER,
  );
  const orders = ordersFor(kind);
  const order = orders.includes(orderChosen) ? orderChosen : REVIEW_ORDER;
  // Counts the choices, so choosing the same order again sorts again.
  const [orderChoices, setOrderChoices] = useState(0);
  // In the viewer Next and Previous walk the order, so it is kept from one
  // exam page to the next: by review, Mask and Mask review as one.
  const { pathname } = useLocation();
  const walkName = useMemo(() => {
    const place = isPage ? null : placeOfViewerPath(pathname);
    return place?.scope === "vr" ? `${place.format}:${place.id}` : null;
  }, [isPage, pathname]);

  // The exams starred as favorites, and each tile's exam as a star keeps it:
  // in the review this page shows. One object per exam, so a tile isn't drawn
  // again for it.
  const favoriteWalk = useMemo(() => examOfKind(kind, ""), [kind]);
  const favoriteIds = useFavoriteIds(favoriteWalk?.format);
  const reviewId = reviewOfPath(pathname);
  const favoriteExams = useMemo(
    () => new Map(ids.map((id) => [id, examOfKind(kind, id, reviewId)])),
    [ids, kind, reviewId],
  );
  const favoritesHere = useMemo(
    () => ids.filter((id) => favoriteIds.has(id)),
    [ids, favoriteIds],
  );
  const favoriteCount = favoritesHere.length;

  const infoFor = useCallback(
    (id) => infos[id] ?? peekRowInfo(kind, id),
    [infos, kind],
  );

  const showDrafts = kind === "mask";
  const draftIds = useSyncExternalStore(
    subscribeMaskDrafts,
    getMaskDraftIds,
    getMaskDraftIds,
  );

  // Details go one at a time while the exam on screen downloads.
  const loading = useSelector((state) => state.options.loading);
  useEffect(() => {
    setExplorerExamLoading(loading);
  }, [loading]);

  const loadedIds = useSyncExternalStore(
    subscribeLoadedExams,
    getLoadedExamIds,
    getLoadedExamIds,
  );
  // Moving on and finishing a load are when the exam cache evicts.
  useEffect(() => {
    pruneLoadedExams();
  }, [loading, current]);
  // Check the exam on screen until it's wholly in the cache (null: this
  // route's exams aren't tracked).
  useEffect(() => {
    if (!current) return undefined;
    let cancelled = false;
    let timer = null;
    const check = () => {
      checkExamLoaded(kind, current)
        .catch((error) => {
          // The mark is a nicety: log it and keep checking, but never toast.
          console.warn(
            "[IecExplorer] couldn't check the cache:",
            describeError(error),
          );
          return false;
        })
        .then((isLoaded) => {
          if (!cancelled && isLoaded === false) {
            timer = setTimeout(check, LOADED_CHECK_MS);
          }
        });
    };
    check();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [kind, current]);

  // Re-render as size estimates land; the value itself isn't needed.
  useSyncExternalStore(
    subscribeSizeEstimates,
    getSizeEstimatesVersion,
    getSizeEstimatesVersion,
  );
  // The exact size once loaded; a ~estimate before that.
  const sizeLabelFor = (id) => {
    if (loadedIds.has(id)) {
      const label = formatSize(getLoadedExamSizeBytes(id));
      if (label) return label;
    }
    const estimate = formatSize(getCachedSizeEstimate(id));
    return estimate ? `~${estimate}` : null;
  };

  // Details arrive a request at a time; apply them at most once a frame.
  const mountedRef = useRef(true);
  const pendingInfosRef = useRef(new Map());
  const infoFrameRef = useRef(0);
  const applyInfo = useCallback((id, info) => {
    if (!mountedRef.current) return;
    pendingInfosRef.current.set(id, info);
    if (infoFrameRef.current) return;
    infoFrameRef.current = requestAnimationFrame(() => {
      infoFrameRef.current = 0;
      const pending = pendingInfosRef.current;
      pendingInfosRef.current = new Map();
      setInfos((previous) => {
        let next = previous;
        pending.forEach((info, pendingId) => {
          if (next[pendingId] === info) return;
          if (next === previous) next = { ...previous };
          next[pendingId] = info;
        });
        return next;
      });
    });
  }, []);

  const requestInfo = useCallback(
    (id, options) => {
      getRowInfo(kind, id, options)
        .then((info) => applyInfo(id, info))
        .catch(() => {
          // Logged by the data layer, which forgets it so it's retried.
        });
    },
    [kind, applyInfo],
  );

  // Fill in rows in the background; the ones in view are hurried below.
  useEffect(() => {
    ids.slice(0, MAX_BACKGROUND_ENRICH).forEach((id) => requestInfo(id));
  }, [ids, requestInfo]);

  // Leaving an exam usually means its status was just set: refresh its row.
  const previousIdRef = useRef(current);
  useEffect(() => {
    const previousId = previousIdRef.current;
    previousIdRef.current = current;
    if (!previousId || previousId === current || !ids.includes(previousId)) {
      return;
    }
    requestInfo(previousId, { fresh: true, urgent: true });
  }, [current, ids, requestInfo]);

  const statusOf = useCallback(
    (id) => statusKind(kind, infoFor(id)?.status),
    [kind, infoFor],
  );

  const counts = useMemo(() => countStatuses(ids, statusOf), [ids, statusOf]);
  // The exam page's card tells the review actions how many exams have each
  // decision (features/readouts). The Explorer page's grid isn't an exam's.
  useEffect(() => {
    if (isPage) return;
    setReviewTally(tallyReview(kind, ids, current, infoFor));
  }, [isPage, kind, ids, current, infoFor]);
  // No statuses (NIfTI): no dots, status filter or progress bar.
  const hasStatuses = counts.known > 0;
  const finished = counts.done + counts.skipped;

  const draftCount = useMemo(
    () => (showDrafts ? ids.filter((id) => draftIds.has(id)).length : 0),
    [showDrafts, ids, draftIds],
  );

  const typeCounts = useMemo(() => {
    const result = { volume: 0, stack: 0 };
    ids.forEach((id) => {
      const volumetric = infoFor(id)?.volumetric;
      if (volumetric === true) result.volume += 1;
      else if (volumetric === false) result.stack += 1;
    });
    return result;
  }, [ids, infoFor]);
  // Only worth offering when the list mixes both.
  const showTypeFilter = typeCounts.volume > 0 && typeCounts.stack > 0;

  const loadedCount = useMemo(
    () => ids.filter((id) => loadedIds.has(id)).length,
    [ids, loadedIds],
  );

  // Text found on thumbnails, as their checks finish.
  const textVersion = useSyncExternalStore(
    subscribeThumbnailText,
    getThumbnailTextVersion,
    getThumbnailTextVersion,
  );
  const textFor = useCallback(
    (id) => getThumbnailText(kind, id),
    // A new version means new results: tiles and counts read them again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, textVersion],
  );
  // Each tile's PHI flag: the viewer's check once the exam has been opened,
  // its header before that, and text on its thumbnail (lib/tilePhi).
  const phiSnapshot = usePhiSnapshot();
  // The same rules run on each tile's details and file header before it's
  // opened.
  const tileFindingsVersion = useSyncExternalStore(
    subscribeTileFindings,
    getTileFindingsVersion,
    getTileFindingsVersion,
  );
  const phiFor = useCallback(
    (id) =>
      tilePhiFlag({
        kind,
        id,
        summary: getExamSummary(phiExamKey(kind, id)),
        bodyPart: infoFor(id)?.bodyPart,
        text: textFor(id),
      }),
    // A new snapshot or version means findings may have changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, infoFor, textFor, phiSnapshot, tileFindingsVersion],
  );
  const phiCounts = useMemo(() => {
    const result = { flagged: 0, textChecked: 0 };
    ids.forEach((id) => {
      if (phiFor(id)) result.flagged += 1;
      const text = textFor(id);
      if (text && !text.failed) result.textChecked += 1;
    });
    return result;
  }, [ids, phiFor, textFor]);

  // A filter whose last exam goes (a draft submitted, an exam evicted) falls
  // back, rather than leaving an empty list behind a hidden control.
  useEffect(() => {
    if (statusFilter === DRAFT_FILTER && draftCount === 0) {
      setStatusFilter("all");
    }
  }, [statusFilter, draftCount, setStatusFilter]);
  useEffect(() => {
    if (loadedFilter && loadedCount === 0) setLoadedFilter(false);
  }, [loadedFilter, loadedCount, setLoadedFilter]);
  useEffect(() => {
    if (phiFilter && phiCounts.flagged === 0) setPhiFilter(false);
  }, [phiFilter, phiCounts.flagged, setPhiFilter]);
  useEffect(() => {
    if (listLoading) return;
    if (favoriteFilter && favoriteCount === 0) setFavoriteFilter(false);
  }, [listLoading, favoriteFilter, favoriteCount, setFavoriteFilter]);

  // The exams the search and filters leave, in the review's order: what the
  // list bar shows.
  const matchIds = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ids.filter((id) => {
      const info = infoFor(id);
      if (statusFilter === DRAFT_FILTER) {
        if (!draftIds.has(id)) return false;
      } else if (statusFilter !== "all" && statusOf(id) !== statusFilter) {
        return false;
      }
      if (typeFilter === "volume" && info?.volumetric !== true) return false;
      if (typeFilter === "stack" && info?.volumetric !== false) return false;
      if (loadedFilter && !loadedIds.has(id)) return false;
      if (phiFilter && !phiFor(id)) return false;
      if (favoriteFilter && !favoriteIds.has(id)) return false;
      if (!q) return true;
      return `${id} ${info?.secondary ?? ""}`.toLowerCase().includes(q);
    });
  }, [
    ids,
    infoFor,
    statusOf,
    query,
    statusFilter,
    typeFilter,
    loadedFilter,
    loadedIds,
    phiFilter,
    phiFor,
    favoriteFilter,
    favoriteIds,
    draftIds,
  ]);
  // Rows past the background fill arrive only as they're scrolled to, when
  // they mustn't move.
  const awaitsDetails = useCallback(
    (id) => orderOf.get(id) <= MAX_BACKGROUND_ENRICH,
    [orderOf],
  );
  // The same exams as the grid shows them. Sorted again when the list
  // changes, an order is chosen or the explorer opens, and not in between.
  // The route may hand over the same list anew with each exam: what's in it
  // counts, not the array.
  const listKey = useMemo(() => ids.join(","), [ids]);
  const refreshKey = useMemo(
    () => ({ listKey, orderChoices, folded }),
    [listKey, orderChoices, folded],
  );
  const visibleIds = useExamOrder({
    kind,
    ids: matchIds,
    order,
    infoFor,
    awaitsDetails,
    refreshKey,
    holdName: walkName,
  });
  const filtered =
    query.trim() !== "" ||
    statusFilter !== "all" ||
    typeFilter !== "all" ||
    loadedFilter ||
    phiFilter ||
    favoriteFilter;
  const matchCounts = useMemo(
    () => (filtered ? countStatuses(matchIds, statusOf) : counts),
    [filtered, matchIds, statusOf, counts],
  );
  // The title bar's strip of exams shows what the grid shows (explorerShown).
  const reordered = order !== REVIEW_ORDER;
  useEffect(() => {
    if (isPage) return undefined;
    // With the Favorites filter and the review's starred exams, so the title
    // bar's Favorites list can turn the filter on and off (FavoritesMenu).
    setExplorerShown({
      kind,
      ids: visibleIds,
      reordered,
      favoritesOnly: favoriteFilter,
      favoritesHere,
      setFavoritesOnly: setFavoriteFilter,
    });
    return () => setExplorerShown(null);
  }, [
    isPage,
    kind,
    visibleIds,
    reordered,
    favoriteFilter,
    favoritesHere,
    setFavoriteFilter,
  ]);
  const clearFilters = () => {
    changeQuery("");
    setStatusFilter("all");
    setTypeFilter("all");
    setLoadedFilter(false);
    setPhiFilter(false);
    setFavoriteFilter(false);
  };

  // ————— The grid, rendered a window of rows at a time —————
  const listRef = useRef(null);
  const [listSize, setListSize] = useState({ width: 0, height: 0, scale: 1 });
  const [scrollTop, setScrollTop] = useState(0);
  const scrollFrameRef = useRef(0);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      // Captions grow with Appearance's interface size.
      const scale =
        parseFloat(getComputedStyle(list).getPropertyValue("--ui-scale")) || 1;
      setListSize((previous) =>
        previous.width === width &&
        previous.height === height &&
        previous.scale === scale
          ? previous
          : { width, height, scale },
      );
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(infoFrameRef.current);
      cancelAnimationFrame(scrollFrameRef.current);
    };
  }, []);

  const chooseOrder = (key) => {
    sortWalksAgain();
    setOrderChosen(key);
    setOrderChoices((count) => count + 1);
    if (listRef.current) listRef.current.scrollTop = 0;
  };

  const handleScroll = () => {
    if (scrollFrameRef.current) return;
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = 0;
      setScrollTop(listRef.current?.scrollTop ?? 0);
    });
  };

  const { caption } = TILE_SIZES[tileSize];
  const gap = isPage ? PAGE_GAP_PX : GAP_PX;
  // A folded card, or a collapsed column, measures 0: no tiles then, so
  // hidden tiles don't download thumbnails, and the last sensible layout.
  const listShown = listSize.width > 0 && listSize.height > 0;
  const listWidth = listSize.width || DEFAULT_WIDTH_PX;
  const columns = isPage
    ? columnsThatFit(listWidth, PAGE_TILE_PX[tileSize], gap)
    : TILE_SIZES[tileSize].columns;
  const tileWidth = (listWidth - gap * (columns - 1)) / columns;
  const captionHeight = caption ? CAPTION_PX * listSize.scale : 0;
  const rowHeight = tileWidth + captionHeight + gap;
  const rowCount = Math.ceil(visibleIds.length / columns);
  const firstRow = Math.max(
    0,
    Math.floor(scrollTop / rowHeight) - OVERSCAN_ROWS,
  );
  const lastRow = listShown
    ? Math.min(
        rowCount,
        Math.ceil((scrollTop + listSize.height) / rowHeight) + OVERSCAN_ROWS,
      )
    : 0;
  const windowIds = useMemo(
    () => visibleIds.slice(firstRow * columns, lastRow * columns),
    [visibleIds, firstRow, lastRow, columns],
  );

  // Tiles in view get their details first.
  useEffect(() => {
    windowIds.forEach((id) => requestInfo(id, { urgent: true }));
  }, [windowIds, requestInfo]);

  // Read when scrolling, so the grid doesn't follow every filter change.
  const visibleIdsRef = useRef(visibleIds);
  visibleIdsRef.current = visibleIds;
  const scrollToCurrent = useCallback(
    (align) => {
      const list = listRef.current;
      const index = visibleIdsRef.current.indexOf(current);
      if (!list || index < 0) return;
      const top = Math.floor(index / columns) * rowHeight;
      const bottom = top + rowHeight - gap;
      if (align === "center") {
        list.scrollTop = top - (list.clientHeight - rowHeight) / 2;
      } else if (top < list.scrollTop) {
        list.scrollTop = top;
      } else if (bottom > list.scrollTop + list.clientHeight) {
        list.scrollTop = bottom - list.clientHeight;
      }
    },
    [current, columns, rowHeight, gap],
  );

  // Keep the open exam in view as the curator moves on, when the list
  // arrives, and when the grid first shows or changes size. Not on every
  // filter change, so searching doesn't pull the grid back to it.
  useEffect(() => {
    if (listShown) scrollToCurrent();
  }, [scrollToCurrent, listShown, ids]);

  // Tiles get a stable handler, so they re-render only when their own row
  // changes. A narrow screen's drawer closes, as with Previous and Next.
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const selectExam = useCallback(
    (id) => {
      dispatch(setCompactPanel(null));
      onSelectRef.current?.(id);
    },
    [dispatch],
  );
  // The list bar opens exams during a drag; a narrow screen's drawer stays
  // open under the pointer until it lets go (selectExam then).
  const openWhileDragging = useCallback((id) => onSelectRef.current?.(id), []);
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const openExam = useCallback((id) => onOpenRef.current?.(id), []);
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;
  const previewExam = useCallback((id) => onPreviewRef.current?.(id), []);

  // As a page, the keyboard moves the choice along the grid.
  const searchRef = useRef(null);
  useGridKeys({
    enabled: isPage,
    ids: visibleIds,
    current,
    columns,
    onSelect: selectExam,
    onOpen: onOpen ? openExam : undefined,
    searchRef,
  });
  // Enter in the search box hands the keyboard to the results.
  const leaveSearch = (event) => {
    if (event.key !== "Enter") return;
    event.currentTarget.blur();
    if (!visibleIds.includes(current) && visibleIds.length > 0) {
      selectExam(visibleIds[0]);
    }
  };

  const statusCount = (key) =>
    key === "all" ? ids.length : (counts[key] ?? 0);
  const toggleTypeFilter = (type) =>
    setTypeFilter((active) => (active === type ? "all" : type));
  const currentShown = current != null && visibleIds.includes(current);

  // Appearance > Navigation layout (components/navigationLayout.js): the
  // search goes above Navigation's buttons ("Search first"), or the exam
  // slider under them ("Exam slider"). Here stay the other one, the filters,
  // and the grid.
  const searchSlot = useNavigationSlot("search");
  const positionSlot = useNavigationSlot("position");
  // Full screen: the slider under the title bar's strip of exams, too.
  const titleBarSlot = useNavigationSlot(TITLE_BAR_SLIDER);
  const inNavigation = !isPage && Boolean(searchSlot || positionSlot);
  // With the exam slider, the exam number in Navigation is the search
  // (NavigationNumber), unless Settings > Reviews keeps it as text.
  useSettings();
  const hasNumberSearch = Boolean(positionSlot) && settingValue("typeNumbers");
  const searchIsElsewhere = Boolean(searchSlot) || hasNumberSearch;
  const changeQueryRef = useRef(changeQuery);
  changeQueryRef.current = changeQuery;
  useEffect(() => {
    if (isPage) return undefined;
    return offerExplorerSearch((text) => changeQueryRef.current(text));
  }, [isPage]);

  // The filters that are on, each with its way off. In a side panel they
  // show as chips under the search, and their number on the Filters button.
  // A search typed in Navigation's box is far from them, or no longer on
  // screen, so it is one too.
  const searchText = query.trim();
  const activeFilters = [
    inNavigation &&
      searchIsElsewhere &&
      searchText !== "" && {
        key: "search",
        label: `“${searchText}”`,
        clear: () => changeQuery(""),
      },
    statusFilter !== "all" && {
      key: "status",
      label:
        statusFilter === DRAFT_FILTER
          ? "Unsubmitted"
          : (STATUS_LABELS[statusFilter] ?? statusFilter),
      clear: () => setStatusFilter("all"),
    },
    phiFilter && {
      key: "phi",
      label: "PHI?",
      clear: () => setPhiFilter(false),
    },
    favoriteFilter && {
      key: "favorite",
      label: "Favorites",
      clear: () => setFavoriteFilter(false),
    },
    typeFilter !== "all" && {
      key: "type",
      label: typeFilter === "volume" ? "3D" : "Stack",
      clear: () => setTypeFilter("all"),
    },
    loadedFilter && {
      key: "loaded",
      label: "Loaded",
      clear: () => setLoadedFilter(false),
    },
  ].filter(Boolean);

  const search = (
    <div className="iec-explorer__search">
      <MaterialIcon icon="search" />
      <input
        ref={searchRef}
        type="search"
        placeholder={`${idLabel} or series`}
        aria-label={`Search ${idLabel} or series`}
        value={query}
        onChange={(event) => changeQuery(event.target.value)}
        onKeyDown={isPage ? leaveSearch : undefined}
      />
    </div>
  );

  const sizeControl = (
    <div className="iec-explorer__sizes" role="group" aria-label="Tile size">
      {Object.entries(TILE_SIZES).map(([size, { icon, label }]) => (
        <button
          key={size}
          type="button"
          className={tileSize === size ? "is-active" : ""}
          aria-pressed={tileSize === size}
          title={label}
          onClick={() => chooseTileSize(size)}
        >
          <MaterialIcon icon={icon} />
        </button>
      ))}
    </div>
  );

  const statusControl = (hasStatuses || draftCount > 0) && (
    <div
      className="iec-explorer__segments"
      role="group"
      aria-label="Filter by status"
    >
      {STATUS_FILTERS.filter(
        ({ key }) => key === "all" || statusCount(key) > 0,
      ).map(({ key, label }) => (
        <button
          key={key}
          type="button"
          className={`iec-explorer__segment${
            statusFilter === key ? " is-active" : ""
          }`}
          aria-pressed={statusFilter === key}
          aria-label={`${label}: ${statusCount(key)}`}
          title={label}
          onClick={() => setStatusFilter(key)}
        >
          {key === "all" ? (
            <span className="iec-explorer__segment-label is-always">
              {label}
            </span>
          ) : (
            <>
              <span className={`iec-explorer__dot is-${key}`} />
              <span className="iec-explorer__segment-label">{label}</span>
            </>
          )}
          <span className="iec-explorer__segment-count">
            {statusCount(key)}
          </span>
        </button>
      ))}
      {draftCount > 0 && (
        <button
          type="button"
          className={`iec-explorer__segment is-draft${
            statusFilter === DRAFT_FILTER ? " is-active" : ""
          }`}
          aria-pressed={statusFilter === DRAFT_FILTER}
          aria-label={`Unsubmitted selections: ${draftCount}`}
          title="Unsubmitted mask selections"
          onClick={() => setStatusFilter(DRAFT_FILTER)}
        >
          <MaterialIcon icon="brush" />
          <span className="iec-explorer__segment-count">{draftCount}</span>
        </button>
      )}
    </div>
  );

  const showControl = (showTypeFilter ||
    loadedCount > 0 ||
    favoriteCount > 0 ||
    phiCounts.flagged > 0) && (
    <div className="iec-explorer__toggles">
      {favoriteCount > 0 && (
        <button
          type="button"
          className={`iec-explorer__toggle is-favorite${
            favoriteFilter ? " is-active" : ""
          }`}
          aria-pressed={favoriteFilter}
          title="Exams starred as favorites. The star on an exam's picture adds it."
          onClick={() => setFavoriteFilter((on) => !on)}
        >
          <MaterialIcon icon="star" />
          Favorites {favoriteCount}
        </button>
      )}
      {phiCounts.flagged > 0 && (
        <button
          type="button"
          className={`iec-explorer__toggle is-phi${
            phiFilter ? " is-active" : ""
          }`}
          aria-pressed={phiFilter}
          title={`Exams flagged for possible PHI: ${phiCounts.flagged}. A flag comes from the viewer's check once an exam has been opened, a header that says it's a head (a face could be visible), or text on the thumbnail (${phiCounts.textChecked} checked so far). A tile without a flag isn't cleared.`}
          onClick={() => setPhiFilter((on) => !on)}
        >
          <MaterialIcon icon="priority_high" />
          PHI? {phiCounts.flagged}
        </button>
      )}
      {showTypeFilter && (
        <>
          <button
            type="button"
            className={`iec-explorer__toggle${
              typeFilter === "volume" ? " is-active" : ""
            }`}
            aria-pressed={typeFilter === "volume"}
            title="Volumes (3D)"
            onClick={() => toggleTypeFilter("volume")}
          >
            <MaterialIcon icon="deployed_code" />
            3D {typeCounts.volume}
          </button>
          <button
            type="button"
            className={`iec-explorer__toggle${
              typeFilter === "stack" ? " is-active" : ""
            }`}
            aria-pressed={typeFilter === "stack"}
            title="Stacks (2D series)"
            onClick={() => toggleTypeFilter("stack")}
          >
            <MaterialIcon icon="layers" />
            Stack {typeCounts.stack}
          </button>
        </>
      )}
      {loadedCount > 0 && (
        <button
          type="button"
          className={`iec-explorer__toggle is-loaded${
            loadedFilter ? " is-active" : ""
          }`}
          aria-pressed={loadedFilter}
          title="Exams wholly in the cache, which reopen instantly"
          onClick={() => setLoadedFilter((on) => !on)}
        >
          <MaterialIcon icon="check_circle" />
          Loaded {loadedCount}
        </button>
      )}
    </div>
  );

  const filterMenuSections = (
    <>
      {statusControl && (
        <MenuSection title="Status">{statusControl}</MenuSection>
      )}
      {showControl && (
        <MenuSection title="Show only">{showControl}</MenuSection>
      )}
      <MenuSection title="Tile size" className="is-sizes">
        {sizeControl}
      </MenuSection>
    </>
  );

  const filterChips = activeFilters.length > 0 && (
    <div className="iec-explorer__chips" aria-label="Filters that are on">
      {activeFilters.map(({ key, label, clear }) => (
        <button
          key={key}
          type="button"
          className="iec-explorer__chip"
          title={`Stop filtering by ${label}`}
          onClick={clear}
        >
          {label}
          <MaterialIcon icon="close" />
        </button>
      ))}
    </div>
  );

  const locateButton = (
    <button
      type="button"
      className="iec-explorer__icon-button"
      title={`Scroll to the open ${idLabel}`}
      aria-label={`Scroll to the open ${idLabel}`}
      disabled={!currentShown}
      onClick={() => scrollToCurrent("center")}
    >
      <MaterialIcon icon="my_location" />
    </button>
  );

  const orderMenu = (
    <ExplorerOrderMenu
      order={order}
      orders={orders}
      onChoose={chooseOrder}
      withText={isPage}
    />
  );

  // As a page there is room for every control in view. A side panel shows
  // the search, and the rest in the Filters menu beside it.
  const controls = isPage ? (
    <div className="iec-explorer__controls">
      <div className="iec-explorer__toolbar">
        {search}
        {orderMenu}
        {sizeControl}
        <Cards3dButton list="review" />
      </div>
      {statusControl}
      {showControl}
    </div>
  ) : (
    <div className="iec-explorer__controls">
      <div className="iec-explorer__toolbar">
        {search}
        {locateButton}
        <ExplorerFilterMenu activeCount={activeFilters.length}>
          {filterMenuSections}
        </ExplorerFilterMenu>
        {orderMenu}
      </div>
      {filterChips}
    </div>
  );

  const pillSearch = inNavigation && (
    <div className="iec-explorer__search is-pill">
      <MaterialIcon icon="search" />
      <input
        ref={searchRef}
        type="search"
        placeholder="Search"
        aria-label={`Search ${idLabel} or series`}
        value={query}
        onChange={(event) => changeQuery(event.target.value)}
      />
      {!listLoading && (
        <ListCount
          shown={visibleIds.length}
          total={ids.length}
          filtered={filtered}
          idLabel={idLabel}
          short={Boolean(positionSlot)}
        />
      )}
    </div>
  );
  const listPosition = inNavigation && !listLoading && (
    <ListPosition
      kind={kind}
      ids={visibleIds}
      matching={filtered}
      current={current}
      counts={matchCounts}
      hasStatuses={hasStatuses}
      statusOf={statusOf}
      onPick={selectExam}
      onDragOpen={openWhileDragging}
    />
  );

  const titleBarPosition =
    !isPage &&
    titleBarSlot &&
    !listLoading &&
    createPortal(
      <ListPosition
        kind={kind}
        ids={visibleIds}
        matching={filtered}
        current={current}
        counts={matchCounts}
        hasStatuses={hasStatuses}
        statusOf={statusOf}
        onPick={selectExam}
        onDragOpen={openWhileDragging}
        compact
      />,
      titleBarSlot,
    );

  const navigationFold = (
    <button
      type="button"
      className="iec-explorer__nav-fold"
      aria-expanded={!folded}
      aria-controls="iec-explorer-body"
      title={folded ? "Show the explorer" : "Hide the explorer"}
      aria-label={folded ? "Show the explorer" : "Hide the explorer"}
      onClick={toggleFolded}
    >
      <MaterialIcon icon="expand_more" className="iec-explorer__chevron" />
    </button>
  );

  // Folded, the explorer leaves the arrow that opens it, with its search
  // beside it where that isn't in Navigation's own box. The search
  // keeps its place in the row when it opens: typing in it opens the
  // thumbnails, and moving it then would take the cursor out of it.
  const navigationParts = inNavigation && (
    <>
      {searchSlot && createPortal(pillSearch, searchSlot)}
      {positionSlot && createPortal(listPosition, positionSlot)}
      <div className="iec-explorer__nav-tools">
        {!searchIsElsewhere && (
          <div className="iec-explorer__nav-row">
            {pillSearch}
            {navigationFold}
          </div>
        )}
        {!folded && !positionSlot && listPosition}
        {(!folded || searchIsElsewhere) && (
          <div className="iec-explorer__nav-row">
            {!folded && (
              <div className="iec-explorer__filter-bar">
                <ExplorerFilterMenu activeCount={activeFilters.length} withText>
                  {filterMenuSections}
                </ExplorerFilterMenu>
                {orderMenu}
                <TileSizeCycle tileSize={tileSize} onChoose={chooseTileSize} />
                {locateButton}
              </div>
            )}
            {searchIsElsewhere && navigationFold}
          </div>
        )}
        {!folded && filterChips}
      </div>
    </>
  );

  return (
    <div
      id="iec-explorer"
      className={`${isPage ? "iec-explorer--page" : "side-panel"} iec-explorer${
        folded ? " is-folded" : ""
      }${inNavigation ? " is-in-navigation" : ""}${
        folded && searchIsElsewhere ? " is-arrow-only" : ""
      }`}
      data-curator-target="explorer"
    >
      {navigationParts}
      {titleBarPosition}
      {!inNavigation && (
        <h2 id="title" className="iec-explorer__title">
          <button
            type="button"
            className="iec-explorer__fold"
            aria-expanded={!folded}
            aria-controls="iec-explorer-body"
            title={folded ? "Show the explorer" : "Fold the explorer"}
            onClick={toggleFolded}
          >
            <MaterialIcon icon="photo_library" />
            <span className="iec-explorer__name">{idLabel} Explorer</span>
            {!listLoading && (
              <span
                className="iec-explorer__count"
                title={
                  hasStatuses
                    ? `${finished} of ${ids.length} done`
                    : `${ids.length} in this list`
                }
              >
                {hasStatuses ? `${finished}/${ids.length}` : ids.length}
              </span>
            )}
            <MaterialIcon
              icon="expand_more"
              className="iec-explorer__chevron"
            />
          </button>
        </h2>
      )}
      {!inNavigation && hasStatuses && (
        <div className="iec-explorer__progress" aria-hidden="true">
          <div
            style={{
              width: `${ids.length ? (finished / ids.length) * 100 : 0}%`,
            }}
          />
        </div>
      )}
      <div
        id="iec-explorer-body"
        className="iec-explorer__body"
        hidden={folded}
      >
        {!inNavigation && controls}
        <div
          ref={listRef}
          className={`wrapper iec-explorer__list is-${tileSize}`}
          onScroll={handleScroll}
        >
          {listLoading && loading && <SkeletonTiles columns={columns} />}
          {listLoading && !loading && (
            <div className="iec-explorer__empty">
              The list hasn&apos;t loaded.
            </div>
          )}
          {!listLoading && (
            <div
              className="iec-explorer__spacer"
              style={{ height: Math.max(0, rowCount * rowHeight - gap) }}
            >
              <div
                className="iec-explorer__grid"
                style={{
                  transform: `translateY(${firstRow * rowHeight}px)`,
                  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                  gridAutoRows: `${tileWidth + captionHeight}px`,
                  gap: `${gap}px`,
                }}
              >
                {windowIds.map((id) => {
                  const phi = phiFor(id);
                  return (
                    <ExplorerTile
                      key={id}
                      kind={kind}
                      id={id}
                      order={orderOf.get(id)}
                      info={infoFor(id)}
                      status={statusOf(id)}
                      selected={id === current}
                      hasDraft={showDrafts && draftIds.has(id)}
                      loaded={loadedIds.has(id)}
                      text={textFor(id)}
                      phiSeverity={phi?.severity ?? null}
                      phiFace={phi?.isFace ?? false}
                      phiText={phi?.isText ?? false}
                      phiTitle={phi?.title ?? null}
                      sizeLabel={sizeLabelFor(id)}
                      showCaption={caption}
                      showType={isPage}
                      hover3d={isPage && cards3dOn}
                      favoriteExam={favoriteExams.get(id)}
                      favorite={favoriteIds.has(id)}
                      onSelect={onOpen ? openExam : selectExam}
                      onPreview={onPreview ? previewExam : undefined}
                    />
                  );
                })}
              </div>
            </div>
          )}
          {!listLoading && visibleIds.length === 0 && (
            <div className="iec-explorer__empty">
              {ids.length === 0 ? "No exams in this list." : "No exams match."}
              {filtered && ids.length > 0 && (
                <button type="button" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

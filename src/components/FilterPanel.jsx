import React from "react";

import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { useSelector } from "react-redux";
import { getValuesForDicomVR } from "@/utilities";
import { useExplorerShown } from "@/components/explorerShown";
import MaterialIcon from "@/components/MaterialIcon";
import {
  getFocusStyle,
  subscribeFocusStyle,
} from "@/features/focus-mode/focusStore";
import { useIsDocked } from "@/features/focus-mode/sideDocks";

import "./FilterPanel.css";

/* The exam filters live in the title bar (Header renders this slot), so they
   take no row above the images. The page that owns them still renders
   <FilterPanel>; it is portalled up into the slot. */
export const HEADER_FILTERS_SLOT = "header-filters";

const DEFAULT_VALUES = {
  type: "All",
  vr: "",
  iec: "",
  file: "",
  series: "",
  timepoint: "",
  maskingStatus: "All",
  reviewStatus: "All",
  processingStatus: "All",
  dicomType: "All",
};

/** The title bar's slot, once it is in the document (it commits with us). */
function useHeaderSlot() {
  const [slot, setSlot] = useState(null);
  useLayoutEffect(() => {
    setSlot(document.getElementById(HEADER_FILTERS_SLOT));
  }, []);
  return slot;
}

/**
 * Whether the fields fit side by side in the title bar's free space. The
 * natural width is measured from the inline layout; whenever what's shown may
 * have changed width (`layoutKey`), the fields go inline again to be measured,
 * before the browser paints. While the CSS folds them anyway (`measurable` is
 * false: Full screen's Icons style) there is nothing to measure.
 */
function useFieldsFit(slot, formRef, layoutKey, measurable) {
  const [fits, setFits] = useState(true);
  const naturalWidth = useRef(null);

  useLayoutEffect(() => {
    naturalWidth.current = null;
    setFits(true);
  }, [layoutKey]);

  useLayoutEffect(() => {
    if (!slot || !formRef.current || !measurable) return undefined;
    if (fits && naturalWidth.current === null) {
      naturalWidth.current = formRef.current.offsetWidth;
    }
    const update = () => setFits(slot.clientWidth >= naturalWidth.current);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(slot);
    return () => observer.disconnect();
    // layoutKey: the width was just cleared above, so it is measured again
    // here; without it a change that left `fits` true compared against nothing.
  }, [slot, formRef, fits, measurable, layoutKey]);

  return fits;
}

/** Closes the folded filters on a click outside them or Esc. */
function useCloseOnOutside(open, setOpen, containerRef, triggerRef) {
  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(event) {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    }
    function onKeyDown(event) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, setOpen, containerRef, triggerRef]);
}

function visibleValues(values, visibility) {
  return Object.keys(visibility).reduce((acc, key) => {
    if (visibility[key]) acc[key] = values[key];
    return acc;
  }, {});
}

function countActive(values) {
  return Object.entries(values).filter(
    ([key, value]) => value && value !== DEFAULT_VALUES[key],
  ).length;
}

function FilterPanel({
  type: initialType,
  vr: initialVr,
  iec: initialIec,
  file: initialFile,
  series: initialSeries,
  timepoint: initialTimepoint,
  maskingStatus: initialMaskingStatus,
  reviewStatus: initialReviewStatus,
  processingStatus: initialProcessingStatus,
  dicomType: initialDicomType,
  dicomTypeOptions: providedDicomTypeOptions,
  onAction,
}) {
  const filterConfig = useSelector((state) => state.presentation.filterConfig);
  const [open, setOpen] = useState(false);
  const formRef = useRef(null);
  const triggerRef = useRef(null);

  // Local state for all supported fields (only visible ones will render)
  const [type, setType] = useState(initialType || "All");
  const [vr, setVr] = useState(initialVr || "");
  const [iec, setIec] = useState(initialIec || "");
  const [file, setFile] = useState(initialFile || "");
  const [series, setSeries] = useState(initialSeries || "");
  const [timepoint, setTimepoint] = useState(initialTimepoint || "");
  const [maskingStatus, setMaskingStatus] = useState(
    initialMaskingStatus || "All",
  );
  const [reviewStatus, setReviewStatus] = useState(
    initialReviewStatus || "All",
  );
  const [processingStatus, setProcessingStatus] = useState(
    initialProcessingStatus || "All",
  );
  const [dicomType, setDicomType] = useState(initialDicomType || "All");
  const [dicomTypeOptions, setDicomTypeOptions] = useState(
    Array.isArray(providedDicomTypeOptions) && providedDicomTypeOptions.length
      ? providedDicomTypeOptions
      : ["All"],
  );

  // Keep state in sync if route props change
  useEffect(() => {
    setType(initialType || "All");
  }, [initialType]);
  useEffect(() => {
    setVr(initialVr || "");
  }, [initialVr]);
  useEffect(() => {
    setIec(initialIec || "");
  }, [initialIec]);
  useEffect(() => {
    setFile(initialFile || "");
  }, [initialFile]);
  useEffect(() => {
    setSeries(initialSeries || "");
  }, [initialSeries]);
  useEffect(() => {
    setTimepoint(initialTimepoint || "");
  }, [initialTimepoint]);
  useEffect(() => {
    setMaskingStatus(initialMaskingStatus || "All");
  }, [initialMaskingStatus]);
  useEffect(() => {
    setReviewStatus(initialReviewStatus || "All");
  }, [initialReviewStatus]);
  useEffect(() => {
    setProcessingStatus(initialProcessingStatus || "All");
  }, [initialProcessingStatus]);
  useEffect(() => {
    setDicomType(initialDicomType || "All");
  }, [initialDicomType]);

  // Prefer provided options when available; otherwise fetch
  useEffect(() => {
    if (
      Array.isArray(providedDicomTypeOptions) &&
      providedDicomTypeOptions.length
    ) {
      setDicomTypeOptions(providedDicomTypeOptions);
      return;
    }
    const vrId = initialVr;
    if (!vrId) {
      setDicomTypeOptions(["All"]);
      return;
    }
    getValuesForDicomVR(vrId)
      .then((values) => {
        const list = Array.from(
          new Set(
            (values?.dicom_file_types || [])
              .map((it) => it?.dicom_file_type)
              .filter(Boolean),
          ),
        );
        const opts = ["All", ...list];
        if (dicomType && dicomType !== "All" && !opts.includes(dicomType)) {
          opts.splice(1, 0, dicomType);
        }
        setDicomTypeOptions(opts);
      })
      .catch(() => {
        setDicomTypeOptions(["All"]);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialVr, providedDicomTypeOptions]);

  const visibility = (filterConfig && filterConfig.visibility) || {};
  const values = {
    type,
    vr,
    iec,
    file,
    series,
    timepoint,
    maskingStatus,
    reviewStatus,
    processingStatus,
    dicomType,
  };
  const shown = visibleValues(values, visibility);
  // "Favorites only" is the IEC Explorer's own filter (explorerShown): it is
  // here on the pages that have an explorer, and applies at once.
  const explorer = useExplorerShown();
  const favoritesOnly = Boolean(explorer?.favoritesOnly);
  const canFilterFavorites = Boolean(explorer?.setFavoritesOnly);
  const favoritesHere = explorer?.favoritesHere?.length ?? 0;
  const activeCount = countActive(shown) + (favoritesOnly ? 1 : 0);

  const slot = useHeaderSlot();
  const focusStyle = useSyncExternalStore(subscribeFocusStyle, getFocusStyle);
  const docked = useIsDocked("top");
  const layoutKey = [
    Object.keys(shown).join(),
    canFilterFavorites,
    dicomTypeOptions.join(),
    focusStyle,
    docked,
  ].join("|");
  // A title bar that is a dock, and Full screen's Icons style, fold the
  // filters whatever the room.
  const foldedByStyle = docked || focusStyle === "icons";
  const fits =
    useFieldsFit(slot, formRef, layoutKey, !foldedByStyle) && !foldedByStyle;
  useCloseOnOutside(open, setOpen, formRef, triggerRef);

  /** Sends the visible fields, with `changes` applied over what's typed. */
  const applyFilters = (changes = {}) => {
    if (!onAction) return;
    onAction(visibleValues({ ...values, ...changes }, visibility));
  };

  // A dropdown applies as soon as it changes; there is nothing to confirm.
  const selectChanged = (key, setValue) => (event) => {
    setValue(event.target.value);
    applyFilters({ [key]: event.target.value });
  };

  // Typed fields apply on Enter.
  const submitOnEnter = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyFilters();
    }
  };

  const form = (
    <form
      id="filter-panel"
      ref={formRef}
      data-curator-target="filters"
      data-fits={fits ? "true" : "false"}
      data-open={open ? "true" : "false"}
      aria-label="Exam filters"
      onSubmit={(event) => {
        event.preventDefault();
        applyFilters();
      }}
    >
      <button
        type="button"
        ref={triggerRef}
        className="filter-fold-button"
        // Its name, where the Dock style shows only its icon.
        data-tip="Exam filters"
        aria-expanded={open}
        aria-controls="exam-filter-fields"
        onClick={() => setOpen((isOpen) => !isOpen)}
      >
        <MaterialIcon icon="filter_list" />
        <span>Filters</span>
        {activeCount > 0 && (
          <span className="filter-count" aria-label={`${activeCount} active`}>
            {activeCount}
          </span>
        )}
        <MaterialIcon icon={open ? "expand_less" : "expand_more"} />
      </button>
      <div className="filter-fields" id="exam-filter-fields">
        {canFilterFavorites && (
          <label className="filter-field--favorites">
            <span>Favorites</span>
            <button
              type="button"
              role="switch"
              id="filter-favorites"
              aria-checked={favoritesOnly}
              // With none starred there would be nothing to show.
              disabled={!favoritesOnly && favoritesHere === 0}
              data-tip={
                favoritesHere === 0
                  ? "No exam of this review is a favorite yet"
                  : "Show only this review's favorites: Next and Previous keep to them"
              }
              onClick={() => explorer.setFavoritesOnly(!favoritesOnly)}
            >
              <MaterialIcon icon="star" />
              {favoritesOnly ? "Only" : "All"}
            </button>
          </label>
        )}
        {visibility.type && (
          <label>
            <span>Type</span>
            <select
              id="filter-type"
              value={type}
              onChange={selectChanged("type", setType)}
            >
              <option>All</option>
              <option>DICOM</option>
              <option>NIFTI</option>
            </select>
          </label>
        )}

        {visibility.vr && (
          <label>
            <span>VR</span>
            <input
              id="filter-vr"
              type="text"
              placeholder="VR"
              maxLength="4"
              size="6"
              value={vr}
              onChange={(e) => setVr(e.target.value)}
              onKeyDown={submitOnEnter}
            />
          </label>
        )}

        {visibility.iec && (
          <label>
            <span>IEC</span>
            <input
              id="filter-iec"
              type="text"
              placeholder="IEC"
              maxLength="8"
              size="8"
              value={iec}
              onChange={(e) => setIec(e.target.value)}
              onKeyDown={submitOnEnter}
            />
          </label>
        )}

        {visibility.file && (
          <label>
            <span>File</span>
            <input
              id="filter-file"
              type="text"
              placeholder="File"
              maxLength="8"
              size="8"
              value={file}
              onChange={(e) => setFile(e.target.value)}
              onKeyDown={submitOnEnter}
            />
          </label>
        )}

        {visibility.series && (
          <label className="filter-field--series">
            <span>Series</span>
            <input
              id="filter-series"
              type="text"
              placeholder="Series"
              size="18"
              value={series}
              onChange={(e) => setSeries(e.target.value)}
              onKeyDown={submitOnEnter}
            />
          </label>
        )}

        {visibility.timepoint && (
          <label>
            <span>Timepoint</span>
            <input
              id="filter-timepoint"
              type="text"
              placeholder="Timepoint"
              maxLength="4"
              size="6"
              value={timepoint}
              onChange={(e) => setTimepoint(e.target.value)}
              onKeyDown={submitOnEnter}
            />
          </label>
        )}

        {visibility.maskingStatus && (
          <label>
            <span>Masking status</span>
            <select
              id="filter-masking-status"
              value={maskingStatus}
              onChange={selectChanged("maskingStatus", setMaskingStatus)}
            >
              <option>All</option>
              <option>created</option>
              <option>ready-to-process</option>
              <option>in-process</option>
              <option>process-complete</option>
              <option>errored</option>
              <option>accepted</option>
              <option>rejected</option>
              <option>skipped</option>
              <option>nonmaskable</option>
            </select>
          </label>
        )}

        {visibility.reviewStatus && (
          <label>
            <span>Review status</span>
            <select
              id="filter-review-status"
              value={reviewStatus}
              onChange={selectChanged("reviewStatus", setReviewStatus)}
            >
              <option>All</option>
              <option>Unreviewed</option>
              <option>Good</option>
              <option>Bad</option>
              <option>Blank</option>
              <option>Scout</option>
              <option>Other</option>
              <option>Flagged</option>
            </select>
          </label>
        )}

        {visibility.processingStatus && (
          <label>
            <span>Processing status</span>
            <select
              id="filter-processing-status"
              value={processingStatus}
              onChange={selectChanged("processingStatus", setProcessingStatus)}
            >
              <option>All</option>
            </select>
          </label>
        )}

        {visibility.dicomType && (
          <label className="filter-field--image-type">
            <span>Image type</span>
            <select
              id="filter-dicom-type"
              value={dicomType}
              onChange={selectChanged("dicomType", setDicomType)}
            >
              {dicomTypeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </form>
  );

  return slot ? createPortal(form, slot) : form;
}

export default FilterPanel;

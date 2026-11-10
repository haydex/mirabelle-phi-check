/**
 * The tomosynthesis viewer's section of the tools panel. The choices live in the
 * `tomo` option, so they carry across the queue. The linked series doesn't:
 * it belongs to the exam on screen.
 */
import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";

import MaterialButtonSet from "@/components/MaterialButtonSet";
import MaterialIcon from "@/components/MaterialIcon";
import { setOption } from "@/features/optionSlice";
import ToolsSection from "@/features/tools/ToolsSection";
import { messages } from "@/lib/messages";
import { notify } from "@/lib/notify";

import { findLinkableSeries } from "./linkableSeries";
import { SlabMode, TomoLayout } from "./tomoOptions";

const MIN_SLAB_SLICES = 2;
const MONTAGE_TILE_COUNTS = [4, 6, 9, 12, 16, 25];

// `name` is the tooltip and `label` the button's text.
const LAYOUT_BUTTONS = [
  {
    layout: TomoLayout.SINGLE,
    name: "One pane and thumbnails",
    label: "Single",
    icon: "crop_portrait",
  },
  {
    layout: TomoLayout.MONTAGE,
    name: "One pane and a grid of slices",
    label: "Montage",
    icon: "grid_view",
  },
  {
    layout: TomoLayout.LINKED,
    name: "Two series side by side",
    label: "Linked",
    icon: "view_column_2",
  },
];

const SLAB_BUTTONS = [
  {
    mode: SlabMode.OFF,
    name: "No slab: thin slices",
    label: "Off",
    icon: "layers_clear",
  },
  {
    mode: SlabMode.MIP,
    name: "Maximum intensity through the slab",
    label: "MIP",
    icon: "light_mode",
  },
  {
    mode: SlabMode.MINIP,
    name: "Minimum intensity through the slab",
    label: "MinIP",
    icon: "dark_mode",
  },
  {
    mode: SlabMode.AVERAGE,
    name: "Average through the slab",
    label: "Average",
    icon: "blur_linear",
  },
];

const labelsOf = (buttons) =>
  Object.fromEntries(buttons.map(({ name, label }) => [name, label]));

const LAYOUT_LABELS = labelsOf(LAYOUT_BUTTONS);
const SLAB_LABELS = labelsOf(SLAB_BUTTONS);

function ToggleRow({ on, onChange, label, onIcon, offIcon }) {
  return (
    <div className="mask-control-row tomo-toggle-row">
      <button
        type="button"
        className={`mask-visibility-btn ${on ? "is-active" : ""}`}
        aria-pressed={on}
        aria-label={label}
        title={label}
        onClick={() => onChange(!on)}
      >
        <MaterialIcon icon={on ? onIcon : offIcon} />
      </button>
      <span className="tool-control-label tomo-toggle-label">{label}</span>
    </div>
  );
}

function suggestionPrompt(suggestions) {
  if (suggestions === null) return messages.tomo.lookingForSeries;
  return suggestions.length > 0
    ? messages.tomo.chooseSeries
    : messages.tomo.noSeriesNearby;
}

function seriesLabel({ iec, description }) {
  return [`IEC ${iec}`, description].filter(Boolean).join(" · ");
}

function LinkedSeriesControls({ iec, details, linkedScroll, onLinkedScroll }) {
  const dispatch = useDispatch();
  const linkedIec = useSelector((state) => state.options.tomoLinkedIec);
  // Null while they're being looked for.
  const [suggestions, setSuggestions] = useState(null);
  const [typedIec, setTypedIec] = useState("");

  useEffect(() => {
    if (!details) return undefined;
    let cancelled = false;
    setSuggestions(null);
    findLinkableSeries(iec, details).then((series) => {
      if (!cancelled) setSuggestions(series);
    });
    return () => {
      cancelled = true;
    };
  }, [iec, details]);

  const chooseSeries = (value) =>
    dispatch(setOption({ key: "tomoLinkedIec", value }));

  const handleSelect = (event) => {
    chooseSeries(event.target.value || null);
    // A focused select takes the arrow keys, which step through the slices.
    event.target.blur();
  };

  const handleTypedKeyDown = (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const typed = typedIec.trim();
    if (!/^\d+$/.test(typed)) return;
    if (typed === String(iec)) {
      notify.info(messages.tomo.linkedSeriesIsThisExam);
      return;
    }
    chooseSeries(typed);
    setTypedIec("");
    event.target.blur();
  };

  const listed = suggestions ?? [];
  const linkedIsListed = listed.some(
    (series) => String(series.iec) === String(linkedIec),
  );

  return (
    <>
      <div>
        <label htmlFor="tomo-linked-series" className="tool-control-label">
          Linked series
        </label>
        <select
          id="tomo-linked-series"
          value={linkedIec ?? ""}
          onChange={handleSelect}
        >
          <option value="">{suggestionPrompt(suggestions)}</option>
          {listed.map((series) => (
            <option key={series.iec} value={series.iec}>
              {seriesLabel(series)}
            </option>
          ))}
          {linkedIec && !linkedIsListed && (
            <option value={linkedIec}>{seriesLabel({ iec: linkedIec })}</option>
          )}
        </select>
      </div>
      <div>
        <label htmlFor="tomo-linked-iec" className="tool-control-label">
          Or IEC number
        </label>
        <input
          id="tomo-linked-iec"
          type="text"
          inputMode="numeric"
          className="decimate-input"
          value={typedIec}
          placeholder="Press Enter to link"
          onChange={(event) => setTypedIec(event.target.value)}
          onKeyDown={handleTypedKeyDown}
        />
      </div>
      <ToggleRow
        on={linkedScroll}
        onChange={onLinkedScroll}
        label="Scroll together"
        onIcon="link"
        offIcon="link_off"
      />
    </>
  );
}

export default function TomoControls({ iec, details, sliceCount }) {
  const dispatch = useDispatch();
  const tomo = useSelector((state) => state.options.tomo);
  const slabOff = tomo.slabMode === SlabMode.OFF;
  const slabSlices = Math.min(tomo.slabSlices, sliceCount);

  const update = (changes) =>
    dispatch(setOption({ key: "tomo", value: { ...tomo, ...changes } }));

  const layoutButtons = LAYOUT_BUTTONS.map(({ layout, name, icon }) => ({
    name,
    icon,
    action: () => update({ layout }),
  }));
  const slabButtons = SLAB_BUTTONS.map(({ mode, name, icon }) => ({
    name,
    icon,
    action: () => update({ slabMode: mode }),
  }));
  const nameOf = (buttons, key, value) =>
    buttons.find((button) => button[key] === value)?.name;

  const handleTileCount = (event) => {
    update({ montageTiles: Number(event.target.value) });
    // A focused select takes the arrow keys, which step through the slices.
    event.target.blur();
  };

  return (
    <ToolsSection
      id="tomo"
      title="Tomosynthesis"
      label="Tomosynthesis settings"
    >
      <div>
        <p className="tool-control-label">Layout</p>
        <MaterialButtonSet
          labels={LAYOUT_LABELS}
          buttonConfig={layoutButtons}
          initialActiveButton={nameOf(LAYOUT_BUTTONS, "layout", tomo.layout)}
        />
      </div>
      <div>
        <p className="tool-control-label">Slab</p>
        <MaterialButtonSet
          labels={SLAB_LABELS}
          buttonConfig={slabButtons}
          initialActiveButton={nameOf(SLAB_BUTTONS, "mode", tomo.slabMode)}
        />
      </div>
      <div>
        <label
          htmlFor="tomo-slab-slices"
          className="tool-control-label value-label"
        >
          Slab thickness <span>{slabSlices} slices</span>
        </label>
        <input
          id="tomo-slab-slices"
          type="range"
          min={MIN_SLAB_SLICES}
          max={sliceCount}
          step={1}
          value={slabSlices}
          disabled={slabOff}
          onChange={(event) =>
            update({ slabSlices: Number(event.target.value) })
          }
          // A focused slider takes the arrow keys, which step through the slices.
          onPointerUp={(event) => event.currentTarget.blur()}
        />
      </div>
      <ToggleRow
        on={tomo.overview}
        onChange={(overview) => update({ overview })}
        label="Whole stack overview"
        onIcon="visibility"
        offIcon="visibility_off"
      />
      {tomo.layout === TomoLayout.MONTAGE && (
        <div>
          <label htmlFor="tomo-montage-tiles" className="tool-control-label">
            Slices per page
          </label>
          <select
            id="tomo-montage-tiles"
            value={tomo.montageTiles}
            onChange={handleTileCount}
          >
            {MONTAGE_TILE_COUNTS.map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </div>
      )}
      {tomo.layout === TomoLayout.LINKED && (
        <LinkedSeriesControls
          iec={iec}
          details={details}
          linkedScroll={tomo.linkedScroll}
          onLinkedScroll={(linkedScroll) => update({ linkedScroll })}
        />
      )}
    </ToolsSection>
  );
}

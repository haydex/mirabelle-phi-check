/**
 * The Segments panel of a DICOM SEG: its segments, each with show and hide,
 * "only this one", colour, go to it and remove, and below them how the
 * overlay is drawn and what the 3D pane shows.
 *
 * It is a view of segmentStore, which also makes the changes; nothing here
 * edits the SEG.
 */
import React from "react";

import MaterialIcon from "@/components/MaterialIcon";

import {
  BODY,
  SHAPES,
  goToSegment,
  removeSegment,
  restoreRemovedSegments,
  setAllSegmentsVisible,
  setBody,
  setSegmentColor,
  setSegmentLook,
  setSegmentVisible,
  showOnlySegment,
  useSegments,
} from "./segmentStore";
import "./SegPanel.css";

const BODY_CHOICES = [
  { value: BODY.SOLID, label: "Solid" },
  { value: BODY.FADED, label: "Faded" },
  { value: BODY.HIDDEN, label: "Hidden" },
];

// The PHI check reads lettering off the 3D picture, body included.
const BODY_NOTE =
  "Faded and Hidden let the segments show through the body. " +
  "The PHI check of the 3D view then reads a faint body, or none: " +
  "pick Solid to check it.";

const toHex = (color) =>
  `#${color.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;

const fromHex = (hex) =>
  [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

const plural = (count, noun) => `${count} ${noun}${count === 1 ? "" : "s"}`;

function SegmentRow({ segment, canGoTo }) {
  const { index, label, color, visible } = segment;
  const name = label || `Segment ${index}`;

  return (
    <li className={`seg-row${visible ? "" : " is-hidden"}`}>
      <label
        className="seg-swatch"
        title="Change colour"
        style={{ backgroundColor: toHex(color) }}
      >
        <input
          type="color"
          value={toHex(color)}
          aria-label={`Colour of ${name}`}
          onChange={(event) =>
            setSegmentColor(index, fromHex(event.target.value))
          }
        />
      </label>
      <button
        type="button"
        className="seg-name"
        title={canGoTo ? "Scroll the views to this segment" : undefined}
        disabled={!canGoTo}
        onClick={() => goToSegment(index)}
      >
        {name}
      </button>
      <span className="seg-row-actions">
        <button
          type="button"
          className="seg-only"
          title="Show this segment and hide the others"
          onClick={() => showOnlySegment(index)}
        >
          Only
        </button>
        <button
          type="button"
          className="seg-icon-button"
          title="Remove from the views. Restore brings it back."
          aria-label={`Remove ${name}`}
          onClick={() => removeSegment(index)}
        >
          <MaterialIcon icon="delete" />
        </button>
      </span>
      <button
        type="button"
        className="seg-icon-button seg-eye"
        title={visible ? "Hide" : "Show"}
        aria-label={`${visible ? "Hide" : "Show"} ${name}`}
        aria-pressed={visible}
        onClick={() => setSegmentVisible(index, !visible)}
      >
        <MaterialIcon icon={visible ? "visibility" : "visibility_off"} />
      </button>
    </li>
  );
}

function Summary({ listed, removedCount }) {
  const shownCount = listed.filter((segment) => segment.visible).length;
  const shown =
    shownCount === listed.length
      ? plural(listed.length, "segment")
      : `${shownCount} of ${listed.length} shown`;

  return (
    <p className="seg-summary">
      <span>{shown}</span>
      {removedCount > 0 && (
        <>
          <span>{`${removedCount} removed`}</span>
          <button
            type="button"
            className="seg-link"
            onClick={restoreRemovedSegments}
          >
            Restore
          </button>
        </>
      )}
    </p>
  );
}

function Switch({ label, checked, onChange }) {
  return (
    <label className="seg-switch">
      <span>{label}</span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="seg-switch-track" aria-hidden="true" />
    </label>
  );
}

function BodyChoice({ body, disabled }) {
  return (
    <div className="seg-control" title={BODY_NOTE}>
      <span className="seg-control-label" id="seg-body-label">
        Body in 3D
      </span>
      <div className="seg-choice" role="group" aria-labelledby="seg-body-label">
        {BODY_CHOICES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={body === value}
            disabled={disabled}
            onClick={() => setBody(value)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function shapesNote({ status, done, total, missing }) {
  if (status === SHAPES.BUILDING) {
    return `Building the 3D shapes: ${done} of ${total}`;
  }
  if (status === SHAPES.FAILED) {
    return "The 3D shapes couldn't be built. The slice views are complete.";
  }
  if (status === SHAPES.READY && missing.length > 0) {
    return `${plural(missing.length, "segment")} couldn't be drawn in 3D.`;
  }
  return null;
}

function LookControls({ look, body, shapes }) {
  const note = look.shownIn3d ? shapesNote(shapes) : null;

  return (
    <div className="seg-look">
      <div className="seg-control">
        <label className="seg-control-label" htmlFor="seg-fill">
          Fill
        </label>
        <input
          type="range"
          id="seg-fill"
          min={0}
          max={1}
          step={0.05}
          value={look.fillOpacity}
          onChange={(event) =>
            setSegmentLook({ fillOpacity: parseFloat(event.target.value) })
          }
        />
        <span className="seg-value">{Math.round(look.fillOpacity * 100)}%</span>
      </div>
      <Switch
        label="Outline"
        checked={look.outline}
        onChange={(outline) => setSegmentLook({ outline })}
      />
      <Switch
        label="Show in 3D"
        checked={look.shownIn3d}
        onChange={(shownIn3d) => setSegmentLook({ shownIn3d })}
      />
      <BodyChoice body={body} disabled={!look.shownIn3d} />
      <p className="seg-note" aria-live="polite">
        {note}
      </p>
    </div>
  );
}

function ShowAllButton({ listed }) {
  const anyShown = listed.some((segment) => segment.visible);
  const title = anyShown ? "Hide all segments" : "Show all segments";

  return (
    <button
      type="button"
      className="seg-icon-button seg-title-action"
      title={title}
      aria-label={title}
      onClick={() => setAllSegmentsVisible(!anyShown)}
    >
      <MaterialIcon icon={anyShown ? "visibility" : "visibility_off"} />
    </button>
  );
}

export default function SegPanel({ loading = false }) {
  const { open, segments, centers, look, body, shapes } = useSegments();
  const listed = segments.filter((segment) => !segment.removed);
  const removedCount = segments.length - listed.length;

  return (
    <div id="seg-panel" className="side-panel">
      <h2 id="title">
        <MaterialIcon icon="segment" />
        <span>Segments</span>
        {listed.length > 0 && <ShowAllButton listed={listed} />}
      </h2>
      {segments.length === 0 ? (
        <p className="seg-empty">
          {loading && !open
            ? "Loading segments…"
            : "No segment data available."}
        </p>
      ) : (
        <>
          <Summary listed={listed} removedCount={removedCount} />
          <ul className="wrapper seg-list">
            {listed.map((segment) => (
              <SegmentRow
                key={segment.index}
                segment={segment}
                canGoTo={Boolean(centers[segment.index])}
              />
            ))}
          </ul>
          <LookControls look={look} body={body} shapes={shapes} />
        </>
      )}
    </div>
  );
}

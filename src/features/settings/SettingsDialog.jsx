/**
 * The Settings dialog: every tool's default, by section, and how long a
 * change made on the page lasts. Appearance and Memory are the title bar's
 * own panels, shown here as well so everything is in one place. Saved setups
 * keeps the theme, layout and settings by name and in files (savedSetups.js).
 *
 * Defaults are applied by the next exam that opens (settingsStore), never to
 * the one on screen. The PHI Check and Full screen rows are the same switches
 * as on the page, so they apply at once.
 *
 * The search in the header shows the rows of every section that match, ready
 * to change in place; Appearance, Memory and Saved setups are found by their
 * topics and opened from a button.
 */
import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSelector } from "react-redux";

import AppearanceControl from "@/components/AppearanceControl";
import CachePanel from "@/components/CachePanel";
import MaterialIcon from "@/components/MaterialIcon";
import {
  FOCUS_STYLES,
  chooseFocusStyle,
  readFocusStyle,
} from "@/features/focus-mode/FocusModeToggle";
import {
  setEverydayTextLabeled,
  setMarksVisible,
  usePhiSnapshot,
} from "@/features/phi/phiStore";

import SavedSetupsSection from "./SavedSetupsSection";
import { SCOPE_CHOICES, SETTINGS } from "./settingsCatalog";
import {
  chosenValue,
  isCustomized,
  resetSettings,
  setSettingScope,
  setSettingValue,
  settingScope,
  useSettings,
} from "./settingsStore";

// `words` are other words a curator might search for. Appearance, Memory and
// Saved setups are panels of their own, so their `topics` stand in for their
// rows in a search: keep them in step with AppearanceControl, CachePanel and
// SavedSetupsSection.
const SECTIONS = Object.freeze([
  {
    id: "masking",
    label: "Masking",
    icon: "domino_mask",
    note: "How the Mask page starts on each exam.",
    words: "mask box draw",
  },
  {
    id: "mouse",
    label: "Mouse and touch",
    icon: "mouse",
    note: "The tool each button starts as.",
    words: "click button tool finger",
  },
  {
    id: "viewing",
    label: "Viewing",
    icon: "grid_view",
    note: "How exams open.",
    words: "open",
  },
  {
    id: "3d",
    label: "3D",
    icon: "view_in_ar",
    note: "The 3D pane of volume exams.",
    words: "volume render",
  },
  {
    id: "phi",
    label: "PHI Check",
    icon: "shield",
    note: "The same switches as on the PHI Check panel. They apply at once.",
    words: "privacy text",
  },
  {
    id: "reviews",
    label: "Reviews",
    icon: "playlist_play",
    note: "Working through a visual review.",
    words: "vr exam next",
  },
  {
    id: "appearance",
    label: "Appearance",
    icon: "palette",
    note: "The title bar's Appearance menu. Changes show at once.",
    words: "look theme",
    topics: [
      { label: "Layout", words: "simple" },
      { label: "Display mode", words: "light dark system night" },
      { label: "Viewport background", words: "black blend custom colour" },
      { label: "3D viewport background", words: "black blend custom colour" },
      {
        label: "Viewport borders",
        words:
          "pane outline none faint theme custom colour edge thickness width line",
      },
      {
        label: "Active viewport outline",
        words:
          "pane in use selected hover full size highlight subtle accent none custom colour thickness width line",
      },
      {
        label: "Image frame outline",
        words:
          "image edge limits line blue data frame none faint custom colour thickness width",
      },
      {
        label: "Border around all viewports",
        words:
          "container viewer area outline none faint theme custom colour thickness width line",
      },
      {
        label: "Behind viewports",
        words: "frame gap between panes black theme custom colour",
      },
      { label: "Image frame corners", words: "radius round square corner" },
      {
        label: "Navigation panel color",
        words: "colour tint highlight important next previous accent custom",
      },
      {
        label: "Pane renderer tag",
        words:
          "viewport title name native cornerstone version colour accent custom hide",
      },
      {
        label: "Navigation panel text color",
        words: "font ink colour auto custom next previous",
      },
      {
        label: "Navigation panel text weight",
        words: "font style bold medium regular heavy next previous",
      },
      {
        label: "Renderer tag text color",
        words: "font ink colour auto custom native cornerstone tools chip",
      },
      {
        label: "Renderer tag text weight",
        words:
          "font style bold medium regular heavy native cornerstone tools chip",
      },
      { label: "Color theme", words: "colour palette" },
      { label: "Contrast" },
      { label: "Borders", words: "border opacity outline" },
      { label: "Interface size", words: "text font scale bigger smaller" },
      { label: "Background brightness" },
      { label: "Selected buttons" },
      { label: "Shadows" },
      { label: "Accent color", words: "colour saturation brightness" },
      { label: "Colors", words: "colours custom status" },
    ],
  },
  {
    id: "memory",
    label: "Memory",
    icon: "memory",
    note: "The title bar's Memory menu.",
    words: "cache ram",
    topics: [
      { label: "Memory limit", words: "auto custom gb" },
      { label: "Free downloaded files" },
      { label: "Rest the assistant button" },
      { label: "Turn the 3D view at 30 frames a second", words: "fps" },
      { label: "Count the whole app against the limit", words: "tab browser" },
      { label: "Exams kept ready", words: "cached" },
    ],
  },
  {
    id: "setups",
    label: "Saved setups",
    icon: "bookmarks",
    note: "Save your theme, screen layout and settings by name. Export them to a file to use on another computer.",
    words:
      "profile preset theme layout workspace save share backup copy computer",
    topics: [
      { label: "Save what you have now", words: "name store keep" },
      { label: "Apply a saved setup", words: "use load restore switch" },
      { label: "Export to a file", words: "download json share" },
      { label: "Import a file", words: "upload open add" },
    ],
  },
]);

const settingsIn = (sectionId) =>
  SETTINGS.filter(({ section }) => section === sectionId);

const sectionById = (sectionId) => SECTIONS.find(({ id }) => id === sectionId);

/** Radio buttons drawn as one segmented control. */
function Choice({ name, labelId, options, value, onChange }) {
  return (
    <div
      className="settings-choice"
      role="radiogroup"
      aria-labelledby={labelId}
    >
      {options.map((option, index) => {
        const current = option.current?.();
        return (
          <label
            key={String(option.value)}
            className="settings-choice-option"
            title={option.title}
          >
            <input
              type="radio"
              name={name}
              value={index}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span>
              {option.icon && <MaterialIcon icon={option.icon} />}
              {option.label}
              {current && <small>{current}</small>}
            </span>
          </label>
        );
      })}
    </div>
  );
}

function Range({ setting, labelId, value, onChange }) {
  return (
    <div className="settings-range">
      <input
        type="range"
        aria-labelledby={labelId}
        min={setting.min}
        max={setting.max}
        step={setting.step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <output>{setting.format(value)}</output>
    </div>
  );
}

function PresetSelect({ labelId, value, onChange }) {
  const presets = useSelector((state) => state.presentation.presets);
  const names = presets.includes(value) ? presets : [value, ...presets];
  return (
    <select
      className="settings-select"
      aria-labelledby={labelId}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {names.map((name) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
    </select>
  );
}

function TextField({ setting, labelId, value, onChange }) {
  return (
    <input
      type="text"
      className="settings-text"
      aria-labelledby={labelId}
      maxLength={setting.maxLength}
      placeholder={setting.builtIn}
      spellCheck={false}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function SettingControl({ setting, labelId }) {
  const value = chosenValue(setting.id);
  const onChange = (next) => setSettingValue(setting.id, next);
  if (setting.type === "text") {
    return (
      <TextField
        setting={setting}
        labelId={labelId}
        value={value}
        onChange={onChange}
      />
    );
  }
  if (setting.type === "range") {
    return (
      <Range
        setting={setting}
        labelId={labelId}
        value={value}
        onChange={onChange}
      />
    );
  }
  if (setting.type === "preset") {
    return <PresetSelect labelId={labelId} value={value} onChange={onChange} />;
  }
  return (
    <Choice
      name={`settings-${setting.id}`}
      labelId={labelId}
      options={setting.options}
      value={value}
      onChange={onChange}
    />
  );
}

function ScopeChoice({ setting }) {
  const labelId = useId();
  return (
    <div className="settings-scope">
      <span id={labelId}>A change on the page lasts for</span>
      <Choice
        name={`settings-scope-${setting.id}`}
        labelId={labelId}
        options={SCOPE_CHOICES}
        value={settingScope(setting.id)}
        onChange={(scope) => setSettingScope(setting.id, scope)}
      />
    </div>
  );
}

function RowText({ labelId, label, hint, live }) {
  return (
    <div className="settings-row-text">
      <span className="settings-row-label" id={labelId}>
        {label}
        {live && <span className="settings-row-tag">Applies now</span>}
      </span>
      {hint && <span className="settings-row-hint">{hint}</span>}
    </div>
  );
}

function SettingRow({ setting }) {
  const labelId = useId();
  const changed = isCustomized(setting.id);
  return (
    <div className="settings-row" data-changed={changed ? "" : undefined}>
      <RowText
        labelId={labelId}
        label={setting.label}
        hint={setting.hint}
        live={setting.live}
      />
      <div className="settings-row-controls">
        <SettingControl setting={setting} labelId={labelId} />
        {setting.scope && <ScopeChoice setting={setting} />}
      </div>
      <button
        type="button"
        className="settings-row-reset"
        title="Back to the built-in default"
        aria-label={`Put ${setting.label} back to the built-in default`}
        disabled={!changed}
        onClick={() => resetSettings([setting.id])}
      >
        <MaterialIcon icon="undo" />
      </button>
    </div>
  );
}

/** A switch that lives on the page, shown here with the same effect. */
function LiveRow({ label, hint, options, value, onChange }) {
  const labelId = useId();
  return (
    <div className="settings-row">
      <RowText labelId={labelId} label={label} hint={hint} live />
      <div className="settings-row-controls">
        <Choice
          name={labelId}
          labelId={labelId}
          options={options}
          value={value}
          onChange={onChange}
        />
      </div>
    </div>
  );
}

const SHOWN_HIDDEN = [
  { value: true, label: "Shown", icon: "visibility" },
  { value: false, label: "Hidden", icon: "visibility_off" },
];

const LABELLED_PLAIN = [
  { value: true, label: "Labelled", icon: "label" },
  { value: false, label: "Not labelled", icon: "label_off" },
];

function PhiMarksRow({ row }) {
  const { marksVisible } = usePhiSnapshot();
  return (
    <LiveRow
      label={row.label}
      hint={row.hint}
      options={SHOWN_HIDDEN}
      value={marksVisible}
      onChange={setMarksVisible}
    />
  );
}

function EverydayTextRow({ row }) {
  const { everydayTextLabeled } = usePhiSnapshot();
  return (
    <LiveRow
      label={row.label}
      hint={row.hint}
      options={LABELLED_PLAIN}
      value={everydayTextLabeled}
      onChange={setEverydayTextLabeled}
    />
  );
}

function FocusStyleRow({ row }) {
  const [style, setStyle] = useState(readFocusStyle);
  const options = FOCUS_STYLES.map(({ id, icon, name, label }) => ({
    value: id,
    icon,
    label: name,
    title: label,
  }));
  return (
    <LiveRow
      label={row.label}
      hint={row.hint}
      options={options}
      value={style}
      onChange={(next) => {
        chooseFocusStyle(next);
        setStyle(next);
      }}
    />
  );
}

/** Rows for the page's own switches, after the catalog's in their section. */
const LIVE_ROWS = Object.freeze([
  {
    id: "focusStyle",
    section: "viewing",
    label: "Full screen style",
    hint: "Where the controls go in Full screen.",
    words: `focus ${FOCUS_STYLES.map(({ name }) => name).join(" ")}`,
    Row: FocusStyleRow,
  },
  {
    id: "phiMarks",
    section: "phi",
    label: "Marks on the images",
    hint: "Boxes around what PHI Check found.",
    words: "shown hidden",
    Row: PhiMarksRow,
  },
  {
    id: "everydayText",
    section: "phi",
    label: "Everyday text",
    hint: "Side markers, view counts and rotation, labelled Non-PHI on the image.",
    words: "labelled not labelled",
    Row: EverydayTextRow,
  },
]);

const rowsIn = (sectionId) => [
  ...settingsIn(sectionId),
  ...LIVE_ROWS.filter(({ section }) => section === sectionId),
];

function AnyRow({ row }) {
  const { Row } = row;
  return Row ? <Row row={row} /> : <SettingRow setting={row} />;
}

function DefaultsSection({ sectionId }) {
  return (
    <div className="settings-rows">
      {rowsIn(sectionId).map((row) => (
        <AnyRow key={row.id} row={row} />
      ))}
    </div>
  );
}

// ————— Search —————

const searchWords = (query) => query.toLowerCase().split(/\s+/).filter(Boolean);

const hasEvery = (text, words) => {
  const lower = text.toLowerCase();
  return words.every((word) => lower.includes(word));
};

const hasSome = (text, words) => {
  const lower = text.toLowerCase();
  return words.some((word) => lower.includes(word));
};

/** All the words a row can be found by: its section, name, hint and choices. */
function rowText(row) {
  const section = sectionById(row.section);
  const choices = (row.options ?? []).map(({ label }) => label);
  return [section.label, section.words, row.label, row.hint, row.words]
    .concat(choices)
    .filter(Boolean)
    .join(" ");
}

/**
 * The Appearance or Memory topics a search names. A topic needs at least one
 * word of its own, so "appearance" alone finds the section, not every topic.
 */
function topicsFound(section, words) {
  const sectionText = `${section.label} ${section.words ?? ""}`;
  return section.topics.filter((topic) => {
    const topicText = `${topic.label} ${topic.words ?? ""}`;
    return (
      hasEvery(`${sectionText} ${topicText}`, words) &&
      hasSome(topicText, words)
    );
  });
}

/** What a search finds in one section, or null for nothing. */
function sectionFinds(section, words) {
  if (section.topics) {
    const topics = topicsFound(section, words);
    const named = hasEvery(`${section.label} ${section.words ?? ""}`, words);
    return topics.length > 0 || named ? { section, topics } : null;
  }
  const rows = rowsIn(section.id).filter((row) =>
    hasEvery(rowText(row), words),
  );
  return rows.length > 0 ? { section, rows } : null;
}

const searchFinds = (words) =>
  SECTIONS.map((section) => sectionFinds(section, words)).filter(Boolean);

const findsCount = (finds) =>
  finds.reduce((count, { rows }) => count + (rows ? rows.length : 1), 0);

function SearchField({ inputRef, query, onQuery }) {
  return (
    <div className="settings-search" role="search">
      <MaterialIcon icon="search" />
      <input
        ref={inputRef}
        type="text"
        className="settings-search-input"
        placeholder="Search settings"
        aria-label="Search settings"
        aria-keyshortcuts="Control+F Meta+F"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={(event) => {
          // A first Escape empties the search; the next closes the dialog.
          if (event.key === "Escape" && query) {
            event.preventDefault();
            onQuery("");
          }
        }}
      />
      {query && (
        <button
          type="button"
          className="settings-search-clear"
          aria-label="Clear the search"
          onClick={() => {
            onQuery("");
            inputRef.current?.focus();
          }}
        >
          <MaterialIcon icon="close" />
        </button>
      )}
    </div>
  );
}

function FoundPanel({ section, topics, onSection }) {
  return (
    <div className="settings-found-panel">
      <div>
        <p>{section.note}</p>
        {topics.length > 0 && (
          <ul className="settings-found-topics">
            {topics.map(({ label }) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        )}
      </div>
      <button
        type="button"
        className="settings-reset"
        onClick={() => onSection(section.id)}
      >
        Open {section.label}
      </button>
    </div>
  );
}

function FoundGroup({ find, onSection }) {
  const { section, rows, topics } = find;
  return (
    <section className="settings-found-group">
      <h4>
        <MaterialIcon icon={section.icon} />
        {section.label}
      </h4>
      {rows ? (
        <div className="settings-rows">
          {rows.map((row) => (
            <AnyRow key={row.id} row={row} />
          ))}
        </div>
      ) : (
        <FoundPanel section={section} topics={topics} onSection={onSection} />
      )}
    </section>
  );
}

function SearchResults({ query, finds, headingId, onSection }) {
  const count = findsCount(finds);
  return (
    <>
      <div className="settings-section-heading">
        <div>
          <h3 id={headingId}>Search</h3>
          <p aria-live="polite">
            {count === 0
              ? `Nothing matches “${query.trim()}”.`
              : `${count} ${count === 1 ? "match" : "matches"} for “${query.trim()}”.`}
          </p>
        </div>
      </div>
      {count === 0 ? (
        <div className="settings-found-none">
          <MaterialIcon icon="search_off" />
          <span>
            Try a word from a setting’s name, like “mask”, “3D” or “dark”.
          </span>
        </div>
      ) : (
        finds.map((find) => (
          <FoundGroup key={find.section.id} find={find} onSection={onSection} />
        ))
      )}
    </>
  );
}

function MemorySection({ onClose }) {
  const panelRef = useRef(null);
  const panelId = useId();
  return (
    <div className="settings-embedded">
      <CachePanel id={panelId} panelRef={panelRef} onClose={onClose} />
    </div>
  );
}

function SectionBody({ sectionId, onClose }) {
  if (sectionId === "appearance") {
    return (
      <div className="settings-embedded">
        <AppearanceControl inline />
      </div>
    );
  }
  if (sectionId === "memory") return <MemorySection onClose={onClose} />;
  if (sectionId === "setups") return <SavedSetupsSection />;
  return <DefaultsSection sectionId={sectionId} />;
}

const changedCount = (sectionId) =>
  settingsIn(sectionId).filter(({ id }) => isCustomized(id)).length;

/** `found` is null with no search, else the sections the search found. */
function SectionNav({ section, found, onSection }) {
  return (
    <nav className="settings-nav" aria-label="Settings sections">
      {SECTIONS.map(({ id, label, icon }) => {
        const changed = changedCount(id);
        return (
          <button
            key={id}
            type="button"
            className="settings-nav-item"
            aria-current={!found && id === section ? "page" : undefined}
            data-dim={found && !found.has(id) ? "" : undefined}
            onClick={() => onSection(id)}
          >
            <MaterialIcon icon={icon} />
            <span>{label}</span>
            {changed > 0 && (
              <span
                className="settings-nav-changed"
                title={`${changed} changed from the built-in defaults`}
              >
                {changed}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

function SectionHeading({ sectionId, headingId }) {
  const { label, note } = SECTIONS.find(({ id }) => id === sectionId);
  const ids = settingsIn(sectionId).map(({ id }) => id);
  const anyChanged = ids.some(isCustomized);
  return (
    <div className="settings-section-heading">
      <div>
        <h3 id={headingId}>{label}</h3>
        <p>{note}</p>
      </div>
      {ids.length > 0 && (
        <button
          type="button"
          className="settings-reset"
          disabled={!anyChanged}
          onClick={() => resetSettings(ids)}
        >
          Reset {label}
        </button>
      )}
    </div>
  );
}

const isFindKey = (event) =>
  (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f";

/**
 * Escape closes (after emptying the search, if it holds anything); Ctrl/⌘F
 * goes to the search; no key reaches the page behind while the dialog is up.
 * With a mouse the search has the focus at once, so typing searches; on a
 * touch screen it waits for a tap, so no keyboard pops up unasked.
 */
function useModalKeys(dialogRef, searchRef, onClose) {
  // Read through a ref: the effect runs once, so it never takes the focus
  // back from a section button when a section is picked.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previousFocus = document.activeElement;
    const firstFocus = window.matchMedia?.("(pointer: fine)").matches
      ? searchRef.current
      : dialogRef.current?.querySelector(".settings-nav-item[aria-current]");
    firstFocus?.focus();
    const onKeyDown = (event) => {
      if (isFindKey(event)) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (event.key === "Escape") {
        // The search field's own Escape empties it.
        if (event.target === searchRef.current && searchRef.current.value) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (!dialogRef.current?.contains(event.target)) event.stopPropagation();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      if (previousFocus?.isConnected) previousFocus.focus?.();
    };
  }, [dialogRef, searchRef]);
}

export default function SettingsDialog({ section, onSection, onClose }) {
  // Every row reads the store, so the dialog draws again on each change.
  useSettings();
  const dialogRef = useRef(null);
  const searchRef = useRef(null);
  const titleId = useId();
  const headingId = useId();
  const [query, setQuery] = useState("");
  useModalKeys(dialogRef, searchRef, onClose);
  const anyChanged = SETTINGS.some(({ id }) => isCustomized(id));
  const words = searchWords(query);
  const finds = words.length > 0 ? searchFinds(words) : null;
  const found = finds && new Set(finds.map(({ section: { id } }) => id));
  const openSection = (sectionId) => {
    setQuery("");
    onSection(sectionId);
  };

  return createPortal(
    <div className="settings-backdrop" onPointerDown={onClose}>
      <section
        ref={dialogRef}
        className="settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onPointerDown={(event) => event.stopPropagation()}
        // Keys pressed in here must not work the page's own shortcuts.
        onKeyDown={(event) => event.stopPropagation()}
        onKeyUp={(event) => event.stopPropagation()}
      >
        <header className="settings-header">
          <MaterialIcon icon="settings" />
          <div>
            <h2 id={titleId}>Settings</h2>
            <p>
              Defaults apply from the next exam you open. Saved in this browser.
            </p>
          </div>
          <SearchField inputRef={searchRef} query={query} onQuery={setQuery} />
          <button
            type="button"
            className="settings-close"
            aria-label="Close settings"
            onClick={onClose}
          >
            <MaterialIcon icon="close" />
          </button>
        </header>
        <div className="settings-body">
          <SectionNav section={section} found={found} onSection={openSection} />
          {/* Keyed so the results and each section start scrolled to the top. */}
          <div
            key={finds ? "search" : section}
            className="settings-content"
            role="region"
            aria-labelledby={headingId}
          >
            {finds ? (
              <SearchResults
                query={query}
                finds={finds}
                headingId={headingId}
                onSection={openSection}
              />
            ) : (
              <>
                <SectionHeading sectionId={section} headingId={headingId} />
                <SectionBody sectionId={section} onClose={onClose} />
              </>
            )}
          </div>
        </div>
        <footer className="settings-footer">
          <span>
            <MaterialIcon icon="info" />
            Default: what each exam starts with. “Lasts for”: whether a change
            you make on the page stays on this exam only, or carries on to the
            next exams of the review.
          </span>
          <button
            type="button"
            className="settings-reset"
            disabled={!anyChanged}
            onClick={() => resetSettings()}
          >
            Reset all defaults
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}

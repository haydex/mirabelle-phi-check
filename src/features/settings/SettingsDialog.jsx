/**
 * The Settings dialog: every tool's default, by section, and how long a
 * change made on the page lasts. Appearance and Memory are the title bar's
 * own panels, shown here as well so everything is in one place.
 *
 * Defaults are applied by the next exam that opens (settingsStore), never to
 * the one on screen. The PHI Check and Full screen rows are the same switches
 * as on the page, so they apply at once.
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

const SECTIONS = Object.freeze([
  {
    id: "masking",
    label: "Masking",
    icon: "domino_mask",
    note: "How the Mask page starts on each exam.",
  },
  {
    id: "mouse",
    label: "Mouse and touch",
    icon: "mouse",
    note: "The tool each button starts as.",
  },
  {
    id: "viewing",
    label: "Viewing",
    icon: "grid_view",
    note: "How exams open.",
  },
  {
    id: "3d",
    label: "3D",
    icon: "view_in_ar",
    note: "The 3D pane of volume exams.",
  },
  {
    id: "phi",
    label: "PHI Check",
    icon: "shield",
    note: "The same switches as on the PHI Check panel. They apply at once.",
  },
  {
    id: "reviews",
    label: "Reviews",
    icon: "playlist_play",
    note: "Working through a visual review.",
  },
  {
    id: "appearance",
    label: "Appearance",
    icon: "palette",
    note: "The title bar's Appearance menu. Changes show at once.",
  },
  {
    id: "memory",
    label: "Memory",
    icon: "memory",
    note: "The title bar's Memory menu.",
  },
]);

const settingsIn = (sectionId) =>
  SETTINGS.filter(({ section }) => section === sectionId);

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
      <RowText labelId={labelId} label={setting.label} hint={setting.hint} />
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

function PhiRows() {
  const { marksVisible, everydayTextLabeled } = usePhiSnapshot();
  return (
    <>
      <LiveRow
        label="Marks on the images"
        hint="Boxes around what PHI Check found."
        options={SHOWN_HIDDEN}
        value={marksVisible}
        onChange={setMarksVisible}
      />
      <LiveRow
        label="Everyday text"
        hint="Side markers, view counts and rotation, labelled Non-PHI on the image."
        options={LABELLED_PLAIN}
        value={everydayTextLabeled}
        onChange={setEverydayTextLabeled}
      />
    </>
  );
}

function FocusStyleRow() {
  const [style, setStyle] = useState(readFocusStyle);
  const options = FOCUS_STYLES.map(({ id, icon, name, label }) => ({
    value: id,
    icon,
    label: name,
    title: label,
  }));
  return (
    <LiveRow
      label="Full screen style"
      hint="Where the controls go in Full screen."
      options={options}
      value={style}
      onChange={(next) => {
        chooseFocusStyle(next);
        setStyle(next);
      }}
    />
  );
}

function DefaultsSection({ sectionId }) {
  return (
    <div className="settings-rows">
      {settingsIn(sectionId).map((setting) => (
        <SettingRow key={setting.id} setting={setting} />
      ))}
      {sectionId === "viewing" && <FocusStyleRow />}
      {sectionId === "phi" && <PhiRows />}
    </div>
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
  return <DefaultsSection sectionId={sectionId} />;
}

const changedCount = (sectionId) =>
  settingsIn(sectionId).filter(({ id }) => isCustomized(id)).length;

function SectionNav({ section, onSection }) {
  return (
    <nav className="settings-nav" aria-label="Settings sections">
      {SECTIONS.map(({ id, label, icon }) => {
        const changed = changedCount(id);
        return (
          <button
            key={id}
            type="button"
            className="settings-nav-item"
            aria-current={id === section ? "page" : undefined}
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

/** Escape closes; no key reaches the page behind while the dialog is up. */
function useModalKeys(dialogRef, onClose) {
  useEffect(() => {
    const previousFocus = document.activeElement;
    dialogRef.current
      ?.querySelector(".settings-nav-item[aria-current]")
      ?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (!dialogRef.current?.contains(event.target)) event.stopPropagation();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      if (previousFocus?.isConnected) previousFocus.focus?.();
    };
  }, [dialogRef, onClose]);
}

export default function SettingsDialog({ section, onSection, onClose }) {
  // Every row reads the store, so the dialog draws again on each change.
  useSettings();
  const dialogRef = useRef(null);
  const titleId = useId();
  const headingId = useId();
  useModalKeys(dialogRef, onClose);
  const anyChanged = SETTINGS.some(({ id }) => isCustomized(id));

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
          <SectionNav section={section} onSection={onSection} />
          <div
            className="settings-content"
            role="region"
            aria-labelledby={headingId}
          >
            <SectionHeading sectionId={section} headingId={headingId} />
            <SectionBody key={section} sectionId={section} onClose={onClose} />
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

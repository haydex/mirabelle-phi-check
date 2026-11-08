import React, { useEffect, useId, useState } from "react";
import MaterialIcon from "@/components/MaterialIcon";
import {
  APPEARANCE_FONTS,
  APPEARANCE_CORNERS,
  APPEARANCE_MOTIONS,
  CUSTOM_COLOR_FIELDS,
  getAppearanceColors,
  getContrastRatio,
  normalizeHexColor,
  setAppearance,
} from "@/lib/appearance";

const PRIMARY_COLORS = [
  "background",
  "panel",
  "text",
  "muted",
  "accent",
  "border",
];

function ColorField({ field, value, customColors }) {
  const [draft, setDraft] = useState(value);
  const inputId = useId();
  const errorId = useId();
  const invalid = !normalizeHexColor(draft);
  useEffect(() => setDraft(value), [value]);

  function save(color) {
    setAppearance({ customColors: { ...customColors, [field.id]: color } });
  }

  return (
    <div className="appearance-color-field">
      <input
        type="color"
        className="appearance-color-picker"
        aria-label={`${field.label} color picker`}
        value={value}
        onChange={(event) => save(event.target.value)}
      />
      <div className="appearance-color-value">
        <label htmlFor={inputId}>{field.label}</label>
        <input
          id={inputId}
          type="text"
          aria-label={`${field.label} hex color`}
          aria-invalid={invalid}
          aria-describedby={invalid ? errorId : undefined}
          value={draft}
          spellCheck={false}
          autoComplete="off"
          maxLength={7}
          onChange={(event) => {
            const next = event.target.value;
            setDraft(next);
            if (/^#[\da-f]{6}$/i.test(next)) save(next);
          }}
          onBlur={() => {
            const normalized = normalizeHexColor(draft);
            if (normalized) {
              setDraft(normalized);
              save(normalized);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              const normalized = normalizeHexColor(draft);
              if (normalized) {
                setDraft(normalized);
                save(normalized);
              }
            }
          }}
        />
      </div>
      {customColors[field.id] && (
        <button
          type="button"
          className="appearance-color-reset"
          aria-label={`Reset ${field.label.toLowerCase()} color`}
          title={`Reset ${field.label.toLowerCase()} color`}
          onClick={() => {
            const next = { ...customColors };
            delete next[field.id];
            document.getElementById(inputId)?.focus();
            setAppearance({ customColors: next });
          }}
        >
          <MaterialIcon icon="restart_alt" />
        </button>
      )}
      {invalid && (
        <small className="appearance-color-error" id={errorId}>
          Use #RGB or #RRGGBB.
        </small>
      )}
    </div>
  );
}

function StyleOptions({ label, name, value, options, panelId }) {
  return (
    <fieldset className="appearance-style-group">
      <legend>{label}</legend>
      <div className="appearance-mode-options">
        {options.map((option) => (
          <label key={option.id} className="appearance-mode">
            <input
              type="radio"
              name={`${panelId}-${name}`}
              value={option.id}
              checked={value === option.id}
              onChange={() => setAppearance({ [name]: option.id })}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function AppearanceCustomization({ appearance, panelId }) {
  const colors = getAppearanceColors(appearance);
  const customColors = appearance.customColors;
  const ratio = getContrastRatio(colors.text, colors.panel);
  const colorField = (field) => (
    <ColorField
      key={field.id}
      field={field}
      value={colors[field.id]}
      customColors={customColors}
    />
  );
  return (
    <>
      <fieldset className="appearance-custom-colors">
        <legend>Colors</legend>
        <div className="appearance-color-grid">
          {PRIMARY_COLORS.map((id) =>
            colorField(CUSTOM_COLOR_FIELDS.find((field) => field.id === id)),
          )}
        </div>
        <details className="appearance-more-colors">
          <summary>More colors</summary>
          <div className="appearance-color-grid">
            {CUSTOM_COLOR_FIELDS.filter(
              (field) => !PRIMARY_COLORS.includes(field.id),
            ).map(colorField)}
          </div>
        </details>
        <p className="appearance-mode-note">
          Pick a color or enter its hex code. Reset a color to follow the theme.
        </p>
        {ratio < 4.5 && (
          <div className="appearance-contrast-hint" role="status">
            <span>
              Text contrast is {ratio.toFixed(1)}:1. Adjust text or panel colors
              for easier reading.
            </span>
            <button
              type="button"
              onClick={() =>
                setAppearance({
                  customColors: {
                    ...customColors,
                    text:
                      getContrastRatio("#ffffff", colors.panel) >
                      getContrastRatio("#000000", colors.panel)
                        ? "#ffffff"
                        : "#000000",
                  },
                })
              }
            >
              Improve text contrast
            </button>
          </div>
        )}
      </fieldset>
      <div className="appearance-style-section">
        <StyleOptions
          label="Font"
          name="font"
          value={appearance.font}
          options={APPEARANCE_FONTS}
          panelId={panelId}
        />
        <StyleOptions
          label="Corners"
          name="corners"
          value={appearance.corners}
          options={APPEARANCE_CORNERS}
          panelId={panelId}
        />
        <StyleOptions
          label="Motion"
          name="motion"
          value={appearance.motion}
          options={APPEARANCE_MOTIONS}
          panelId={panelId}
        />
        <p className="appearance-mode-note">
          Reduced motion keeps decorative movement quiet.
        </p>
      </div>
    </>
  );
}

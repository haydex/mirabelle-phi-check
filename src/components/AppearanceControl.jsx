import React, {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import MaterialIcon from "@/components/MaterialIcon";
import { openSettings } from "@/features/settings/openSettings";
import {
  APPEARANCE_THEMES,
  APPEARANCE_THEME_GROUPS,
  APPEARANCE_BORDERS,
  APPEARANCE_CONTRASTS,
  APPEARANCE_SHADOWS,
  SELECTED_BUTTON_STYLES,
  VIEWPORT_BACKGROUNDS,
  VIEWPORT_BORDERS,
  VIEWPORT_BORDER_WIDTH_MAX,
  VIEWPORT_FRAMES,
  VIEWPORT_HIGHLIGHTS,
  IMAGE_FRAME_OUTLINES,
  NAVIGATION_COLORS,
  PANEL_TINTS,
  PANEL_TINT_ACCENTS,
  PANEL_TINT_BORDERS,
  PANEL_TINT_ITEMS,
  PANEL_TINT_OUTLINES,
  PANEL_TINT_STRENGTH,
  PANEL_TINT_TITLES,
  TINTED_PANELS,
  panelTintKeys,
  PANE_RENDERER_TAGS,
  TEXT_COLORS,
  TEXT_WEIGHTS,
  IMAGE_FRAME_RADIUS_MAX,
  MODAL_BLUR_MAX,
  MODAL_TINT_MAX,
  MODAL_TINT_COLORS,
  MEASURE_RINGS,
  ACCENT_SATURATIONS,
  ACCENT_COLORS,
  ACCENT_BRIGHTNESSES,
  BACKGROUND_BRIGHTNESSES,
  INTERFACE_SIZES,
  INTERFACE_LAYOUTS,
  INTERFACE_STYLES,
  GLASS_PANEL_PLACES,
  NAVIGATION_LAYOUTS,
  NAVIGATION_PICTURES,
  SCROLLBAR_VISIBILITIES,
  PANEL_HEADLINE_COLORS,
  LOGO_STYLES,
  getAppearance,
  getThemePreferences,
  getThemeResetPreferences,
  resetAppearance,
  setAppearance,
  subscribeAppearance,
} from "@/lib/appearance";
import {
  DOCK_COLORS,
  DOCK_LOOKS,
  DOCK_SLIDERS,
  dockLookId,
} from "@/lib/dockLook";
import { getBackgroundColor, getThemeAccents } from "@/lib/appearanceColors";
import {
  getPanelLayout,
  isDefaultPanelLayout,
  resetPanelLayout,
  subscribePanelLayout,
} from "@/lib/panelLayout";
import {
  BACKDROP_CLICK_CHOICES,
  BACKDROP_CLICK_KEY,
  isBackdropClickChoice,
  isReopenChoice,
  REOPEN_DIALOGS_CHOICES,
  REOPEN_DIALOGS_KEY,
  useDialogScroll,
} from "@/lib/dialogMemory";
import { isOneOf, useSavedChoice } from "@/lib/savedChoice";

import AppearanceCustomization from "./AppearanceCustomization";

import "./AppearanceControl.css";

const MODES = [
  { id: "light", label: "Light", icon: "light_mode" },
  { id: "dark", label: "Dark", icon: "dark_mode" },
  { id: "system", label: "System", icon: "desktop_windows" },
];

const VIEWPORT_2D_NOTES = {
  black: "Black around every image, as in a reading room.",
  blend: "2D panes match the page around the image. The image is unchanged.",
  custom: "2D panes show this color around the image. The image is unchanged.",
};
const VIEWPORT_BORDER_NOTES = {
  none: "No outline around each pane. The active pane has its own setting.",
  faint: "A faint white outline around each pane.",
  theme: "Pane outlines in the theme's border color.",
  custom: "Pane outlines in this color.",
};
const VIEWPORT_HIGHLIGHT_NOTES = {
  none: "The pane in use looks like the others.",
  subtle: "A quiet outline marks the pane in use, and the one you point at.",
  accent: "The pane in use is outlined in the full accent color.",
  custom: "The pane in use is outlined in this color.",
};
const IMAGE_FRAME_OUTLINE_NOTES = {
  none: "No line around the image in 2D panes.",
  faint: "A faint line marks where the image ends in 2D panes.",
  custom: "A line in this color marks where the image ends in 2D panes.",
};
const VIEWER_BORDER_NOTES = {
  none: "No outline around the area that holds the panes.",
  faint: "A faint white outline around the area that holds the panes.",
  theme: "The theme's border color around the area that holds the panes.",
  custom: "This color outlines the area that holds the panes.",
};
const NAVIGATION_COLOR_NOTES = {
  plain: "The Navigation panel looks like the other side panels.",
  accent: "The Navigation panel is filled with the accent color.",
  custom: "The Navigation panel is filled with this color.",
};
function panelTintNotes(label) {
  return {
    plain: `The ${label} panel looks like the other side panels.`,
    info: `The ${label} panel is tinted blue.`,
    accent: `The ${label} panel is tinted with the accent color.`,
    custom: `The ${label} panel is tinted with this color.`,
  };
}
const PANEL_TINT_ITEMS_NOTES = {
  tinted:
    "Rows, buttons, chips and fields sit in a deeper shade of the color, with lines and notes in it.",
  plain: "Only the panel is tinted; what is inside keeps the theme's colors.",
};
const PANEL_TINT_OUTLINE_NOTES = {
  none: "The panel has no edge line.",
  plain: "The panel's edge keeps the theme's line.",
  tinted: "The panel's edge takes a little of the color.",
  strong: "The panel's edge is drawn in the color.",
};
const PANEL_TINT_ACCENTS_NOTES = {
  panel:
    "Checked chips, rings and the selected button are in the panel's color.",
  theme:
    "Checked chips, rings and the selected button keep the theme's accent.",
};
const PANEL_TINT_BORDERS_NOTES = {
  none: "Cards, chips, fields and dividers inside have no lines; their shade sets them apart.",
  shown:
    "Cards, chips, fields and dividers inside keep a soft line in the color.",
};
const PANEL_TINT_TITLE_NOTES = {
  bar: "The bar before the panel's name is in the color.",
  icon: "The bar and the icon before the panel's name are in the color.",
  all: "The panel's whole title is in the color.",
};
const PANE_RENDERER_TAG_NOTES = {
  renderer:
    "After each pane's name: green for the Native renderer, amber for Cornerstone with its version.",
  accent: "The tag after each pane's name is filled with the accent color.",
  custom: "The tag after each pane's name is filled with this color.",
  hidden: "Pane names show without what draws them.",
};
const NAVIGATION_TEXT_NOTES = {
  auto: "The Navigation panel's text takes the color that reads on its fill.",
  custom:
    "The Navigation panel's title, exam number and buttons use this color.",
};
const RENDERER_TEXT_NOTES = {
  auto: "Renderer tags keep their own text color.",
  custom:
    "The text on the tags after pane names and on the Mirabelle Info chips uses this color.",
};
const VIEWPORT_FRAME_NOTES = {
  theme: "The page color shows between and around the panes.",
  black: "Black between and around the panes.",
  custom: "This color shows between and around the panes.",
};
// The 3D PHI check reads its own frame drawn on black (volumePane
// readPicture); Cornerstone's 3D pane can't, so it stays black (RouteLayout.css).
const VIEWPORT_3D_PHI_NOTE =
  " The PHI check still reads the 3D view on black. Cornerstone's 3D pane stays black.";
const VIEWPORT_3D_NOTES = {
  black: "Black behind the volume.",
  blend:
    "The 3D pane matches the page behind the volume." + VIEWPORT_3D_PHI_NOTE,
  custom:
    "The 3D pane shows this color behind the volume." + VIEWPORT_3D_PHI_NOTE,
};

/**
 * A row of choices for one viewport color (Black, Blend or Custom by default),
 * with a color picker while Custom is chosen. `choiceKey` and `colorKey` name
 * the two preferences.
 */
function ViewportBackgroundField({
  legend,
  panelId,
  choiceKey,
  colorKey,
  widthKey,
  appearance,
  notes,
  options = VIEWPORT_BACKGROUNDS,
}) {
  const choice = appearance[choiceKey];
  const color = appearance[colorKey];
  return (
    <fieldset className="appearance-viewport-background">
      <legend>{legend}</legend>
      <div className="appearance-mode-options">
        {options.map((option) => (
          <label key={option.id} className="appearance-mode">
            <input
              type="radio"
              name={`${panelId}-${choiceKey}`}
              value={option.id}
              checked={choice === option.id}
              onChange={() => setAppearance({ [choiceKey]: option.id })}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {choice === "custom" && (
        <label className="appearance-viewport-color">
          <input
            type="color"
            className="appearance-color-picker"
            value={color}
            onChange={(event) =>
              setAppearance({ [colorKey]: event.target.value })
            }
          />
          <span>Color</span>
          <output>{color}</output>
        </label>
      )}
      {widthKey && choice !== "none" && (
        <label className="appearance-border-opacity">
          <span>Thickness</span>
          <input
            type="range"
            min={1}
            max={VIEWPORT_BORDER_WIDTH_MAX}
            step={1}
            value={appearance[widthKey]}
            onChange={(event) =>
              setAppearance({ [widthKey]: Number(event.target.value) })
            }
          />
          <output>{appearance[widthKey]} px</output>
        </label>
      )}
      <p className="appearance-mode-note">{notes[choice]}</p>
    </fieldset>
  );
}
// One choice among a few, as a row of segments with a note under it.
function ChoiceField({ legend, name, value, options, notes, onChange }) {
  return (
    <fieldset className="appearance-viewport-background">
      <legend>{legend}</legend>
      <div className="appearance-mode-options">
        {options.map((option) => (
          <label key={option.id} className="appearance-mode">
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={value === option.id}
              onChange={() => onChange(option.id)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {notes && <p className="appearance-mode-note">{notes[value]}</p>}
    </fieldset>
  );
}

const REOPEN_DIALOGS_NOTES = Object.freeze({
  asLeft:
    "Dialogs open where you left them, at the size you gave them, on the same tab, scrolled as far, and with the same search.",
  fresh:
    "Dialogs open in the middle at their usual size, on their first tab at the top, with an empty search.",
});

/** Appearance > Reopen dialogs (lib/dialogMemory). Kept in its own key. */
function ReopenDialogs({ panelId }) {
  const [reopen, setReopen] = useSavedChoice(
    REOPEN_DIALOGS_KEY,
    "asLeft",
    isReopenChoice,
  );
  return (
    <ChoiceField
      legend="Reopen dialogs"
      name={`${panelId}-reopenDialogs`}
      value={reopen}
      options={REOPEN_DIALOGS_CHOICES}
      notes={REOPEN_DIALOGS_NOTES}
      onChange={setReopen}
    />
  );
}

const BACKDROP_CLICK_NOTES = Object.freeze({
  closes:
    "Clicking the page around a dialog closes it, like Escape or its close button.",
  nothing:
    "Clicking the page around a dialog does nothing; close it with Escape or its close button.",
});

/** Appearance > Click outside a dialog (lib/dialogMemory). Own key. */
function BackdropClick({ panelId }) {
  const [choice, setChoice] = useSavedChoice(
    BACKDROP_CLICK_KEY,
    "closes",
    isBackdropClickChoice,
  );
  return (
    <ChoiceField
      legend="Click outside a dialog"
      name={`${panelId}-backdropClick`}
      value={choice}
      options={BACKDROP_CLICK_CHOICES}
      notes={BACKDROP_CLICK_NOTES}
      onChange={setChoice}
    />
  );
}

// Appearance > Panel colors: pick a side panel, then its tint and how far
// the tint reaches (lib/panelTint draws it).
// `searchedPanel` is the panel a Settings search names; it picks the tab.
/**
 * A Presets choice drawn as icon tiles, with the chosen one's description
 * under them (the same look as Layout and Scroll bars).
 */
function IconChoiceField({ legend, name, options, value, onChange }) {
  return (
    <fieldset className="appearance-layouts">
      <legend>{legend}</legend>
      <div className="appearance-mode-options">
        {options.map((choice) => (
          <label key={choice.id} className="appearance-mode">
            <input
              type="radio"
              name={name}
              value={choice.id}
              checked={value === choice.id}
              onChange={() => onChange(choice.id)}
            />
            <span>
              <MaterialIcon icon={choice.icon} />
              {choice.label}
            </span>
          </label>
        ))}
      </div>
      <p className="appearance-mode-note" aria-live="polite">
        {options.find(({ id }) => id === value)?.description}
      </p>
    </fieldset>
  );
}

/**
 * Style: Standard or Glass and, under Glass, where the side panels go.
 */
function InterfaceStyleFields({ panelId, appearance }) {
  return (
    <>
      <IconChoiceField
        legend="Style"
        name={`${panelId}-ui-style`}
        options={INTERFACE_STYLES}
        value={appearance.uiStyle}
        onChange={(uiStyle) => setAppearance({ uiStyle })}
      />
      {appearance.uiStyle === "glass" && (
        <IconChoiceField
          legend="Side panels"
          name={`${panelId}-glass-panels`}
          options={GLASS_PANEL_PLACES}
          value={appearance.glassPanels}
          onChange={(glassPanels) => setAppearance({ glassPanels })}
        />
      )}
    </>
  );
}

// The menu's tab and the panel last picked under Panel colors, kept for this
// browser.
const TAB_STORAGE_KEY = "mirabelle.appearanceMenu.tab";
const TABS = ["presets", "customize"];
const TINT_PANEL_STORAGE_KEY = "mirabelle.appearanceMenu.panel";
const TINTED_PANEL_IDS = TINTED_PANELS.map(({ id }) => id);

function PanelColorsField({ panelId, appearance, searchedPanel }) {
  const [chosenPanel, setPanelId] = useSavedChoice(
    TINT_PANEL_STORAGE_KEY,
    TINTED_PANEL_IDS[0],
    isOneOf(TINTED_PANEL_IDS),
  );
  const panel =
    TINTED_PANELS.find(({ id }) => id === chosenPanel) ?? TINTED_PANELS[0];
  useEffect(() => {
    if (TINTED_PANEL_IDS.includes(searchedPanel)) setPanelId(searchedPanel);
  }, [searchedPanel, setPanelId]);
  const keys = panelTintKeys(panel.id);
  const tinted = appearance[keys.color] !== "plain";
  const useForEveryPanel = () => {
    const values = Object.fromEntries(
      Object.entries(keys).map(([setting, key]) => [setting, appearance[key]]),
    );
    setAppearance(
      Object.assign(
        {},
        ...TINTED_PANELS.map(({ id }) => {
          const otherKeys = panelTintKeys(id);
          return Object.fromEntries(
            Object.entries(otherKeys).map(([setting, key]) => [
              key,
              values[setting],
            ]),
          );
        }),
      ),
    );
  };
  return (
    <fieldset className="appearance-panel-colors">
      <legend>Panel colors</legend>
      <ChoiceField
        legend="Which panel"
        name={`${panelId}-tint-panel`}
        value={panel.id}
        options={TINTED_PANELS}
        onChange={setPanelId}
      />
      <ViewportBackgroundField
        legend="Tint color"
        panelId={panelId}
        choiceKey={keys.color}
        colorKey={keys.custom}
        appearance={appearance}
        notes={panelTintNotes(panel.label)}
        options={PANEL_TINTS}
      />
      {tinted && (
        <>
          <fieldset className="appearance-viewport-background">
            <legend>Tint strength</legend>
            <label className="appearance-border-opacity">
              <span>Tint</span>
              <input
                type="range"
                min={PANEL_TINT_STRENGTH.min}
                max={PANEL_TINT_STRENGTH.max}
                step={1}
                value={appearance[keys.strength]}
                onChange={(event) =>
                  setAppearance({ [keys.strength]: Number(event.target.value) })
                }
              />
              <output>{appearance[keys.strength]}%</output>
            </label>
          </fieldset>
          <ChoiceField
            legend="Items inside"
            name={`${panelId}-${keys.items}`}
            value={appearance[keys.items]}
            options={PANEL_TINT_ITEMS}
            notes={PANEL_TINT_ITEMS_NOTES}
            onChange={(id) => setAppearance({ [keys.items]: id })}
          />
          <ChoiceField
            legend="Outline"
            name={`${panelId}-${keys.outline}`}
            value={appearance[keys.outline]}
            options={PANEL_TINT_OUTLINES}
            notes={PANEL_TINT_OUTLINE_NOTES}
            onChange={(id) => setAppearance({ [keys.outline]: id })}
          />
          <ChoiceField
            legend="Item borders"
            name={`${panelId}-${keys.borders}`}
            value={appearance[keys.borders]}
            options={PANEL_TINT_BORDERS}
            notes={PANEL_TINT_BORDERS_NOTES}
            onChange={(id) => setAppearance({ [keys.borders]: id })}
          />
          <ChoiceField
            legend="Title"
            name={`${panelId}-${keys.title}`}
            value={appearance[keys.title]}
            options={PANEL_TINT_TITLES}
            notes={PANEL_TINT_TITLE_NOTES}
            onChange={(id) => setAppearance({ [keys.title]: id })}
          />
          <ChoiceField
            legend="Accents"
            name={`${panelId}-${keys.accents}`}
            value={appearance[keys.accents]}
            options={PANEL_TINT_ACCENTS}
            notes={PANEL_TINT_ACCENTS_NOTES}
            onChange={(id) => setAppearance({ [keys.accents]: id })}
          />
        </>
      )}
      <button
        type="button"
        className="appearance-panel-colors__all"
        onClick={useForEveryPanel}
      >
        <MaterialIcon icon="select_all" />
        Use for every panel
      </button>
    </fieldset>
  );
}

// A text color (Auto | Custom) and a weight for one piece of the interface,
// stored as <prefix>Text, <prefix>TextColor and <prefix>TextWeight.
function TextStyleField({ legend, panelId, prefix, appearance, notes }) {
  const weightKey = `${prefix}TextWeight`;
  return (
    <>
      <ViewportBackgroundField
        legend={`${legend} color`}
        panelId={panelId}
        choiceKey={`${prefix}Text`}
        colorKey={`${prefix}TextColor`}
        appearance={appearance}
        notes={notes}
        options={TEXT_COLORS}
      />
      <fieldset className="appearance-viewport-background">
        <legend>{`${legend} weight`}</legend>
        <div className="appearance-mode-options">
          {TEXT_WEIGHTS.map((option) => (
            <label key={option.id} className="appearance-mode">
              <input
                type="radio"
                name={`${panelId}-${weightKey}`}
                value={option.id}
                checked={appearance[weightKey] === option.id}
                onChange={() => setAppearance({ [weightKey]: option.id })}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}
function ThemeOption({ palette, appearance, panelId }) {
  const previewPreferences = {
    ...appearance,
    ...getThemePreferences(palette),
  };
  const mode = palette.preferredMode ?? appearance.resolvedTheme;
  const preview = palette.previews[mode];
  const colors = getThemeAccents(
    palette,
    mode,
    previewPreferences.saturation,
    previewPreferences.accentColor,
    previewPreferences.brightness,
    previewPreferences.backgroundBrightness,
  );
  return (
    <label
      className={"appearance-palette appearance-palette--" + palette.id}
      style={{
        "--preview-sidebar": getBackgroundColor(
          preview[0],
          mode,
          previewPreferences.backgroundBrightness,
        ),
        "--preview-canvas": getBackgroundColor(
          preview[1],
          mode,
          previewPreferences.backgroundBrightness,
        ),
        "--preview-accent": colors.accent,
        "--preview-secondary": colors.secondary,
      }}
    >
      <input
        type="radio"
        name={panelId + "-palette"}
        aria-label={palette.label}
        value={palette.id}
        checked={appearance.palette === palette.id}
        onChange={() => setAppearance(getThemePreferences(palette))}
      />
      <span className="appearance-palette-card">
        <span className="appearance-palette-preview" aria-hidden="true">
          <span className="appearance-preview-toolbar">
            <span />
            <span />
            <span />
          </span>
          <span className="appearance-preview-sidebar">
            <span />
            <span />
            <span />
          </span>
          <span className="appearance-preview-content">
            <span />
            <span />
          </span>
          <span className="appearance-preview-colors">
            <span />
            <span />
          </span>
          <MaterialIcon icon="check" className="appearance-palette-check" />
        </span>
        <span className="appearance-palette-text">{palette.label}</span>
        {palette.description && (
          <span className="appearance-palette-description">
            {palette.description}
          </span>
        )}
      </span>
    </label>
  );
}

/**
 * The title bar's Appearance menu. `inline` shows its panel open, without the
 * button, for the Settings dialog (features/settings), which closes it.
 * `searchedPanel` opens Panel colors on the panel a Settings search names.
 */
/** The look of the bars that float over the images (lib/dockLook). */
function FloatingBars({ appearance, panelId }) {
  const look = dockLookId(appearance);
  return (
    <fieldset className="appearance-floating-bars">
      <legend>Floating bars</legend>
      <div className="appearance-mode-options">
        {DOCK_LOOKS.map(({ id, label, preferences }) => (
          <label key={id} className="appearance-mode">
            <input
              type="radio"
              name={`${panelId}-dockLook`}
              value={id}
              checked={look === id}
              onChange={() => setAppearance(preferences)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <div className="appearance-mode-options" aria-label="Color">
        {DOCK_COLORS.map(({ id, label }) => (
          <label key={id} className="appearance-mode">
            <input
              type="radio"
              name={`${panelId}-dockColor`}
              value={id}
              checked={appearance.dockColor === id}
              onChange={() => setAppearance({ dockColor: id })}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      {appearance.dockColor === "custom" && (
        <label className="appearance-viewport-color">
          <input
            type="color"
            className="appearance-color-picker"
            value={appearance.dockColorCustom}
            onChange={(event) =>
              setAppearance({ dockColorCustom: event.target.value })
            }
          />
          <span>Color</span>
          <output>{appearance.dockColorCustom}</output>
        </label>
      )}
      {DOCK_SLIDERS.map(({ key, label, max, step, unit, hint }) => (
        <label key={key} className="appearance-border-opacity" title={hint}>
          <span>{label}</span>
          <input
            type="range"
            min={0}
            max={max}
            step={step}
            value={appearance[key]}
            onChange={(event) =>
              setAppearance({ [key]: Number(event.target.value) })
            }
          />
          <output>{`${appearance[key]}${unit}`}</output>
        </label>
      ))}
      <p className="appearance-mode-note">
        The bars of buttons over the images: a hidden side, and Full
        screen&apos;s Dock style. Refraction bends the image at their edges, in
        Chrome and Edge.
      </p>
    </fieldset>
  );
}

// The Memory, Graphics and Network rings' colours: a picker per ring and a
// Default button that brings back its built-in pair.
function RingColors({ ringColors, setAppearance }) {
  const setRingColor = (id, color) =>
    setAppearance({ ringColors: { ...ringColors, [id]: color } });
  return (
    <fieldset className="appearance-ring-colors">
      <legend>Ring colors</legend>
      {MEASURE_RINGS.map((ring) => {
        const color = ringColors[ring.id];
        return (
          <div key={ring.id} className="appearance-ring-color">
            <label className="appearance-viewport-color">
              <input
                type="color"
                className="appearance-color-picker"
                value={color ?? ring.defaultColor}
                onChange={(event) => setRingColor(ring.id, event.target.value)}
              />
              <MaterialIcon icon={ring.icon} />
              <span>{ring.label}</span>
              <output>{color ?? "Default"}</output>
            </label>
            <button
              type="button"
              className="appearance-ring-color__default"
              disabled={!color}
              onClick={() => setRingColor(ring.id, null)}
            >
              Default
            </button>
          </div>
        );
      })}
      <p className="appearance-mode-note">
        The rings of the Memory button in the title bar, its hover card and the
        Memory panel. A ring still turns amber or red when its measure needs a
        look.
      </p>
    </fieldset>
  );
}

export default function AppearanceControl({ inline = false, searchedPanel }) {
  const appearance = useSyncExternalStore(
    subscribeAppearance,
    getAppearance,
    getAppearance,
  );
  // Where curators have moved and sized the side panels (components/PanelDock).
  const panelLayout = useSyncExternalStore(
    subscribePanelLayout,
    getPanelLayout,
  );
  const [open, setOpen] = useState(inline);
  const [activeTab, setActiveTab] = useSavedChoice(
    TAB_STORAGE_KEY,
    TABS[0],
    isOneOf(TABS),
  );
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const bodyRef = useRef(null);
  // Each tab keeps its scroll place. Laid into Settings, that dialog scrolls.
  useDialogScroll(bodyRef, inline ? null : "appearance", activeTab);
  const panelId = useId();
  const titleId = useId();
  const selectedTheme = APPEARANCE_THEMES.find(
    ({ id }) => id === appearance.palette,
  );
  const selectedColors = getThemeAccents(
    selectedTheme,
    appearance.resolvedTheme,
    appearance.saturation,
    appearance.accentColor,
    appearance.brightness,
    appearance.backgroundBrightness,
  );

  useEffect(() => {
    if (!open || inline) return;
    panelRef.current
      ?.querySelector('[role="tabpanel"]:not([hidden]) input:checked')
      ?.focus();

    function onPointerDown(event) {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    }
    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, inline]);

  return (
    <div
      className="appearance-control"
      ref={containerRef}
      onBlur={(event) => {
        if (
          !inline &&
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        className="appearance-trigger"
        aria-label="Appearance"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={`Appearance · ${selectedTheme?.label ?? "Graphite"} · ${appearance.mode === "system" ? "System" : appearance.mode === "dark" ? "Dark" : "Light"}`}
        ref={triggerRef}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <span className="appearance-trigger-swatch" aria-hidden="true" />
        <span className="appearance-trigger-label">Appearance</span>
        <MaterialIcon icon="expand_more" />
      </button>
      {open && (
        <div
          className="appearance-popover"
          id={panelId}
          role="dialog"
          aria-labelledby={titleId}
          ref={panelRef}
        >
          <div className="appearance-heading">
            <div>
              <h2 id={titleId}>Appearance</h2>
              <p>Make it yours. Changes preview instantly.</p>
            </div>
            <button
              type="button"
              className="appearance-close"
              aria-label="Close appearance settings"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <MaterialIcon icon="close" />
            </button>
          </div>

          <div
            className="appearance-tabs"
            role="tablist"
            aria-label="Appearance sections"
          >
            {TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                id={panelId + "-tab-" + tab}
                aria-controls={panelId + "-" + tab}
                aria-selected={activeTab === tab}
                tabIndex={activeTab === tab ? 0 : -1}
                onClick={() => setActiveTab(tab)}
                onKeyDown={(event) => {
                  if (
                    ["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                      event.key,
                    )
                  ) {
                    event.preventDefault();
                    const next =
                      event.key === "Home"
                        ? "presets"
                        : event.key === "End"
                          ? "customize"
                          : tab === "presets"
                            ? "customize"
                            : "presets";
                    setActiveTab(next);
                    document.getElementById(panelId + "-tab-" + next)?.focus();
                  }
                }}
              >
                {tab === "presets" ? "Presets" : "Customize"}
              </button>
            ))}
          </div>
          <div ref={bodyRef} className="appearance-body">
            <div
              role="tabpanel"
              id={panelId + "-presets"}
              aria-labelledby={panelId + "-tab-presets"}
              hidden={activeTab !== "presets"}
            >
              <InterfaceStyleFields panelId={panelId} appearance={appearance} />
              <fieldset className="appearance-layouts">
                <legend>Layout</legend>
                <div className="appearance-mode-options">
                  {INTERFACE_LAYOUTS.map((layout) => (
                    <label key={layout.id} className="appearance-mode">
                      <input
                        type="radio"
                        name={`${panelId}-layout`}
                        value={layout.id}
                        checked={appearance.layout === layout.id}
                        onChange={() => setAppearance({ layout: layout.id })}
                      />
                      <span>
                        <MaterialIcon icon={layout.icon} />
                        {layout.label}
                      </span>
                    </label>
                  ))}
                </div>
                <p className="appearance-mode-note" aria-live="polite">
                  {
                    INTERFACE_LAYOUTS.find(({ id }) => id === appearance.layout)
                      ?.description
                  }
                </p>
              </fieldset>
              <fieldset className="appearance-layouts">
                <legend>Navigation layout</legend>
                <div className="appearance-mode-options">
                  {NAVIGATION_LAYOUTS.map((choice) => (
                    <label key={choice.id} className="appearance-mode">
                      <input
                        type="radio"
                        name={`${panelId}-navigation-layout`}
                        value={choice.id}
                        checked={appearance.navigationLayout === choice.id}
                        onChange={() =>
                          setAppearance({ navigationLayout: choice.id })
                        }
                      />
                      <span>
                        <MaterialIcon icon={choice.icon} />
                        {choice.label}
                      </span>
                    </label>
                  ))}
                </div>
                <p className="appearance-mode-note" aria-live="polite">
                  {
                    NAVIGATION_LAYOUTS.find(
                      ({ id }) => id === appearance.navigationLayout,
                    )?.description
                  }
                </p>
              </fieldset>
              <fieldset className="appearance-layouts">
                <legend>Navigation pictures</legend>
                <div className="appearance-mode-options">
                  {NAVIGATION_PICTURES.map((choice) => (
                    <label key={choice.id} className="appearance-mode">
                      <input
                        type="radio"
                        name={`${panelId}-navigation-picture`}
                        value={choice.id}
                        checked={appearance.navigationPicture === choice.id}
                        onChange={() =>
                          setAppearance({ navigationPicture: choice.id })
                        }
                      />
                      <span>
                        <MaterialIcon icon={choice.icon} />
                        {choice.label}
                      </span>
                    </label>
                  ))}
                </div>
                <p className="appearance-mode-note" aria-live="polite">
                  {
                    NAVIGATION_PICTURES.find(
                      ({ id }) => id === appearance.navigationPicture,
                    )?.description
                  }
                </p>
              </fieldset>
              <fieldset className="appearance-layouts">
                <legend>Scroll bars</legend>
                <div className="appearance-mode-options">
                  {SCROLLBAR_VISIBILITIES.map((choice) => (
                    <label key={choice.id} className="appearance-mode">
                      <input
                        type="radio"
                        name={`${panelId}-scrollbars`}
                        value={choice.id}
                        checked={appearance.scrollbars === choice.id}
                        onChange={() =>
                          setAppearance({ scrollbars: choice.id })
                        }
                      />
                      <span>
                        <MaterialIcon icon={choice.icon} />
                        {choice.label}
                      </span>
                    </label>
                  ))}
                </div>
                <p className="appearance-mode-note" aria-live="polite">
                  {
                    SCROLLBAR_VISIBILITIES.find(
                      ({ id }) => id === appearance.scrollbars,
                    )?.description
                  }
                </p>
              </fieldset>
              <fieldset className="appearance-layouts">
                <legend>Logo</legend>
                <div className="appearance-mode-options">
                  {LOGO_STYLES.map((choice) => (
                    <label key={choice.id} className="appearance-mode">
                      <input
                        type="radio"
                        name={`${panelId}-logo`}
                        value={choice.id}
                        checked={appearance.logo === choice.id}
                        onChange={() => setAppearance({ logo: choice.id })}
                      />
                      <span>
                        <MaterialIcon icon={choice.icon} />
                        {choice.label}
                      </span>
                    </label>
                  ))}
                </div>
                <p className="appearance-mode-note" aria-live="polite">
                  {
                    LOGO_STYLES.find(({ id }) => id === appearance.logo)
                      ?.description
                  }
                </p>
              </fieldset>
              <fieldset className="appearance-layouts">
                <legend>Panel headlines</legend>
                <div className="appearance-mode-options">
                  {PANEL_HEADLINE_COLORS.map((choice) => (
                    <label key={choice.id} className="appearance-mode">
                      <input
                        type="radio"
                        name={`${panelId}-panel-headlines`}
                        value={choice.id}
                        checked={appearance.panelHeadlines === choice.id}
                        onChange={() =>
                          setAppearance({ panelHeadlines: choice.id })
                        }
                      />
                      <span>
                        <MaterialIcon icon={choice.icon} />
                        {choice.label}
                      </span>
                    </label>
                  ))}
                </div>
                <p className="appearance-mode-note" aria-live="polite">
                  {
                    PANEL_HEADLINE_COLORS.find(
                      ({ id }) => id === appearance.panelHeadlines,
                    )?.description
                  }
                </p>
              </fieldset>
              <fieldset className="appearance-modes">
                <legend>Display mode</legend>
                <div className="appearance-mode-options">
                  {MODES.map((mode) => (
                    <label key={mode.id} className="appearance-mode">
                      <input
                        type="radio"
                        name={`${panelId}-mode`}
                        value={mode.id}
                        checked={appearance.mode === mode.id}
                        onChange={() => setAppearance({ mode: mode.id })}
                      />
                      <span>
                        <MaterialIcon icon={mode.icon} />
                        {mode.label}
                      </span>
                    </label>
                  ))}
                </div>
                <p className="appearance-mode-note">
                  {appearance.mode === "system"
                    ? `Following your system · ${appearance.resolvedTheme} mode`
                    : `${appearance.mode === "dark" ? "Dark" : "Light"} appearance`}
                </p>
              </fieldset>
              <ViewportBackgroundField
                legend="Viewport background"
                panelId={panelId}
                choiceKey="viewportBackground"
                colorKey="viewportBackgroundColor"
                appearance={appearance}
                notes={VIEWPORT_2D_NOTES}
              />
              <ViewportBackgroundField
                legend="3D viewport background"
                panelId={panelId}
                choiceKey="viewport3dBackground"
                colorKey="viewport3dBackgroundColor"
                appearance={appearance}
                notes={VIEWPORT_3D_NOTES}
              />
              <ViewportBackgroundField
                legend="Viewport borders"
                panelId={panelId}
                choiceKey="viewportBorder"
                colorKey="viewportBorderColor"
                widthKey="viewportBorderWidth"
                appearance={appearance}
                notes={VIEWPORT_BORDER_NOTES}
                options={VIEWPORT_BORDERS}
              />
              <ViewportBackgroundField
                legend="Active viewport outline"
                panelId={panelId}
                choiceKey="viewportHighlight"
                colorKey="viewportHighlightColor"
                widthKey="viewportHighlightWidth"
                appearance={appearance}
                notes={VIEWPORT_HIGHLIGHT_NOTES}
                options={VIEWPORT_HIGHLIGHTS}
              />
              <ViewportBackgroundField
                legend="Border around all viewports"
                panelId={panelId}
                choiceKey="viewerBorder"
                colorKey="viewerBorderColor"
                widthKey="viewerBorderWidth"
                appearance={appearance}
                notes={VIEWER_BORDER_NOTES}
                options={VIEWPORT_BORDERS}
              />
              <ViewportBackgroundField
                legend="Behind viewports"
                panelId={panelId}
                choiceKey="viewportFrame"
                colorKey="viewportFrameColor"
                appearance={appearance}
                notes={VIEWPORT_FRAME_NOTES}
                options={VIEWPORT_FRAMES}
              />
              <ViewportBackgroundField
                legend="Image frame outline"
                panelId={panelId}
                choiceKey="imageFrameOutline"
                colorKey="imageFrameOutlineColor"
                widthKey="imageFrameOutlineWidth"
                appearance={appearance}
                notes={IMAGE_FRAME_OUTLINE_NOTES}
                options={IMAGE_FRAME_OUTLINES}
              />
              <fieldset className="appearance-image-frame-radius">
                <legend>Image frame corners</legend>
                <label className="appearance-border-opacity">
                  <span>Radius</span>
                  <input
                    type="range"
                    min={0}
                    max={IMAGE_FRAME_RADIUS_MAX}
                    step={1}
                    value={appearance.imageFrameRadius}
                    onChange={(event) =>
                      setAppearance({
                        imageFrameRadius: Number(event.target.value),
                      })
                    }
                  />
                  <output>{appearance.imageFrameRadius} px</output>
                </label>
                <p className="appearance-mode-note">
                  How round the frame around the image is in 2D panes. 0 is
                  square.
                </p>
              </fieldset>
              <ViewportBackgroundField
                legend="Navigation panel color"
                panelId={panelId}
                choiceKey="navigationColor"
                colorKey="navigationColorCustom"
                appearance={appearance}
                notes={NAVIGATION_COLOR_NOTES}
                options={NAVIGATION_COLORS}
              />
              <TextStyleField
                legend="Navigation panel text"
                panelId={panelId}
                prefix="navigation"
                appearance={appearance}
                notes={NAVIGATION_TEXT_NOTES}
              />
              <PanelColorsField
                panelId={panelId}
                appearance={appearance}
                searchedPanel={searchedPanel}
              />
              <ViewportBackgroundField
                legend="Pane renderer tag"
                panelId={panelId}
                choiceKey="paneRendererTag"
                colorKey="paneRendererTagColor"
                appearance={appearance}
                notes={PANE_RENDERER_TAG_NOTES}
                options={PANE_RENDERER_TAGS}
              />
              <TextStyleField
                legend="Renderer tag text"
                panelId={panelId}
                prefix="renderer"
                appearance={appearance}
                notes={RENDERER_TEXT_NOTES}
              />
              <fieldset className="appearance-palettes">
                <legend>Color theme</legend>
                <div className="appearance-palette-summary">
                  <span>{APPEARANCE_THEMES.length} themes</span>
                  <strong aria-live="polite">{selectedTheme?.label}</strong>
                </div>
                {APPEARANCE_THEME_GROUPS.map((group) => (
                  <div className="appearance-theme-group" key={group.id}>
                    <h3>{group.label}</h3>
                    {group.id === "calm" && (
                      <p className="appearance-calm-note">
                        Muted colors, clear contrast, and reduced motion.
                        Research-informed choices; personal comfort varies.
                      </p>
                    )}
                    <div
                      className="appearance-palette-options"
                      data-group={group.id}
                    >
                      {APPEARANCE_THEMES.filter(
                        (palette) => palette.group === group.id,
                      ).map((palette) => (
                        <ThemeOption
                          key={palette.id}
                          palette={palette}
                          appearance={appearance}
                          panelId={panelId}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </fieldset>
            </div>
            <div
              role="tabpanel"
              id={panelId + "-customize"}
              aria-labelledby={panelId + "-tab-customize"}
              hidden={activeTab !== "customize"}
            >
              <AppearanceCustomization
                appearance={appearance}
                panelId={panelId}
              />
              <fieldset className="appearance-contrast">
                <legend>Contrast</legend>
                <div className="appearance-mode-options">
                  {APPEARANCE_CONTRASTS.map((contrast) => (
                    <label key={contrast.id} className="appearance-mode">
                      <input
                        type="radio"
                        name={`${panelId}-contrast`}
                        value={contrast.id}
                        checked={appearance.contrast === contrast.id}
                        onChange={() =>
                          setAppearance({ contrast: contrast.id })
                        }
                      />
                      <span>{contrast.label}</span>
                    </label>
                  ))}
                </div>
                <p className="appearance-mode-note" aria-live="polite">
                  {
                    APPEARANCE_CONTRASTS.find(
                      ({ id }) => id === appearance.contrast,
                    )?.description
                  }
                </p>
              </fieldset>
              <fieldset className="appearance-borders">
                <legend>Borders</legend>
                <div className="appearance-mode-options">
                  {APPEARANCE_BORDERS.map((choice) => (
                    <label key={choice.id} className="appearance-mode">
                      <input
                        type="radio"
                        name={`${panelId}-borders`}
                        value={choice.id}
                        checked={appearance.borders === choice.id}
                        onChange={() => setAppearance({ borders: choice.id })}
                      />
                      <span>{choice.label}</span>
                    </label>
                  ))}
                </div>
                <label className="appearance-border-opacity">
                  <span>Opacity</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={appearance.borderOpacity}
                    onChange={(event) =>
                      setAppearance({
                        borderOpacity: Number(event.target.value),
                      })
                    }
                  />
                  <output>{appearance.borderOpacity}%</output>
                </label>
                <p className="appearance-mode-note" aria-live="polite">
                  {
                    APPEARANCE_BORDERS.find(
                      ({ id }) => id === appearance.borders,
                    )?.description
                  }
                </p>
              </fieldset>
              <fieldset className="appearance-modal-blur">
                <legend>Dialog background</legend>
                <div className="appearance-mode-options">
                  {MODAL_TINT_COLORS.map((option) => (
                    <label key={option.id} className="appearance-mode">
                      <input
                        type="radio"
                        name={`${panelId}-modalTintColor`}
                        value={option.id}
                        checked={appearance.modalTintColor === option.id}
                        onChange={() =>
                          setAppearance({ modalTintColor: option.id })
                        }
                      />
                      <span>{option.label}</span>
                    </label>
                  ))}
                </div>
                {appearance.modalTintColor === "custom" && (
                  <label className="appearance-viewport-color">
                    <input
                      type="color"
                      className="appearance-color-picker"
                      value={appearance.modalTintColorCustom}
                      onChange={(event) =>
                        setAppearance({
                          modalTintColorCustom: event.target.value,
                        })
                      }
                    />
                    <span>Color</span>
                    <output>{appearance.modalTintColorCustom}</output>
                  </label>
                )}
                <label className="appearance-border-opacity">
                  <span>Opacity</span>
                  <input
                    type="range"
                    min={0}
                    max={MODAL_TINT_MAX}
                    step={10}
                    value={appearance.modalTint}
                    onChange={(event) =>
                      setAppearance({ modalTint: Number(event.target.value) })
                    }
                  />
                  <output>{appearance.modalTint}%</output>
                </label>
                <label className="appearance-border-opacity">
                  <span>Blur</span>
                  <input
                    type="range"
                    min={0}
                    max={MODAL_BLUR_MAX}
                    step={10}
                    value={appearance.modalBlur}
                    onChange={(event) =>
                      setAppearance({ modalBlur: Number(event.target.value) })
                    }
                  />
                  <output>{appearance.modalBlur}%</output>
                </label>
                <p className="appearance-mode-note">
                  The colour over the page behind Settings, Details and other
                  dialogs, how solid it is and how blurred the page is. Default
                  keeps each dialog's own colour; 100% is each one's usual
                  opacity and blur, 0% turns it off.
                </p>
              </fieldset>
              <FloatingBars appearance={appearance} panelId={panelId} />
              <ReopenDialogs panelId={panelId} />
              <BackdropClick panelId={panelId} />
              <RingColors
                ringColors={appearance.ringColors}
                setAppearance={setAppearance}
              />
              <fieldset className="appearance-sizes">
                <legend>Interface size</legend>
                <div className="appearance-mode-options">
                  {INTERFACE_SIZES.map((size) => (
                    <label key={size.id} className="appearance-mode">
                      <input
                        type="radio"
                        name={`${panelId}-size`}
                        value={size.id}
                        checked={appearance.size === size.id}
                        onChange={() => setAppearance({ size: size.id })}
                      />
                      <span>
                        {size.label}
                        <small>{size.percent}</small>
                      </span>
                    </label>
                  ))}
                </div>
                <p className="appearance-mode-note">
                  Larger text and controls. Saved for this browser.
                </p>
              </fieldset>

              <details className="appearance-tuning">
                <summary>Advanced appearance</summary>
                <fieldset className="appearance-background-brightness">
                  <legend>Background brightness</legend>
                  <div className="appearance-mode-options appearance-background-options">
                    {BACKGROUND_BRIGHTNESSES.map((level) => (
                      <label key={level.id} className="appearance-mode">
                        <input
                          type="radio"
                          name={`${panelId}-background-brightness`}
                          value={level.id}
                          checked={appearance.backgroundBrightness === level.id}
                          onChange={() =>
                            setAppearance({ backgroundBrightness: level.id })
                          }
                        />
                        <span>
                          <span
                            className="appearance-background-swatch"
                            aria-hidden="true"
                            style={{
                              background: getBackgroundColor(
                                selectedTheme.previews[
                                  appearance.resolvedTheme
                                ][1],
                                appearance.resolvedTheme,
                                level.id,
                              ),
                            }}
                          />
                          {level.label}
                        </span>
                      </label>
                    ))}
                  </div>
                  <p className="appearance-mode-note">
                    Adjusts panels, menus, and control backgrounds. Default
                    keeps the theme's original brightness.
                  </p>
                </fieldset>
                <fieldset className="appearance-selected-buttons">
                  <legend>Selected buttons</legend>
                  <div className="appearance-mode-options appearance-shadow-options">
                    {SELECTED_BUTTON_STYLES.map((choice) => (
                      <label key={choice.id} className="appearance-mode">
                        <input
                          type="radio"
                          name={`${panelId}-selected-buttons`}
                          value={choice.id}
                          checked={appearance.selectedButtons === choice.id}
                          onChange={() =>
                            setAppearance({ selectedButtons: choice.id })
                          }
                        />
                        <span>{choice.label}</span>
                      </label>
                    ))}
                  </div>
                  <p className="appearance-mode-note">
                    {appearance.selectedButtons === "bright"
                      ? "Solid accent fills make selected tools stand out."
                      : "Soft tints highlight selected tools."}
                  </p>
                </fieldset>
                <fieldset className="appearance-shadows">
                  <legend>Shadows</legend>
                  <div className="appearance-mode-options appearance-shadow-options">
                    {APPEARANCE_SHADOWS.map((choice) => (
                      <label key={choice.id} className="appearance-mode">
                        <input
                          type="radio"
                          name={`${panelId}-shadows`}
                          value={choice.id}
                          checked={appearance.shadows === choice.id}
                          onChange={() => setAppearance({ shadows: choice.id })}
                        />
                        <span>{choice.label}</span>
                      </label>
                    ))}
                  </div>
                  <p className="appearance-mode-note">
                    {appearance.shadows === "off"
                      ? "Flat controls and panels. Menus and dialogs keep their shadow."
                      : "Subtle depth on controls and panels."}
                  </p>
                </fieldset>
                <fieldset className="appearance-accent-colors">
                  <legend>Accent color</legend>
                  <div className="appearance-mode-options appearance-accent-options">
                    {ACCENT_COLORS.map((color) => {
                      const colors = getThemeAccents(
                        selectedTheme,
                        appearance.resolvedTheme,
                        appearance.saturation,
                        color.id,
                        appearance.brightness,
                        appearance.backgroundBrightness,
                      );
                      return (
                        <label key={color.id} className="appearance-mode">
                          <input
                            type="radio"
                            name={`${panelId}-accent-color`}
                            value={color.id}
                            checked={appearance.accentColor === color.id}
                            onChange={() =>
                              setAppearance({ accentColor: color.id })
                            }
                          />
                          <span>
                            <span
                              className="appearance-accent-swatch"
                              aria-hidden="true"
                              style={{
                                background: `linear-gradient(135deg, ${colors.accent} 60%, ${colors.secondary} 60%)`,
                              }}
                            />
                            {color.label}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <p className="appearance-mode-note">
                    Choose a color independently of the background theme.
                  </p>
                </fieldset>
                <fieldset className="appearance-saturation">
                  <legend>Accent saturation</legend>
                  <div className="appearance-mode-options appearance-saturation-options">
                    {ACCENT_SATURATIONS.map((level) => (
                      <label key={level.id} className="appearance-mode">
                        <input
                          type="radio"
                          name={`${panelId}-saturation`}
                          value={level.id}
                          checked={appearance.saturation === level.id}
                          onChange={() =>
                            setAppearance({ saturation: level.id })
                          }
                        />
                        <span>
                          <span
                            className="appearance-saturation-dot"
                            aria-hidden="true"
                            style={{
                              background: getThemeAccents(
                                selectedTheme,
                                appearance.resolvedTheme,
                                level.id,
                                appearance.accentColor,
                                appearance.brightness,
                                appearance.backgroundBrightness,
                              ).accent,
                            }}
                          />
                          {level.label}
                        </span>
                      </label>
                    ))}
                  </div>
                  <p className="appearance-mode-note">
                    {selectedTheme?.group === "monochrome" &&
                    appearance.accentColor === "theme"
                      ? "Theme accents stay gray. Pick an accent color above for colorful controls."
                      : "Updates accents and the orange, red, blue, and green status colors."}
                  </p>
                </fieldset>
                <fieldset className="appearance-brightness">
                  <legend>Accent brightness</legend>
                  <div className="appearance-mode-options">
                    {ACCENT_BRIGHTNESSES.map((level) => (
                      <label key={level.id} className="appearance-mode">
                        <input
                          type="radio"
                          name={`${panelId}-brightness`}
                          value={level.id}
                          checked={appearance.brightness === level.id}
                          onChange={() =>
                            setAppearance({ brightness: level.id })
                          }
                        />
                        <span>{level.label}</span>
                      </label>
                    ))}
                  </div>
                  <div
                    className="appearance-status-preview"
                    aria-label="UI color preview"
                    role="img"
                  >
                    {[
                      ["warning", "Orange"],
                      ["danger", "Red"],
                      ["info", "Blue"],
                      ["success", "Green"],
                    ].map(([name, label]) => (
                      <span
                        key={name}
                        style={{
                          background: selectedColors.status[name].color,
                          color: selectedColors.status[name].onColor,
                        }}
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                  <p className="appearance-mode-note">
                    Live preview of the interface status colors.
                  </p>
                </fieldset>
              </details>
            </div>
          </div>
          <div className="appearance-footer">
            <p>
              <MaterialIcon icon="check_circle" /> Saved in this browser
              <button
                type="button"
                className="appearance-setups-link"
                title="Save this theme with your layout and settings by name, or export it to a file"
                onClick={() => {
                  if (!inline) setOpen(false);
                  openSettings("setups");
                }}
              >
                Save or share…
              </button>
            </p>
            <div className="appearance-reset-actions">
              <button
                type="button"
                onClick={() =>
                  setAppearance(getThemeResetPreferences(selectedTheme))
                }
              >
                Reset to theme
              </button>
              <button
                type="button"
                title="Put the side panels back where they started, at their first sizes"
                disabled={isDefaultPanelLayout(panelLayout)}
                onClick={resetPanelLayout}
              >
                Reset panel layout
              </button>
              <button type="button" onClick={resetAppearance}>
                Reset all
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

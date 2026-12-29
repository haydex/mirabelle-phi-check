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
 * topics: Appearance and Memory show the matched controls themselves.
 */
import React, {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { useSelector } from "react-redux";

import AppearanceControl from "@/components/AppearanceControl";
import CachePanel from "@/components/CachePanel";
import DialogResizeGrip from "@/components/DialogResizeGrip";
import MaterialIcon from "@/components/MaterialIcon";
import useMovableDialog from "@/hooks/useMovableDialog";
import {
  TINTED_PANELS,
  defaultDockLook,
  getAppearance,
  resetAppearance,
  setAppearance,
  subscribeAppearance,
} from "@/lib/appearance";
import {
  getMemoryLimit,
  setMemoryLimit,
  subscribeMemoryLimit,
} from "@/lib/cacheSizing";
import {
  backdropClickCloses,
  useDialogScroll,
  useDialogSearch,
} from "@/lib/dialogMemory";
import {
  DOCK_COLORS,
  DOCK_LOOKS,
  DOCK_SLIDERS,
  dockLookChanged,
  dockLookId,
} from "@/lib/dockLook";
import {
  GRAPHICS_CHOICES,
  GRAPHICS_STORAGE_KEY,
  setGraphicsChoice,
  useGraphicsChoice,
} from "@/lib/graphicsQuality";
import { resetPanelLayout } from "@/lib/panelLayout";
import { defaultChoice, isBoolean, isOneOf } from "@/lib/savedChoice";
import {
  areSavingDefaults,
  getSavingOptions,
  resetSavingOptions,
  subscribeSavingOptions,
} from "@/lib/savingOptions";
import {
  ASSISTANT_LOOKS,
  defaultAssistantLook,
  setAssistantLook,
  useAssistantLook,
} from "@/features/curator-assistant/assistantLook";
import {
  BUTTON_PLACES,
  DRAWINGS,
  MOVEMENTS,
  PAINTERS,
  XRAY_VIEWS,
  changeAssistantOptions,
  defaultAssistantOptions,
  useAssistantOptions,
} from "@/features/curator-assistant/assistantOptions";
import {
  DRAWING_HINT,
  PAINTER_HINT,
  drawingNote,
  painterNote,
  useAutoDrawing,
  useCardPainter,
} from "@/features/curator-assistant/aurora/auroraDrawing";
import { openAuroraStudio } from "@/features/curator-assistant/aurora/openAuroraStudio";
import {
  sendAssistantCommand,
  useAssistantState,
} from "@/features/curator-assistant/assistantRemote";
import {
  DEFAULT_FOCUS_STYLE,
  FOCUS_STYLES,
  FOCUS_STYLE_EVENT,
  chooseFocusStyle,
  readFocusStyle,
} from "@/features/focus-mode/FocusModeToggle";
import {
  setEverydayTextLabeled,
  setMarksVisible,
  usePhiSnapshot,
} from "@/features/phi/phiStore";

import { SIDES } from "@/lib/shownSides";

import SavedSetupsSection from "./SavedSetupsSection";
import { DEFAULT_SETUP_VALUES } from "./defaultSetup";
import { LAST_USED, SCOPE_CHOICES, SETTINGS } from "./settingsCatalog";
import {
  chosenValue,
  isCustomized,
  resetSettings,
  setSettingScope,
  setSettingValue,
  settingScope,
  useSettings,
} from "./settingsStore";

// `words` are other words a curator might search for. Assistant, Appearance,
// Memory and Saved setups are panels of their own, so their `topics` stand in
// for their rows in a search: keep them in step with AssistantSection,
// AppearanceControl, CachePanel and SavedSetupsSection.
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
    id: "panels",
    label: "Panels",
    icon: "web_asset",
    note: "Which sides show around the images when Mirabelle opens. A hidden side floats over them as buttons.",
    words: "sides show hide hidden header top bottom left right floating",
  },
  {
    id: "bars",
    label: "Title bar and rail",
    icon: "toolbar",
    note: "Which buttons sit in the title bar and which in its View and More menus, and the mouse tools on the left rail. A hidden button's key still works.",
    words:
      "header top bar buttons menu menus view more toolbar rail tools window level zoom pan crosshair selection",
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
    id: "assistant",
    label: "Assistant",
    icon: "auto_awesome",
    note: "The Mirabelle button that floats over the page. Changes show at once.",
    words: "curator help button",
    topics: [
      { label: "Assistant look", words: "3d plum aurora fruit light" },
      {
        label: "Movement",
        words:
          "float levitate levitation up down bob hover pause paused stop still rotate rotating spin animation",
      },
      {
        label: "X-ray",
        words: "xray x ray see through inside stone pit seed radiograph film",
      },
      {
        label: "Drawing",
        words:
          "light full auto slow old low spec computer performance speed fast lightweight power battery cpu processor aurora mira rest",
      },
      {
        label: "Painter",
        words:
          "graphics card gpu webgl 2d canvas fps frames second speed slow fast render draw aurora mira",
      },
      { label: "Assistant size", words: "bigger smaller resize px" },
      { label: "Show the assistant", words: "hide stow show" },
      { label: "Turn", words: "rotate spin quarter" },
      { label: "Reset 3D view", words: "pose rotation reset" },
      {
        label: "Assistant buttons",
        words: "row under around corners controls reset hide turn size",
      },
      {
        label: "Click outside closes the box",
        words: "close dismiss conversation chat window outside click",
      },
      {
        label: "Escape closes the box",
        words: "close dismiss conversation chat window key esc",
      },
      {
        label: "Aurora studio",
        words: "field color colour palette layers motion moves shuffle glow",
      },
    ],
  },
  {
    id: "appearance",
    label: "Appearance",
    icon: "palette",
    note: "The title bar's Appearance menu. Changes show at once.",
    words: "look theme",
    topics: [
      {
        label: "Style",
        words:
          "glass apple mac macos ios ipad iphone frosted blur translucent menus side panels",
      },
      { label: "Layout", words: "simple" },
      {
        label: "Navigation layout",
        words: "exam slider search first classic explorer iec filters position",
      },
      {
        label: "Navigation pictures",
        words:
          "large picture film strip thumbnail exam image look numbers review",
      },
      {
        label: "Scroll bars",
        words: "scrollbar always hover hidden list panel",
      },
      {
        label: "Logo",
        words: "mirabelle plum plums brand mark one three solid",
      },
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
        label: "Panel colors",
        words:
          "colour tint theme side panel card iec explorer tools phi check segments seg details mirabelle info version strength items rows buttons chips outline border borders lines edge title icon blue accent custom every all",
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
        words:
          "font ink colour auto custom native cornerstone mirabelle info chip",
      },
      {
        label: "Renderer tag text weight",
        words:
          "font style bold medium regular heavy native cornerstone mirabelle info chip",
      },
      { label: "Color theme", words: "colour palette" },
      { label: "Contrast" },
      { label: "Borders", words: "border opacity outline" },
      {
        label: "Reopen dialogs",
        words:
          "remember restore keep save last place position size tab section page search scroll fresh modal window",
      },
      {
        label: "Click outside a dialog",
        words:
          "backdrop background outside click clickable close dismiss modal window",
      },
      {
        label: "Dialog background",
        words:
          "modal backdrop blur frosted behind overlay strength colour color tint dim shade transparency transparent opacity",
      },
      {
        label: "Floating bars",
        words:
          "hidden sides dock buttons glass liquid frosted solid opacity transparency blur reflection refraction colour color tint",
      },
      {
        label: "Ring colors",
        words:
          "colour memory graphics network ring rings gauge speed title bar button card",
      },
      { label: "Interface size", words: "text font scale bigger smaller" },
      { label: "Background brightness" },
      { label: "Selected buttons" },
      { label: "Shadows" },
      { label: "Accent color", words: "colour saturation brightness" },
      {
        label: "Colors",
        words:
          "colours custom status warning danger info success orange red blue green",
      },
      {
        label: "Reset panel layout",
        words:
          "side panels columns move back start sizes dock mirabelle info tools",
      },
    ],
  },
  {
    id: "graphics",
    label: "Graphics",
    icon: "speed",
    note: "How hard the home page's 3D figure, the Explorer's 3D preview and the assistant work the graphics card. Changes show at once.",
    words: "gpu quality performance fan hot slow freeze lag fps resolution",
    topics: [
      {
        label: "Graphics quality",
        words: "auto light balanced sharp low high speed smooth",
      },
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
      {
        label: "Limit the 3D view's turning to 30 frames a second",
        words: "fps frame rate spinning smooth",
      },
      { label: "Count the whole app against the limit", words: "tab browser" },
      { label: "Exams kept ready", words: "cached" },
      {
        label: "Graphics",
        words: "gpu graphics card 3d speed frames fps performance",
      },
      {
        label: "Network",
        words: "posda speed connection health response time internet offline",
      },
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

export const SECTION_IDS = Object.freeze(SECTIONS.map(({ id }) => id));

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
function LiveRow({ label, hint, options, value, onChange, children }) {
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
        {children}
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

/** The Full screen style, following changes made anywhere. */
function useFocusStyle() {
  const [style, setStyle] = useState(readFocusStyle);
  useEffect(() => {
    const onChosen = (event) => setStyle(event.detail);
    window.addEventListener(FOCUS_STYLE_EVENT, onChosen);
    return () => window.removeEventListener(FOCUS_STYLE_EVENT, onChosen);
  }, []);
  return style;
}

function FocusStyleRow({ row }) {
  const style = useFocusStyle();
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
      onChange={chooseFocusStyle}
    />
  );
}

const ALL_SIDES_CHOICES = [
  { value: LAST_USED, label: "Last used" },
  { value: true, label: "All shown", icon: "web_asset" },
  { value: false, label: "All hidden", icon: "web_asset_off" },
];

/** Sets the four sides' rows under it at once. None is picked when they differ. */
function AllSidesRow({ row }) {
  const starts = SIDES.map(({ setting }) => chosenValue(setting));
  const same = starts.every((start) => start === starts[0]);
  return (
    <LiveRow
      label={row.label}
      hint={row.hint}
      options={ALL_SIDES_CHOICES}
      value={same ? starts[0] : undefined}
      onChange={(start) =>
        SIDES.forEach(({ setting }) => setSettingValue(setting, start))
      }
    />
  );
}

function useAppearance() {
  return useSyncExternalStore(subscribeAppearance, getAppearance);
}

/** A ready-made look for the floating bars. None is picked for a mix. */
function DockLookRow({ row }) {
  const appearance = useAppearance();
  return (
    <LiveRow
      label={row.label}
      hint={row.hint}
      options={DOCK_LOOKS.map(({ id, label }) => ({ value: id, label }))}
      value={dockLookId(appearance)}
      onChange={(chosen) =>
        setAppearance(DOCK_LOOKS.find(({ id }) => id === chosen).preferences)
      }
    />
  );
}

function DockColorRow({ row }) {
  const appearance = useAppearance();
  return (
    <LiveRow
      label={row.label}
      hint={row.hint}
      options={DOCK_COLORS.map(({ id, label }) => ({ value: id, label }))}
      value={appearance.dockColor}
      onChange={(dockColor) => setAppearance({ dockColor })}
    >
      {appearance.dockColor === "custom" && (
        <input
          type="color"
          className="settings-color"
          aria-label="Floating bars color"
          value={appearance.dockColorCustom}
          onChange={(event) =>
            setAppearance({ dockColorCustom: event.target.value })
          }
        />
      )}
    </LiveRow>
  );
}

function DockSliderRow({ row }) {
  const labelId = useId();
  const appearance = useAppearance();
  const { key, max, step, unit } = row.slider;
  return (
    <div className="settings-row">
      <RowText labelId={labelId} label={row.label} hint={row.hint} live />
      <div className="settings-row-controls">
        <Range
          setting={{ min: 0, max, step, format: (value) => `${value}${unit}` }}
          labelId={labelId}
          value={appearance[key]}
          onChange={(value) => setAppearance({ [key]: value })}
        />
      </div>
    </div>
  );
}

const DOCK_WORDS = "floating bars buttons glass transparent look background";

/**
 * Rows for the page's own switches, after the catalog's in their section, or
 * before them with `leads`.
 */
const LIVE_ROWS = Object.freeze([
  {
    id: "allSides",
    section: "panels",
    leads: true,
    label: "All sides",
    hint: "Sets the four below together.",
    words: "everything last used all shown all hidden",
    Row: AllSidesRow,
  },
  {
    id: "dockLook",
    section: "panels",
    label: "Floating bars",
    hint: "The look of the buttons over the images. Each one sets the sliders below.",
    words: `${DOCK_WORDS} solid standard frosted liquid`,
    Row: DockLookRow,
  },
  {
    id: "dockColor",
    section: "panels",
    label: "Color",
    hint: "Mixed with the theme's own, so the icons stay readable.",
    words: `${DOCK_WORDS} colour tint accent custom`,
    Row: DockColorRow,
  },
  ...DOCK_SLIDERS.map((slider) => ({
    id: slider.key,
    section: "panels",
    label: slider.label,
    hint: slider.hint,
    words: DOCK_WORDS,
    slider,
    Row: DockSliderRow,
  })),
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

const rowsIn = (sectionId) => {
  const own = LIVE_ROWS.filter(({ section }) => section === sectionId);
  return [
    ...own.filter(({ leads }) => leads),
    ...settingsIn(sectionId),
    ...own.filter(({ leads }) => !leads),
  ];
};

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

// Each row and each topic counts; a panel found by its name alone counts once.
const findsCount = (finds) =>
  finds.reduce(
    (count, { rows, topics }) =>
      count + (rows ? rows.length : Math.max(topics.length, 1)),
    0,
  );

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

// ————— Search inside the Appearance and Memory panels —————
//
// Those panels are the title bar's own components, so a search lays the real
// panel in and hides every control but the ones whose name matches a topic.

const normalLabel = (text) =>
  (text ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** The names a block of a panel goes by: a legend, heading or button text. */
function blockLabels(element) {
  if (element.matches("fieldset")) {
    return [element.querySelector(":scope > legend")?.textContent];
  }
  if (element.matches("section")) {
    return [
      element.getAttribute("aria-label"),
      element.querySelector("h3")?.textContent,
    ];
  }
  if (element.matches("label.cache-switch")) {
    return [element.querySelector(".cache-switch-title")?.textContent];
  }
  if (element.matches("button")) return [element.textContent];
  return [];
}

// "Navigation panel text color" is a topic of the "Navigation panel text" block.
const namesTopic = (label, topic) =>
  Boolean(label) && (topic === label || topic.startsWith(`${label} `));

function matchedBlocks(container, topicLabels) {
  const wanted = topicLabels.map(normalLabel);
  const blocks = container.querySelectorAll(
    "fieldset, section, label.cache-switch, button",
  );
  return [...blocks].filter((block) =>
    blockLabels(block)
      .map(normalLabel)
      .some((label) => wanted.some((topic) => namesTopic(label, topic))),
  );
}

/**
 * Hide all but the matched blocks and the elements that hold them. With no
 * block matched, the whole panel stays, so a search never shows nothing.
 */
function showOnlyTopics(container, topicLabels) {
  container
    .querySelectorAll("[data-search-hidden]")
    .forEach((element) => element.removeAttribute("data-search-hidden"));
  const found = matchedBlocks(container, topicLabels);
  if (found.length === 0) return;
  const kept = new Set([container]);
  for (const block of found) {
    for (let node = block; node !== container; node = node.parentElement) {
      kept.add(node);
    }
  }
  const insideFound = (node) =>
    found.some((block) => block === node || block.contains(node));
  for (const node of kept) {
    if (node.tagName === "DETAILS") node.open = true;
    if (insideFound(node)) continue;
    for (const child of node.children) {
      if (!kept.has(child)) child.setAttribute("data-search-hidden", "");
    }
  }
}

/** Keeps the filter on as the panel draws again (a Custom choice adds rows). */
function useTopicFilter(containerRef, topicLabels) {
  const key = topicLabels.join("|");
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    const labels = key.split("|");
    showOnlyTopics(container, labels);
    const observer = new MutationObserver(() =>
      showOnlyTopics(container, labels),
    );
    observer.observe(container, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [containerRef, key]);
}

// The Memory panel shows one tab at a time; these topics live on their own.
const MEMORY_TAB_OF_TOPIC = { Graphics: "graphics", Network: "network" };

// "phi" or "segments" in a Panel colors search opens that panel's tab.
const searchedTintPanel = (words) =>
  TINTED_PANELS.find(({ label }) =>
    words.some((word) => word.length > 1 && label.toLowerCase().includes(word)),
  )?.id;

function FoundPanelControls({ section, topics, words, onClose }) {
  const containerRef = useRef(null);
  const panelRef = useRef(null);
  const panelId = useId();
  const topicLabels = topics.map(({ label }) => label);
  useTopicFilter(containerRef, topicLabels);
  const memoryTab = topicLabels
    .map((label) => MEMORY_TAB_OF_TOPIC[label])
    .find(Boolean);
  return (
    <div
      ref={containerRef}
      className="settings-embedded settings-found-embedded"
    >
      {section.id === "appearance" && (
        <AppearanceControl inline searchedPanel={searchedTintPanel(words)} />
      )}
      {section.id === "memory" && (
        <CachePanel
          id={panelId}
          panelRef={panelRef}
          tabId={memoryTab ?? "memory"}
          onClose={onClose}
        />
      )}
    </div>
  );
}

const showsControls = (section) =>
  section.id === "appearance" || section.id === "memory";

function FoundPanel({ section, topics, words, onSection, onClose }) {
  const withControls = topics.length > 0 && showsControls(section);
  return (
    <>
      <div className="settings-found-panel">
        <div>
          <p>{section.note}</p>
          {topics.length > 0 && !withControls && (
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
      {withControls && (
        <FoundPanelControls
          section={section}
          topics={topics}
          words={words}
          onClose={onClose}
        />
      )}
    </>
  );
}

function FoundGroup({ find, words, onSection, onClose }) {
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
        <FoundPanel
          section={section}
          topics={topics}
          words={words}
          onSection={onSection}
          onClose={onClose}
        />
      )}
    </section>
  );
}

function SearchResults({ query, finds, headingId, onSection, onClose }) {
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
          <FoundGroup
            key={find.section.id}
            find={find}
            words={searchWords(query)}
            onSection={onSection}
            onClose={onClose}
          />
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

const CLOSES_OR_NOT = [
  { value: true, label: "Closes it", icon: "close" },
  { value: false, label: "Leaves it open", icon: "open_in_new" },
];

const ASSISTANT_SIZE = {
  min: 48,
  max: 240,
  step: 4,
  format: (px) => `${px} px`,
};

/** One row with a single button, like the Aurora studio row. */
function ActionRow({ label, hint, action, onClick, disabled }) {
  const labelId = useId();
  return (
    <div className="settings-row">
      <RowText labelId={labelId} label={label} hint={hint} />
      <div className="settings-row-controls">
        <button
          type="button"
          className="settings-reset"
          aria-describedby={labelId}
          disabled={disabled}
          onClick={onClick}
        >
          {action}
        </button>
      </div>
    </div>
  );
}

/**
 * The same controls as the small buttons under the assistant: reset, hide or
 * show, a quarter turn, and its size. They act on it at once.
 */
function AssistantButtonRows() {
  const assistant = useAssistantState();
  const sizeLabelId = useId();
  const off = !assistant.mounted;
  return (
    <>
      <div className="settings-row">
        <RowText
          labelId={sizeLabelId}
          label="Assistant size"
          hint="The same as dragging its size corner."
        />
        <div className="settings-row-controls">
          <Range
            setting={{
              ...ASSISTANT_SIZE,
              min: assistant.min || ASSISTANT_SIZE.min,
              max: assistant.max || ASSISTANT_SIZE.max,
            }}
            labelId={sizeLabelId}
            value={assistant.size || ASSISTANT_SIZE.min}
            onChange={(px) => sendAssistantCommand("size", px)}
          />
        </div>
      </div>
      <ActionRow
        label="Show the assistant"
        hint="Hide it to a small tab, or bring it back."
        action={assistant.stowed ? "Show Mirabelle" : "Hide Mirabelle"}
        disabled={off}
        onClick={() => sendAssistantCommand("toggleStowed")}
      />
      <ActionRow
        label="Turn"
        hint="A quarter turn, like clicking its Turn button."
        action="Turn a quarter"
        disabled={off}
        onClick={() => sendAssistantCommand("turn")}
      />
      <ActionRow
        label="Reset 3D view"
        hint="Back to its resting pose and starting size, where it stands."
        action="Reset view"
        disabled={off}
        onClick={() => sendAssistantCommand("reset")}
      />
    </>
  );
}

/**
 * Which assistant floats on the page, where its buttons sit, what closes its
 * conversation box, and the way into Aurora's Studio.
 */
function AssistantSection({ onClose }) {
  const look = useAssistantLook();
  const options = useAssistantOptions();
  const autoDrawing = useAutoDrawing();
  const onCard = useCardPainter();
  const studioLabelId = useId();
  return (
    <div className="settings-rows">
      <LiveRow
        label="Assistant look"
        hint="The 3D plum, or Aurora, a fruit of light."
        options={ASSISTANT_LOOKS}
        value={look}
        onChange={setAssistantLook}
      />
      <LiveRow
        label="Movement"
        hint="Float bobs gently. Levitate rises higher and sinks back over its shadow, and holds still under the pointer. Paused never moves or turns by itself; dragging and Turn still turn it."
        options={MOVEMENTS}
        value={options.movement}
        onChange={(movement) => changeAssistantOptions({ movement })}
      />
      <LiveRow
        label="X-ray"
        hint="See-through keeps the gold skin and lets the stone show inside. X-ray shows the whole plum as an X-ray: a dark film with a bright rim and a white stone. The 3D plum only."
        options={XRAY_VIEWS}
        value={options.xray}
        onChange={(xray) => changeAssistantOptions({ xray })}
      />
      <LiveRow
        label="Drawing"
        hint={`${DRAWING_HINT} ${drawingNote(options.drawing, autoDrawing)} Aurora only.`}
        options={DRAWINGS}
        value={options.drawing}
        onChange={(drawing) => changeAssistantOptions({ drawing })}
      />
      <LiveRow
        label="Painter"
        hint={`${PAINTER_HINT} ${painterNote(options.painter, onCard)} Aurora only.`}
        options={PAINTERS}
        value={options.painter}
        onChange={(painter) => changeAssistantOptions({ painter })}
      />
      <LiveRow
        label="Assistant buttons"
        hint="Studio, reset, hide, turn and size: in a row under it, or round its corners."
        options={BUTTON_PLACES}
        value={options.buttons}
        onChange={(buttons) => changeAssistantOptions({ buttons })}
      />
      <AssistantButtonRows />
      <LiveRow
        label="Click outside closes the box"
        hint="A press anywhere outside the conversation box closes it."
        options={CLOSES_OR_NOT}
        value={options.closeOnOutsideClick}
        onChange={(on) => changeAssistantOptions({ closeOnOutsideClick: on })}
      />
      <LiveRow
        label="Escape closes the box"
        hint="Escape closes the conversation box wherever the keyboard is."
        options={CLOSES_OR_NOT}
        value={options.closeOnEscape}
        onChange={(on) => changeAssistantOptions({ closeOnEscape: on })}
      />
      <div className="settings-row">
        <RowText
          labelId={studioLabelId}
          label="Aurora studio"
          hint="Aurora's field, colors, layers and moves."
        />
        <div className="settings-row-controls">
          <button
            type="button"
            className="settings-reset"
            aria-describedby={studioLabelId}
            onClick={() => {
              // Settings closes first: it keeps the keyboard while open.
              onClose();
              openAuroraStudio();
            }}
          >
            Open Aurora studio
          </button>
        </div>
      </div>
    </div>
  );
}

/** One choice: how much the preview and decorative 3D ask of the computer. */
function GraphicsSection() {
  const choice = useGraphicsChoice();
  return (
    <div className="settings-rows">
      <LiveRow
        label="Graphics quality"
        hint="Light suits older computers and keeps fans quiet: fewer pixels, no glow, fewer frames. Sharp draws at full detail. Auto picks Light on small computers, else Balanced. Pictures drop detail while they turn and sharpen when they stop. The exam viewer's panes are not changed."
        options={GRAPHICS_CHOICES}
        value={choice}
        onChange={setGraphicsChoice}
      />
    </div>
  );
}

function SectionBody({ sectionId, onClose }) {
  if (sectionId === "graphics") return <GraphicsSection />;
  if (sectionId === "assistant") return <AssistantSection onClose={onClose} />;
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

// ————— Reset one tab —————
//
// Each tab's heading resets that tab only, back to Mirabelle's default setup
// (defaultSetup.json) where it names a value, else the built-in one. The
// catalog's rows reset through settingsStore; the tabs' own switches below.

// The default setup keeps this key as plain text, not JSON.
const FOCUS_STYLE_DEFAULT =
  DEFAULT_SETUP_VALUES["mirabelle.focusControls"] ?? DEFAULT_FOCUS_STYLE;

const GRAPHICS_DEFAULT = defaultChoice(
  GRAPHICS_STORAGE_KEY,
  "auto",
  isOneOf(GRAPHICS_CHOICES.map(({ value }) => value)),
);

const PHI_MARKS_DEFAULT = defaultChoice(
  "mirabelle.phi.marksVisible",
  true,
  isBoolean,
);

const EVERYDAY_TEXT_DEFAULT = defaultChoice(
  "mirabelle.phi.everydayTextLabeled",
  true,
  isBoolean,
);

const sameOptions = (a, b) =>
  Object.keys(b).every((key) => Object.is(a[key], b[key]));

function useAssistantChanged() {
  const look = useAssistantLook();
  const options = useAssistantOptions();
  return (
    look !== defaultAssistantLook() ||
    !sameOptions(options, defaultAssistantOptions())
  );
}

function useMemoryChanged() {
  const limit = useSyncExternalStore(subscribeMemoryLimit, getMemoryLimit);
  const saving = useSyncExternalStore(subscribeSavingOptions, getSavingOptions);
  return !limit.isDefault || !areSavingDefaults(saving);
}

function usePhiChanged() {
  const { marksVisible, everydayTextLabeled } = usePhiSnapshot();
  return (
    marksVisible !== PHI_MARKS_DEFAULT ||
    everydayTextLabeled !== EVERYDAY_TEXT_DEFAULT
  );
}

const useNothingOwnChanged = () => false;

/**
 * What each tab resets besides its catalog rows, and whether any of it is off
 * its default. Appearance has no cheap check, so its Reset is always on.
 */
const TAB_RESETS = Object.freeze({
  panels: {
    useChanged: () => dockLookChanged(useAppearance(), defaultDockLook()),
    reset: () => setAppearance(defaultDockLook()),
  },
  viewing: {
    useChanged: () => useFocusStyle() !== FOCUS_STYLE_DEFAULT,
    reset: () => chooseFocusStyle(FOCUS_STYLE_DEFAULT),
  },
  phi: {
    useChanged: usePhiChanged,
    reset: () => {
      setMarksVisible(PHI_MARKS_DEFAULT);
      setEverydayTextLabeled(EVERYDAY_TEXT_DEFAULT);
    },
  },
  assistant: {
    useChanged: useAssistantChanged,
    reset: () => {
      setAssistantLook(defaultAssistantLook());
      changeAssistantOptions(defaultAssistantOptions());
    },
  },
  appearance: {
    useChanged: () => true,
    reset: () => {
      resetAppearance();
      resetPanelLayout();
    },
  },
  graphics: {
    useChanged: () => useGraphicsChoice() !== GRAPHICS_DEFAULT,
    reset: () => setGraphicsChoice(GRAPHICS_DEFAULT),
  },
  memory: {
    useChanged: useMemoryChanged,
    reset: () => {
      setMemoryLimit(null);
      resetSavingOptions();
    },
  },
});

// SectionHeading is remounted for each tab (the content is keyed by it), so
// the hook picked here stays the same for the heading's life.
function SectionHeading({ sectionId, headingId }) {
  const { label, note } = sectionById(sectionId);
  const ids = settingsIn(sectionId).map(({ id }) => id);
  const own = TAB_RESETS[sectionId];
  const useOwnChanged = own?.useChanged ?? useNothingOwnChanged;
  const ownChanged = useOwnChanged();
  const anyChanged = ownChanged || ids.some(isCustomized);
  const resetTab = () => {
    if (ids.length > 0) resetSettings(ids);
    own?.reset();
  };
  return (
    <div className="settings-section-heading">
      <div>
        <h3 id={headingId}>{label}</h3>
        <p>{note}</p>
      </div>
      {(own || ids.length > 0) && (
        <button
          type="button"
          className="settings-reset"
          disabled={!anyChanged}
          onClick={resetTab}
        >
          Reset {label}
        </button>
      )}
    </div>
  );
}

// ————— Search: mark the found words and scroll to the first —————
//
// The CSS Custom Highlight API paints the marks without touching the DOM,
// which React and the panels' own search filter both own.

const HIGHLIGHT_NAME = "settings-search";

const isShown = (element) => element.getClientRects().length > 0;

/** Ranges over every shown piece of text that holds a search word. */
function wordRanges(container, words) {
  const ranges = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    // The heading repeats the query ("1 match for …"): not a place to go.
    if (!parent || parent.closest(".settings-section-heading")) continue;
    if (!isShown(parent)) continue;
    const lower = node.data.toLowerCase();
    for (const word of words) {
      for (let at = lower.indexOf(word); at >= 0; ) {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + word.length);
        ranges.push(range);
        at = lower.indexOf(word, at + word.length);
      }
    }
  }
  return ranges.sort((a, b) =>
    a.compareBoundaryPoints(Range.START_TO_START, b),
  );
}

function markWords(container, words) {
  const ranges = wordRanges(container, words);
  CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...ranges));
  return ranges;
}

/**
 * Marks the search words in the results, and scrolls the first into view
 * once per search; the marks follow as the panels draw again.
 */
function useSearchHighlight(contentRef, query, scrolledBackRef) {
  useEffect(() => {
    // A search reopened where it was left stays there, not on its first find.
    const keepPlace = scrolledBackRef.current;
    scrolledBackRef.current = false;
    const container = contentRef.current;
    const words = searchWords(query);
    if (!window.CSS?.highlights || !container || words.length === 0) {
      return undefined;
    }
    let scrolled = keepPlace;
    const update = () => {
      const [first] = markWords(container, words);
      if (scrolled || !first) return;
      scrolled = true;
      first.startContainer.parentElement.scrollIntoView({ block: "center" });
    };
    // After the panels' own effects have filtered and drawn.
    const frame = requestAnimationFrame(update);
    const observer = new MutationObserver(update);
    observer.observe(container, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-search-hidden", "hidden", "open"],
    });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      CSS.highlights.delete(HIGHLIGHT_NAME);
    };
  }, [contentRef, query, scrolledBackRef]);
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
    // A search kept from last time is selected, so typing starts a new one.
    if (firstFocus === searchRef.current) firstFocus?.select();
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
  const contentRef = useRef(null);
  const titleId = useId();
  const headingId = useId();
  // The last search comes back with Appearance > Reopen dialogs: As left.
  const [query, setQuery] = useDialogSearch("settings");
  const words = searchWords(query);
  const finds = words.length > 0 ? searchFinds(words) : null;
  // What the content area shows. It is keyed by this, so the results and
  // each section start at the top, unless reopened where they were left.
  const shown = finds ? "search" : section;
  useModalKeys(dialogRef, searchRef, onClose);
  const { dragProps, gripProps } = useMovableDialog(dialogRef, "settings");
  const scrolledBackRef = useDialogScroll(contentRef, "settings", shown);
  useSearchHighlight(contentRef, query, scrolledBackRef);
  const anyChanged = SETTINGS.some(({ id }) => isCustomized(id));
  const found = finds && new Set(finds.map(({ section: { id } }) => id));
  const openSection = (sectionId) => {
    setQuery("");
    onSection(sectionId);
  };

  return createPortal(
    <div
      className="settings-backdrop"
      onPointerDown={() => backdropClickCloses() && onClose()}
    >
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
        <header className="settings-header" {...dragProps}>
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
          <div
            key={shown}
            ref={contentRef}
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
                onClose={onClose}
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
        <DialogResizeGrip {...gripProps} />
      </section>
    </div>,
    document.body,
  );
}

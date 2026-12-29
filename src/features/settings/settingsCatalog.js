/**
 * Every setting the Settings dialog offers a default for, by section.
 *
 * A setting with a `scope` also says how long a change made on the page
 * lasts: "exam" (each exam starts at the default) or "review" (a change
 * carries on to the next exams). The built-in value and scope are what the
 * app did before there were settings, so nothing changes until the curator
 * changes it.
 *
 * `option` names the Redux option (features/optionSlice) the setting starts.
 * Settings without one are applied where their feature reads them.
 *
 * No React and no Redux in here: the option slice reads this file when the
 * store is created.
 */

import { messages } from "@/lib/messages";
import {
  readAutoMaskPreference,
  readMaskModePreference,
} from "@/lib/maskViewPrefs";
import { readLastShownSides } from "@/lib/shownSides";
import {
  MENUS,
  PLACES,
  RAIL_ACTIONS,
  RAIL_TOOLS,
  TITLE_BAR_ITEMS,
  placeSettingId,
  railPinSettingId,
  railToolSettingId,
} from "@/features/title-bar/barItems";
import {
  THRESHOLD_MAX,
  THRESHOLD_OFF,
  THRESHOLD_STEP,
} from "@/lib/volumePresets";
import {
  PANE_3D,
  VIEWPORT_LAYOUTS,
  VIEWPORT_PANES,
  layoutShowing,
  readShownPanes,
} from "@/features/volume-view/viewportPanes";

// The value of a "Last used" choice: whatever the curator picked last on the
// page, kept in this browser the way it was before there were settings.
export const LAST_USED = "last";

export const SCOPES = Object.freeze({ EXAM: "exam", REVIEW: "review" });

// The Viewer setting: what loads and draws exams, the 3D pane included.
// MIRABELLE is the "Native renderer" (src/engine), which hands an exam or
// page it can't show yet to Cornerstone; CORNERSTONE draws everything.
export const ENGINES = Object.freeze({
  CORNERSTONE: "cornerstone",
  MIRABELLE: "mirabelle",
});

export const SCOPE_CHOICES = Object.freeze([
  Object.freeze({
    value: SCOPES.EXAM,
    label: "This exam",
    title:
      "A change on the page lasts for this exam. Each new exam starts at the default.",
  }),
  Object.freeze({
    value: SCOPES.REVIEW,
    label: "Whole review",
    title: "A change on the page carries on to the next exams in the review.",
  }),
]);

const LAYOUT_NAMES = Object.freeze({
  all: "All 4",
  "2d": "2D only",
  axial3d: "Axial + 3D",
  axial: "Axial only",
  "3d": "3D only",
});

const percent = (value) => `${Math.round(value * 100)}%`;
const threshold = (value) => (value <= THRESHOLD_OFF ? "Off" : `${value}`);
const plain = (value) => `${value}`;
const seconds = (value) => `${value} s`;
const times = (value) => `${value}×`;
const milliseconds = (value) => (value === 0 ? "No delay" : `${value} ms`);

// `current` says what the last choice is, read when the dialog shows it.
const lastUsed = (current) =>
  Object.freeze({
    value: LAST_USED,
    label: "Last used",
    title:
      "Whatever was picked last on the page, as before there were settings",
    current,
  });

const SHOWN_HIDDEN = Object.freeze([
  Object.freeze({ value: true, label: "Shown", icon: "visibility" }),
  Object.freeze({ value: false, label: "Hidden", icon: "visibility_off" }),
]);

const OFF_ON = Object.freeze([
  Object.freeze({ value: false, label: "Off" }),
  Object.freeze({ value: true, label: "On" }),
]);

function modeName(mode) {
  return mode === "multi" ? "Multi" : "Single";
}

/** How one side of the exam pages starts (lib/shownSides). It applies at once. */
const sideSetting = (side, label, hint) =>
  Object.freeze({
    id: `${side}SideShown`,
    section: "panels",
    label,
    hint,
    type: "choice",
    live: true,
    options: [
      lastUsed(() => (readLastShownSides()[side] ? "Shown" : "Hidden")),
      ...SHOWN_HIDDEN,
    ],
    builtIn: LAST_USED,
    lastUsed: () => readLastShownSides()[side],
  });

const PLACE_CHOICES = Object.freeze([
  Object.freeze({ value: PLACES.BAR, label: "In bar", icon: "toolbar" }),
  Object.freeze({ value: PLACES.MENU, label: "In menu", icon: "menu_open" }),
  Object.freeze({
    value: PLACES.HIDDEN,
    label: "Hidden",
    icon: "visibility_off",
  }),
]);

/** Where one title-bar button sits (features/title-bar). It applies at once. */
const titleBarSetting = ({ id, menu, label, hint, place, canHide = true }) =>
  Object.freeze({
    id: placeSettingId(id),
    section: "bars",
    label,
    hint: `${hint} Its menu: ${MENUS[menu].label}.`,
    type: "choice",
    live: true,
    options: canHide
      ? PLACE_CHOICES
      : PLACE_CHOICES.filter(({ value }) => value !== PLACES.HIDDEN),
    builtIn: place ?? PLACES.MENU,
  });

/** Whether one mouse tool has a button on the left rail. It applies at once. */
const railToolSetting = ({ id, name, button }) =>
  Object.freeze({
    id: railToolSettingId(id),
    section: "bars",
    label: `Rail: ${name}`,
    hint: `A button on the left rail that puts ${name} on the ${
      button === "leftClick" ? "left" : "right"
    } mouse button, where the page offers it.`,
    type: "choice",
    live: true,
    options: SHOWN_HIDDEN,
    builtIn: true,
  });

/** Whether one view button is on the left rail. It applies at once. */
const railActionSetting = ({ id, name, hint }) =>
  Object.freeze({
    id: railToolSettingId(id),
    section: "bars",
    label: `Rail: ${name}`,
    hint: `A button on the left rail, where the page offers it. ${hint}`,
    type: "choice",
    live: true,
    options: SHOWN_HIDDEN,
    builtIn: true,
  });

const BAR_NAMES = Object.freeze({
  top: "title bar",
  left: "left rail",
  right: "right rail",
  bottom: "review actions",
});

/** Whether one floating bar stays shown: its pin. It applies at once. */
const railPinSetting = (side) =>
  Object.freeze({
    id: railPinSettingId(side),
    section: "panels",
    label: `Keep the ${BAR_NAMES[side]} shown`,
    hint: `The pin of the ${BAR_NAMES[side]} while it floats. On: it stays, whatever "Floating bars" says.`,
    type: "choice",
    live: true,
    options: OFF_ON,
    builtIn: false,
  });

/** @type {ReadonlyArray<object>} */
export const SETTINGS = Object.freeze([
  // ————— Masking —————
  {
    id: "maskMode",
    section: "masking",
    label: "Mask mode",
    hint: "Single: everything you draw makes one selection. Multi: every rectangle is a box of its own.",
    type: "choice",
    options: [
      lastUsed(() => modeName(readMaskModePreference())),
      { value: "single", label: "Single", icon: "crop_square" },
      { value: "multi", label: "Multi", icon: "library_add" },
    ],
    builtIn: "multi",
    lastUsed: readMaskModePreference,
    scope: SCOPES.REVIEW,
    option: "maskMode",
  },
  {
    id: "autoMask",
    section: "masking",
    label: "Auto PHI masks",
    hint: "Each PHI Check flag gets a mask box for you to check. It needs Multi, so On starts in Multi.",
    type: "choice",
    options: [
      lastUsed(() => (readAutoMaskPreference() ? "On" : "Off")),
      ...OFF_ON,
    ],
    builtIn: true,
    lastUsed: readAutoMaskPreference,
    scope: SCOPES.REVIEW,
    option: "autoMask",
  },
  {
    id: "function",
    section: "masking",
    label: "Function",
    hint: "What the mask does inside the box. Stacks can only black out.",
    type: "choice",
    options: [
      { value: "blackout", label: "Blackout", icon: "imagesearch_roller" },
      { value: "mask", label: "Mask", icon: "domino_mask" },
      { value: "slice_remove", label: "Cut slices", icon: "content_cut" },
    ],
    builtIn: "blackout",
    scope: SCOPES.REVIEW,
    option: "function",
  },
  {
    id: "form",
    section: "masking",
    label: "Shape",
    type: "choice",
    options: [
      { value: "cuboid", label: "Box", icon: "square" },
      { value: "cylinder", label: "Cylinder", icon: "circle" },
    ],
    builtIn: "cuboid",
    scope: SCOPES.REVIEW,
    option: "form",
  },
  {
    id: "noise",
    section: "masking",
    label: "Noise",
    hint: "Grain inside a Mask.",
    type: "range",
    min: 0,
    max: 10,
    step: 1,
    format: plain,
    builtIn: 0,
    scope: SCOPES.EXAM,
    option: "noise",
  },
  {
    id: "fill",
    section: "masking",
    label: "Fill",
    hint: "Grey level inside a Mask, 0 black to 10 white.",
    type: "range",
    min: 0,
    max: 10,
    step: 1,
    format: plain,
    builtIn: 3,
    scope: SCOPES.EXAM,
    option: "fill",
  },
  {
    id: "maskPreview",
    section: "masking",
    label: "Result preview",
    hint: "Paint what the Function and Shape will do inside the boxes.",
    type: "choice",
    options: OFF_ON,
    builtIn: false,
    scope: SCOPES.REVIEW,
    option: "maskPreview",
  },
  {
    id: "maskVisible",
    section: "masking",
    label: "Selection",
    hint: "The green box you draw.",
    type: "choice",
    options: SHOWN_HIDDEN,
    builtIn: true,
    scope: SCOPES.EXAM,
  },
  {
    id: "maskOpacity",
    section: "masking",
    label: "Selection opacity",
    type: "range",
    min: 0,
    max: 1,
    step: 0.05,
    format: percent,
    builtIn: 0.5,
    scope: SCOPES.EXAM,
  },
  {
    id: "prevMaskVisible",
    section: "masking",
    label: "Previously submitted mask",
    hint: "The amber box of a mask sent before, on the Mask and Mask review pages.",
    type: "choice",
    options: SHOWN_HIDDEN,
    builtIn: true,
    scope: SCOPES.EXAM,
  },
  {
    id: "prevMaskLabel",
    section: "masking",
    label: "Previously submitted mask label",
    hint: "The name on the amber box. Write anything; left empty, it goes back to the built-in name. Shows at once.",
    type: "text",
    maxLength: 40,
    builtIn: messages.viewport.submittedMaskLabel,
  },
  {
    id: "prevMaskOpacity",
    section: "masking",
    label: "Previously submitted mask opacity",
    type: "range",
    min: 0,
    max: 1,
    step: 0.05,
    format: percent,
    builtIn: 0.2,
    scope: SCOPES.EXAM,
  },
  {
    id: "maskStepSwitch",
    section: "masking",
    label: "Mask | Review switch",
    hint: "Each exam: every exam keeps the step its own small switch (on the title bar's strip of exams) last put it on, and opens there again. An exam never switched opens on the step you are walking the review on. The title bar's large switch moves every exam of the review at once. Whole review: there is one step for the whole review; the small switches only show it.",
    type: "choice",
    options: [
      {
        value: SCOPES.EXAM,
        label: "Each exam",
        title: "Every exam keeps its own step: Mask or Review",
      },
      {
        value: SCOPES.REVIEW,
        label: "Whole review",
        title: "The next exams open on the step you switched to",
      },
    ],
    // The user's choice (2026-12-17): each exam keeps its own step.
    builtIn: SCOPES.EXAM,
  },

  // ————— Mouse and touch —————
  {
    id: "leftClickMask",
    section: "mouse",
    label: "Left button on the Mask page",
    hint: "One finger on a touch screen.",
    type: "choice",
    options: [
      { value: "selection", label: "Select", icon: "gesture_select" },
      { value: "window_level", label: "Window", icon: "exposure" },
    ],
    builtIn: "selection",
    scope: SCOPES.EXAM,
  },
  {
    id: "leftClickReview",
    section: "mouse",
    label: "Left button on review pages",
    hint: "Crosshair needs a volume, so stacks use Window.",
    type: "choice",
    options: [
      { value: "window_level", label: "Window", icon: "exposure" },
      { value: "crosshairs", label: "Crosshair", icon: "point_scan" },
    ],
    builtIn: "window_level",
    scope: SCOPES.EXAM,
  },
  {
    id: "rightClick",
    section: "mouse",
    label: "Right button",
    hint: "Two fingers on a touch screen.",
    type: "choice",
    options: [
      { value: "pan", label: "Pan", icon: "pan_tool" },
      { value: "zoom", label: "Zoom", icon: "search" },
    ],
    builtIn: "pan",
    scope: SCOPES.EXAM,
  },

  // ————— Viewing —————
  {
    id: "imagingEngine",
    section: "viewing",
    label: "Viewer",
    hint: "Native renderer is Mirabelle's own: it loads, decodes and draws exams with no Cornerstone, compressed ones and video included. An exam it can't read says why, and offers Cornerstone, the earlier viewer, where that may read it. Changing this reopens the exam on screen with the other one. The Mirabelle Info panel shows what each page uses.",
    type: "choice",
    options: [
      { value: ENGINES.MIRABELLE, label: "Native renderer", icon: "bolt" },
      { value: ENGINES.CORNERSTONE, label: "Cornerstone", icon: "extension" },
    ],
    builtIn: ENGINES.MIRABELLE,
  },
  {
    id: "shownPanes",
    section: "viewing",
    label: "Viewports",
    hint: "Which panes a volume exam opens with. An exam you have opened keeps its own.",
    type: "choice",
    options: [
      lastUsed(
        () => LAYOUT_NAMES[layoutShowing(readShownPanes())?.id] ?? "Own mix",
      ),
      ...VIEWPORT_LAYOUTS.map(({ id, icon }) => ({
        value: id,
        label: LAYOUT_NAMES[id] ?? id,
        icon,
      })),
    ],
    builtIn: LAST_USED,
    scope: SCOPES.REVIEW,
  },
  {
    id: "activePane",
    section: "viewing",
    label: "Active viewport",
    hint: "The pane a volume exam opens with already picked. Clicking another pane still picks that one.",
    type: "choice",
    options: VIEWPORT_PANES.map(({ id, name }) => ({ value: id, label: name })),
    builtIn: PANE_3D,
    scope: SCOPES.EXAM,
    option: "viewport",
  },
  {
    id: "volumeView",
    section: "viewing",
    label: "View on volume exams",
    type: "choice",
    options: [
      { value: "volume", label: "Volume", icon: "deployed_code" },
      { value: "projection", label: "MIP", icon: "light_mode" },
      { value: "min_projection", label: "MinIP", icon: "dark_mode" },
    ],
    builtIn: "volume",
    scope: SCOPES.EXAM,
  },
  {
    id: "tomoPreferred",
    section: "viewing",
    label: "Tomosynthesis stacks open in",
    hint: "DICOM review only.",
    type: "choice",
    options: [
      { value: false, label: "Stack", icon: "stacks" },
      { value: true, label: "Tomo", icon: "layers" },
    ],
    builtIn: false,
    scope: SCOPES.REVIEW,
    option: "tomoPreferred",
  },
  {
    id: "explorerPreviewPlace",
    section: "viewing",
    label: "Explorer preview",
    hint: "Where the 3D preview of a chosen image shows, on the home page and in the Explorer. In the page, the images move over to make room and none are covered. A floating window can be dragged anywhere and resized. Changes at once.",
    type: "choice",
    options: [
      { value: "page", label: "In the page", icon: "view_sidebar" },
      {
        value: "floating",
        label: "Floating window",
        icon: "picture_in_picture",
      },
    ],
    builtIn: "page",
  },
  {
    id: "examPictures",
    section: "viewing",
    label: "Exam pictures",
    hint: "What an exam's picture shows wherever one is: cards, the Explorer, Navigation, the exam strips and their hover cards. Four views is a volume's Axial, 3D, Coronal and Sagittal in one square, as the viewer lays them out; it replaces the middle image once a small copy of the exam has been read in the background (48 of its images, where the middle image needs one). Stacks and single images always show one image. Changes at once.",
    type: "choice",
    options: [
      { value: "four", label: "Four views", icon: "grid_view" },
      { value: "one", label: "Middle image", icon: "crop_square" },
    ],
    builtIn: "four",
  },

  // ————— Panels —————
  sideSetting(
    "top",
    "Title bar",
    "Hidden: its buttons float at the top of the images.",
  ),
  sideSetting(
    "left",
    "Left panels",
    "Hidden: an icon for each panel floats on the left. Point at one to open it.",
  ),
  sideSetting(
    "right",
    "Right panels",
    "Hidden: an icon for each panel, and for the slices, floats on the right.",
  ),
  sideSetting(
    "bottom",
    "Review actions",
    "Hidden: the decisions float at the bottom of the images.",
  ),
  {
    id: "railAutoHide",
    section: "panels",
    label: "Floating bars",
    hint: "The title bar, the side rails and the review actions, where they float over the images. Hide until pointed at: each waits behind one button in the middle of its edge, which reads out the main thing behind it, and shows while the pointer is on that button, on that edge of the screen, or on the bar and what it opened. A click on the button pins its bar.",
    type: "choice",
    live: true,
    options: [
      { value: true, label: "Hide until pointed at", icon: "keep_off" },
      { value: false, label: "Always shown", icon: "keep" },
    ],
    builtIn: true,
  },
  railPinSetting("top"),
  railPinSetting("left"),
  railPinSetting("right"),
  railPinSetting("bottom"),

  // ————— 3D —————
  {
    id: "volumeOpacity",
    section: "3d",
    label: "Volume opacity",
    type: "range",
    min: 0,
    max: 1,
    step: 0.01,
    format: percent,
    builtIn: 1,
    scope: SCOPES.EXAM,
    option: "opacity",
  },
  {
    id: "volumeThreshold",
    section: "3d",
    label: "Threshold",
    hint: "The 3D view hides everything below this value.",
    type: "range",
    min: THRESHOLD_OFF,
    max: THRESHOLD_MAX,
    step: THRESHOLD_STEP,
    format: threshold,
    builtIn: THRESHOLD_OFF,
    scope: SCOPES.EXAM,
    option: "volumeThreshold",
  },
  {
    id: "autoTurn3d",
    section: "3d",
    label: "3D view turning",
    hint: "Whether the 3D pane turns by itself when an exam opens. Its corner button stops and starts it, and sets this too.",
    type: "choice",
    options: [
      {
        value: "motion",
        label: "Follow Motion",
        title: "Turns unless Appearance > Motion is set to reduced",
      },
      { value: "turn", label: "Turn", icon: "autorenew" },
      { value: "still", label: "Still", icon: "pause" },
    ],
    builtIn: "motion",
  },
  {
    id: "turnWhileMoving3d",
    section: "3d",
    label: "3D view turning when you move it",
    hint: "Whether the 3D pane keeps turning while you rotate, pan or zoom it, or stops on that exam.",
    type: "choice",
    options: [
      { value: "keep", label: "Keeps turning", icon: "autorenew" },
      { value: "stop", label: "Stops", icon: "pause" },
    ],
    // User asked for keep turning as the default (2026-12-20).
    builtIn: "keep",
  },
  {
    id: "turnSpeed3d",
    section: "3d",
    label: "3D view turning speed",
    hint: "How fast the 3D pane turns by itself. At 1×, a full turn takes 27 seconds. The slider on the pane sets this too.",
    type: "range",
    live: true,
    min: 0.25,
    // The PHI check reads the turning view every 2 s (phi3dMarks). At 10× a
    // turn takes 2.7 s, so it sees about one side per turn, a different one
    // each time; user asked for 10× (2026-12-17).
    max: 10,
    step: 0.25,
    format: times,
    builtIn: 1,
  },
  {
    id: "frameRate3d",
    section: "3d",
    label: "Frame rate on 3D pictures",
    hint: "A small label on every 3D picture saying how many frames a second it draws: the 3D pane, the Explorer's 3D preview and turning cards, the home page's figure, the floating assistant and its Studio's stage. A picture that isn't moving draws nothing, and says Still.",
    type: "choice",
    live: true,
    options: SHOWN_HIDDEN,
    // User asked for it on every 3D picture, shown by default (2026-12-28).
    builtIn: true,
  },
  {
    id: "fastestRenderer3d",
    section: "3d",
    label: "Fastest possible renderer",
    hint: "Draws a 3D view as lightly as it can while it turns or is moved: with half the samples, and with fewer pixels when a frame would still take the graphics card more than half of the screen's time, down to a third of its size. The card stays about half free, so the view keeps the screen's pace on a slower computer and a laptop stays cool and quiet. The view is drawn in full again the moment it stops. Off, a moving view is drawn as 3D view while it moves says. For the Native renderer's 3D pane and the Explorer's 3D preview.",
    type: "choice",
    live: true,
    options: OFF_ON,
    // User asked for the 3D drawing to be light on curators' laptops, with
    // the fan of their own computer running, and then for it to be a switch
    // of this name, on by default (2026-12-29).
    builtIn: true,
  },
  {
    id: "movingSize3d",
    section: "3d",
    label: "3D view while it moves",
    hint: "Used while Fastest possible renderer is off, for a computer that can't draw the 3D view as fast as the screen shows it. Fastest and Smooth draw it with fewer pixels while it turns or is moved, as large as that computer can just manage, and in full again the moment it stops: Fastest down to a third of its size, Smooth never under half. Full detail draws every frame in full, however slowly the view then moves. A computer that keeps up draws in full whichever is chosen. For the Native renderer's 3D pane and the Explorer's 3D preview.",
    type: "choice",
    live: true,
    options: [
      { value: "fastest", label: "Fastest", icon: "bolt" },
      { value: "smooth", label: "Smooth", icon: "speed" },
      { value: "full", label: "Full detail", icon: "high_quality" },
    ],
    // User chose fewer pixels while moving, on by default, never under half.
    // Later that day, with a zoomed view still slow at half: down to a third
    // as Fastest, on by default, and Smooth keeps half (2026-12-28).
    builtIn: "fastest",
  },
  {
    id: "presetCT",
    section: "3d",
    label: "3D preset for CT",
    type: "preset",
    builtIn: "CT-All-Layers",
  },
  {
    id: "presetMR",
    section: "3d",
    label: "3D preset for MR",
    type: "preset",
    builtIn: "MR-Angio",
  },
  {
    id: "presetPT",
    section: "3d",
    label: "3D preset for PET",
    type: "preset",
    builtIn: "CT-AAA",
  },
  {
    id: "presetOther",
    section: "3d",
    label: "3D preset for other exams",
    type: "preset",
    builtIn: "CT-MIP",
  },

  // ————— Reviews —————
  {
    id: "resumeVr",
    section: "reviews",
    label: "Opening a review again",
    hint: "With no exam in the address.",
    type: "choice",
    options: [
      { value: true, label: "Resume at the last exam", icon: "history" },
      { value: false, label: "Start at the first exam", icon: "first_page" },
    ],
    builtIn: true,
  },
  {
    id: "slideshowSeconds",
    section: "reviews",
    label: "Slideshow speed",
    hint: "How long each exam stays up.",
    type: "range",
    min: 1,
    max: 30,
    step: 1,
    format: seconds,
    builtIn: 5,
  },
  {
    id: "slideshowWhileLoading",
    section: "reviews",
    label: "Slideshow and slow exams",
    hint: "Whether the seconds start before an exam has finished loading.",
    type: "choice",
    options: [
      {
        value: false,
        label: "Wait until it has loaded",
        icon: "hourglass_top",
      },
      { value: true, label: "Move on while loading", icon: "fast_forward" },
    ],
    builtIn: false,
  },
  {
    id: "examBarDragDelayMs",
    section: "reviews",
    label: "Dragging the exam bar",
    hint: "How long the pointer stays on an exam before the viewer opens it. At 0, every exam passed opens.",
    type: "range",
    min: 0,
    max: 1000,
    step: 50,
    format: milliseconds,
    builtIn: 0,
  },
  {
    id: "typeNumbers",
    section: "reviews",
    label: "Search from the numbers in Navigation",
    hint: "Click the exam number to find one by number, place in the list or series, or the visual review number to open another. Off: the numbers are only text, and the explorer under them keeps its search box.",
    type: "choice",
    options: [
      { value: true, label: "On", icon: "search" },
      { value: false, label: "Off", icon: "search_off" },
    ],
    builtIn: true,
  },
  {
    id: "copyLinkButton",
    section: "reviews",
    label: "Production link in Navigation",
    hint: "A button in its corner that opens the exam on screen in production Mirabelle. Point at it for the address, with a button that copies it.",
    type: "choice",
    options: [
      { value: true, label: "Show", icon: "open_in_new" },
      { value: false, label: "Hide", icon: "link_off" },
    ],
    builtIn: true,
  },

  // ————— Title bar and rail —————
  ...TITLE_BAR_ITEMS.map(titleBarSetting),
  ...RAIL_TOOLS.map(railToolSetting),
  ...RAIL_ACTIONS.map(railActionSetting),
]);

export const SETTINGS_BY_ID = Object.freeze(
  Object.fromEntries(SETTINGS.map((setting) => [setting.id, setting])),
);

/** Settings that start a Redux option, by that option's key. */
export const SETTINGS_BY_OPTION = Object.freeze(
  Object.fromEntries(
    SETTINGS.filter(({ option }) => option).map((setting) => [
      setting.option,
      setting,
    ]),
  ),
);

/** The panes a ready-made layout shows, or null for an unknown id. */
export function layoutPanes(layoutId) {
  return VIEWPORT_LAYOUTS.find(({ id }) => id === layoutId)?.panes ?? null;
}

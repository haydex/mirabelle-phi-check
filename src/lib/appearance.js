import {
  DEFAULT_DOCK_LOOK,
  DOCK_COLORS,
  DOCK_SLIDERS,
  applyDockLook,
  dockLookChanged,
  dockLookOf,
} from "@/lib/dockLook";
import {
  ACCENT_SATURATIONS,
  ACCENT_COLORS,
  ACCENT_BRIGHTNESSES,
  BACKGROUND_BRIGHTNESSES,
  getBackgroundBrightness,
  normalizeHexColor,
  getContrastRatio,
} from "./appearanceColors";
import {
  CUSTOM_COLOR_FIELDS,
  APPEARANCE_FONTS,
  APPEARANCE_CORNERS,
  APPEARANCE_MOTIONS,
  sanitizeCustomColors,
  resolveAppearanceColors,
} from "./appearanceCustomization";
import { DEFAULT_THEME } from "@/features/settings/defaultSetup";

export {
  ACCENT_SATURATIONS,
  ACCENT_COLORS,
  ACCENT_BRIGHTNESSES,
  BACKGROUND_BRIGHTNESSES,
  CUSTOM_COLOR_FIELDS,
  APPEARANCE_FONTS,
  APPEARANCE_CORNERS,
  APPEARANCE_MOTIONS,
  normalizeHexColor,
  getContrastRatio,
};

/** Saved interface preferences. These never change image or mask colors. */
export const APPEARANCE_STORAGE_KEY = "mirabelle.appearance";
export const APPEARANCE_MODES = ["light", "dark", "system"];
export const APPEARANCE_SHADOWS = [
  { id: "off", label: "Off" },
  { id: "on", label: "On" },
];
// Outline weight for buttons, fields and panels (index.css). Their opacity is
// a separate 0–100% slider (borderOpacity).
export const APPEARANCE_BORDERS = [
  {
    id: "standard",
    label: "Standard",
    description: "The theme's own outline colour.",
  },
  {
    id: "strong",
    label: "Strong",
    description: "Darker outlines, pushed toward the contrast ink.",
  },
];
export const SELECTED_BUTTON_STYLES = [
  { id: "subtle", label: "Subtle" },
  { id: "bright", label: "Bright" },
];
// What fills a pane around the picture: black, the page background ("blend"),
// or a colour of the curator's own. 2D panes and the 3D pane each have their
// own choice. The image's own pixels never change (lib/viewportBackground).
export const VIEWPORT_BACKGROUNDS = [
  { id: "black", label: "Black" },
  { id: "blend", label: "Blend" },
  { id: "custom", label: "Custom" },
];
// Where "Custom" starts: a dark gray, so picking it shows a change at once.
export const DEFAULT_VIEWPORT_COLOR = "#333333";
// The choices for two separate outlines: the one around each pane
// (viewportBorder; hover and the active pane still take the accent) and the one
// around the container that holds all the panes (viewerBorder). "faint" is the
// white at low strength (the theme's outline colour in light themes). Each
// outline also has its own thickness (viewportBorderWidth, viewerBorderWidth).
export const VIEWPORT_BORDERS = [
  { id: "none", label: "None" },
  { id: "faint", label: "Faint" },
  { id: "theme", label: "Theme" },
  { id: "custom", label: "Custom" },
];
export const DEFAULT_VIEWPORT_BORDER_COLOR = "#3a3a3a";
export const VIEWPORT_BORDER_WIDTH_MAX = 6;
// What shows in the frame behind the panes: between them and around them.
// How strongly the pane in use (and the one under the pointer) is outlined.
// "subtle" is the accent at low strength; "none" leaves the pane's own border.
// It has its own thickness (viewportHighlightWidth), used on the pane in use.
export const VIEWPORT_HIGHLIGHTS = [
  { id: "none", label: "None" },
  { id: "subtle", label: "Subtle" },
  { id: "accent", label: "Accent" },
  { id: "custom", label: "Custom" },
];
export const DEFAULT_VIEWPORT_HIGHLIGHT_COLOR = "#ffffff";
// The outline drawn at the image's own limits in 2D panes (viewportFrame's data
// frame). "none" hides the line only: the rounded corners stay. The line has
// its own thickness (imageFrameOutlineWidth).
export const IMAGE_FRAME_OUTLINES = [
  { id: "none", label: "None" },
  { id: "faint", label: "Faint" },
  { id: "custom", label: "Custom" },
];
// Where "Custom" starts: the faint line's own blue at full strength.
export const DEFAULT_IMAGE_FRAME_OUTLINE_COLOR = "#93c5fd";
export const DEFAULT_IMAGE_FRAME_OUTLINE_WIDTH = 2;
export const VIEWPORT_FRAMES = [
  { id: "theme", label: "Theme" },
  { id: "black", label: "Black" },
  { id: "custom", label: "Custom" },
];
// A solid fill on the Navigation panel, so the way to the next exam stands out
// from the other side panels (NavigationPanel.css). "plain" is the panel as
// before.
export const NAVIGATION_COLORS = [
  { id: "plain", label: "Plain" },
  { id: "accent", label: "Accent" },
  { id: "custom", label: "Custom" },
];
// Where "Custom" starts: an amber, unlike any theme's accent, so picking it
// shows a change at once.
export const DEFAULT_NAVIGATION_COLOR = "#e0a43a";
// The colour laid over the page behind a dialog. "default" keeps each
// dialog's own: black behind Settings, the page background behind Details
// and Sign-in.
export const MODAL_TINT_COLORS = [
  { id: "default", label: "Default" },
  { id: "black", label: "Black" },
  { id: "theme", label: "Theme" },
  { id: "custom", label: "Custom" },
];
// Where "Custom" starts: a deep blue, so picking it shows a change at once.
export const DEFAULT_MODAL_TINT_COLOR = "#1e2a44";
// The Memory, Graphics and Network rings (the header button, its card and the
// Memory panel; PerfCharts.css). Each ring runs between two colours; a chosen
// colour becomes its deeper end and the lighter end is mixed from it toward
// the text colour, so it holds on dark and light themes alike. No colour
// keeps the built-in pair. `defaultColor` is the dark theme's deeper end,
// where the picker starts.
export const MEASURE_RINGS = [
  { id: "memory", label: "Memory", icon: "memory", defaultColor: "#7d7bff" },
  {
    id: "graphics",
    label: "Graphics",
    icon: "speed",
    defaultColor: "#ff7eb8",
  },
  {
    id: "network",
    label: "Network",
    icon: "network_check",
    defaultColor: "#2fb6ff",
  },
];
// A tint over the Mirabelle Info side panel, so it reads apart from the
// panels you work with (ToolsPanel.css). A tint, not a fill: its green and
// amber renderer chips must still read on it.
export const INFO_PANEL_COLORS = [
  { id: "plain", label: "Plain" },
  { id: "info", label: "Info blue" },
  { id: "accent", label: "Accent" },
  { id: "custom", label: "Custom" },
];
// Where "Custom" starts: a violet, unlike the info blue and most accents.
export const DEFAULT_INFO_PANEL_COLOR = "#8b6cf0";
// Appearance > Panel colors: a tint over each side panel but Navigation,
// which has its own fill (lib/panelTint, PanelDock.css). Each panel keeps its
// own settings under the keys panelTintKeys names; Mirabelle Info keeps the
// keys it had, infoPanelColor and infoPanelColorCustom. Custom starts at a
// different colour per panel, so two picked at once read apart.
export const PANEL_TINTS = INFO_PANEL_COLORS;
export const TINTED_PANELS = Object.freeze([
  { id: "explorer", label: "IEC Explorer", customColor: "#3fa7c9" },
  { id: "tools", label: "Tools", customColor: "#2a9d8f" },
  { id: "masks", label: "Masks", customColor: "#d9a62e" },
  { id: "phi", label: "PHI Check", customColor: "#d0567a" },
  { id: "seg", label: "Segments", customColor: "#4caf50" },
  { id: "details", label: "Details", customColor: "#e08a3a" },
  {
    id: "info",
    label: "Mirabelle Info",
    customColor: DEFAULT_INFO_PANEL_COLOR,
  },
]);
// How much of the colour goes into the panel, in percent.
export const PANEL_TINT_STRENGTH = Object.freeze({
  min: 4,
  max: 40,
  default: 18,
});
// Whether the rows, buttons, chips and fields inside take the tint too.
export const PANEL_TINT_ITEMS = [
  { id: "tinted", label: "Tinted" },
  { id: "plain", label: "Plain" },
];
export const PANEL_TINT_OUTLINES = [
  { id: "none", label: "None" },
  { id: "plain", label: "Plain" },
  { id: "tinted", label: "Tinted" },
  { id: "strong", label: "Strong" },
];
// Whether the cards, chips, fields and dividers inside keep their lines.
// None by default: the deeper wells already set them apart, as on the
// Navigation panel.
export const PANEL_TINT_BORDERS = [
  { id: "none", label: "None" },
  { id: "shown", label: "Shown" },
];
// What of the title is drawn in the colour: the bar before it, the icon too,
// or the words as well.
export const PANEL_TINT_TITLES = [
  { id: "bar", label: "Bar" },
  { id: "icon", label: "Bar and icon" },
  { id: "all", label: "Whole title" },
];
// What the panel's own accents are drawn in: checked chips, rings, the
// selected segment and links. "panel" draws them in the panel's colour, as
// the Navigation panel's Play button is in its green.
export const PANEL_TINT_ACCENTS = [
  { id: "panel", label: "Panel color" },
  { id: "theme", label: "Theme" },
];

/** The preference keys behind one panel's tint. */
export function panelTintKeys(id) {
  return {
    color: `${id}PanelColor`,
    custom: `${id}PanelColorCustom`,
    strength: `${id}PanelTintStrength`,
    items: `${id}PanelTintItems`,
    outline: `${id}PanelOutline`,
    borders: `${id}PanelBorders`,
    title: `${id}PanelTitle`,
    accents: `${id}PanelAccents`,
  };
}

function panelTintDefaults({ id, customColor }) {
  const keys = panelTintKeys(id);
  return {
    [keys.color]: "plain",
    [keys.custom]: customColor,
    [keys.strength]: PANEL_TINT_STRENGTH.default,
    [keys.items]: "tinted",
    [keys.outline]: "none",
    [keys.borders]: "none",
    [keys.title]: "bar",
    [keys.accents]: "panel",
  };
}
// The tag after each pane's name saying what draws it, Native or Cornerstone
// with its version (RendererTag.jsx, ViewportLabel.css). "renderer" colours
// each renderer its own way, as the Tools card does.
export const PANE_RENDERER_TAGS = [
  { id: "renderer", label: "By renderer" },
  { id: "accent", label: "Accent" },
  { id: "custom", label: "Custom" },
  { id: "hidden", label: "Hidden" },
];
export const DEFAULT_PANE_RENDERER_TAG_COLOR = "#7c5cff";
// The text on the Navigation panel and on the renderer tags (pane names and
// the Tools card chips). "auto" is the colour each picks for its fill.
export const TEXT_COLORS = [
  { id: "auto", label: "Auto" },
  { id: "custom", label: "Custom" },
];
export const DEFAULT_TEXT_COLOR = "#ffffff";
// "default" keeps each piece's own weights (a bolder title, lighter id).
export const TEXT_WEIGHTS = [
  { id: "default", label: "Default" },
  { id: "regular", label: "Regular" },
  { id: "medium", label: "Medium" },
  { id: "bold", label: "Bold" },
];
// How much of the interface is in view. "simple" keeps the controls used on
// every exam and puts the rest one click away (see simpleLayout.css). Nothing
// is removed: a hidden control's shortcut still works.
export const INTERFACE_LAYOUTS = [
  {
    id: "standard",
    label: "Standard",
    icon: "dashboard",
    description: "Every control in view.",
  },
  {
    id: "simple",
    label: "Simple",
    icon: "space_dashboard",
    description:
      "The controls used on every exam. The rest is under More tools, and a pane's buttons show when you point at it.",
  },
];
// The look of the whole interface. "glass" is an Apple-style look: frosted,
// see-through panels over a soft wash of the theme's colours, a floating
// title bar and rounder shapes (glassStyle.css). It never changes the images,
// masks or PHI marks.
export const INTERFACE_STYLES = [
  {
    id: "standard",
    label: "Standard",
    icon: "rectangle",
    description: "Solid panels, with the title bar across the top.",
  },
  {
    id: "glass",
    label: "Glass",
    icon: "blur_on",
    description:
      "Frosted glass, rounder shapes and a floating title bar, like Apple's apps. The images look the same.",
  },
];
// Where the side panels go while the style is Glass. "menus" folds both
// columns into their icons, each opening its panel as a pop-over, and puts
// Previous and Next in the title bar (lib/glassStyle, RouteLayout,
// NavigationPanel). Shortcuts work either way.
export const GLASS_PANEL_PLACES = [
  {
    id: "menus",
    label: "In menus",
    icon: "menu_open",
    description:
      "Each side panel opens from its icon, so the images get the room. Previous and Next sit in the title bar.",
  },
  {
    id: "columns",
    label: "Beside the images",
    icon: "view_sidebar",
    description: "The side panels open and close as they do in Standard.",
  },
];
// How the Navigation card lays out its parts when the IEC Explorer is in it.
// "search-first" puts the explorer's search (holding the open exam's id)
// above the buttons, and its position and filters under them, all in
// Navigation's box; "exam-slider" puts the exam slider in that box, where the
// exam number is the search (components/navigationLayout.js,
// NavigationNumber.jsx, IecExplorer.css).
export const NAVIGATION_LAYOUTS = [
  {
    id: "exam-slider",
    label: "Exam slider",
    icon: "linear_scale",
    description:
      "The buttons and the exam slider in Navigation, with the exam number as the search, then the IEC Explorer with its filters.",
  },
  {
    id: "classic",
    label: "Classic",
    icon: "view_agenda",
    description:
      "The buttons, then the IEC Explorer under its own title with its search and filters.",
  },
  {
    id: "search-first",
    label: "Search first",
    icon: "manage_search",
    description:
      "Search with the open exam's id, then the buttons, where you are in the list, and the filters.",
  },
];
// How the Navigation panel pictures the open exam and its review
// (components/NavigationExam). Both have the strip of the review's exams.
export const NAVIGATION_PICTURES = [
  {
    id: "large",
    label: "Large picture",
    icon: "image",
    description:
      "The open exam as a large picture with both numbers on it, and the review's exams in a strip under it.",
  },
  {
    id: "strip",
    label: "Film strip",
    icon: "view_carousel",
    description:
      "Both numbers, then the review's exams in a taller strip. It leaves more room for the panels under it.",
  },
];
// When scroll areas show their scroll bar. "always" draws every bar at rest
// (Chrome and Safari), so a curator sees which lists go on; "hover" shows a
// side panel's bar only under the pointer and leaves the rest to the system.
// See the Scroll bars block in index.css.
export const SCROLLBAR_VISIBILITIES = [
  {
    id: "always",
    label: "Always",
    icon: "view_column_2",
    description: "Every list that scrolls shows its scroll bar.",
  },
  {
    id: "hover",
    label: "On hover",
    icon: "ads_click",
    description:
      "A side panel shows its scroll bar when you point at it; other lists follow your system setting.",
  },
];
// Which Mirabelle logo every copy draws (title bar, home footer, sign-in).
// "solid" (the default, at the user's request) is their one-plum lockup;
// "plums" is the three-plum "Cluster, stem" lockup. Sets data-logo on <html>;
// see MirabelleLogo.css.
export const LOGO_STYLES = [
  {
    id: "solid",
    label: "One plum",
    icon: "circle",
    description: 'One solid plum beside "mirabelle".',
  },
  {
    id: "plums",
    label: "Three plums",
    icon: "bubble_chart",
    description: 'Three plums on a stem beside "mirabelle".',
  },
];
// The tab icon follows the logo: public/favicon.svg is the one plum,
// favicon-plums.svg the three.
function applyLogoFavicon(logo) {
  const icon = document.querySelector('link[rel="icon"]');
  if (!icon) return;
  const file = logo === "plums" ? "favicon-plums.svg" : "favicon.svg";
  icon.href = icon.href.replace(/favicon(-plums)?\.svg/, file);
}
// The colour of the bold status lines in side panels (PHI summary and
// finding titles, mask box count, Mirabelle Info status, Memory heading).
// "plain" is the panel's text colour. See the Panel headlines rule in
// index.css.
export const PANEL_HEADLINE_COLORS = [
  {
    id: "accent",
    label: "Accent",
    icon: "palette",
    description: "Status lines in the side panels use the accent color.",
  },
  {
    id: "plain",
    label: "Plain",
    icon: "format_color_text",
    description: "Status lines in the side panels use the text color.",
  },
];
export const APPEARANCE_CONTRASTS = [
  {
    id: "low",
    label: "Low",
    description: "Soft borders and subtle highlights.",
  },
  {
    id: "standard",
    label: "Standard",
    description: "Balanced text, borders, and highlights.",
  },
  {
    id: "high",
    label: "High",
    description: "Stronger text, borders, and selected controls.",
  },
];
export const INTERFACE_SIZES = [
  { id: "standard", label: "Standard", percent: "100%" },
  { id: "large", label: "Large", percent: "115%" },
  { id: "extra-large", label: "Extra large", percent: "130%" },
];
export const APPEARANCE_THEME_GROUPS = [
  {
    id: "calm",
    label: "Calm & focus",
  },
  {
    id: "monochrome",
    label: "Black, white & gray",
  },
  {
    id: "vivid",
    label: "Vivid colors",
  },
  {
    id: "paired",
    label: "Complementary colors",
  },
  {
    id: "classic",
    label: "Classic palettes",
  },
];
export const APPEARANCE_THEMES = [
  {
    id: "quiet-sage",
    label: "Quiet Sage",
    group: "calm",
    preferredMode: "light",
    description: "Muted greens · gentle surfaces",
    previews: {
      dark: ["#2a382e", "#202d24", "#9dbda4", "#b6bc9e"],
      light: ["#e8eee5", "#fcfdfb", "#49775b", "#6b7752"],
    },
  },
  {
    id: "soft-blue",
    label: "Soft Blue",
    group: "calm",
    preferredMode: "light",
    description: "Quiet blues · open space",
    previews: {
      dark: ["#293d4b", "#20303b", "#9abacb", "#bbc6b3"],
      light: ["#e4edf4", "#f9fcff", "#406b8f", "#647459"],
    },
  },
  {
    id: "night-slate",
    label: "Night Slate",
    group: "calm",
    preferredMode: "dark",
    description: "Soft slate · restrained light",
    previews: {
      dark: ["#2b3744", "#202a35", "#8ab4cc", "#b5bfa9"],
      light: ["#e5ecf2", "#fbfdff", "#456d87", "#64755c"],
    },
  },
  {
    id: "black",
    label: "Black",
    group: "monochrome",
    preferredMode: "dark",
    description: "Ink black · silver",
    previews: {
      dark: ["#1b1b1b", "#111111", "#e7e7e7", "#aaaaaa"],
      light: ["#dddddd", "#f7f7f7", "#222222", "#555555"],
    },
  },
  {
    id: "white",
    label: "White",
    group: "monochrome",
    preferredMode: "light",
    description: "Paper white · charcoal",
    previews: {
      dark: ["#303030", "#252525", "#eeeeee", "#bcbcbc"],
      light: ["#eeeeee", "#ffffff", "#303030", "#666666"],
    },
  },
  {
    id: "gray",
    label: "Gray",
    group: "monochrome",
    description: "Soft gray · graphite",
    previews: {
      dark: ["#3b3b3b", "#303030", "#d0d0d0", "#b7b7b7"],
      light: ["#d4d4d4", "#e9e9e9", "#555555", "#686868"],
    },
  },
  {
    id: "ultramarine",
    label: "Ultramarine",
    group: "vivid",
    description: "Royal blue · tangerine",
    previews: {
      dark: ["#1e2b48", "#16213a", "#6695ff", "#ffac66"],
      light: ["#eef3fe", "#fcfdff", "#174be0", "#b94c14"],
    },
  },
  {
    id: "fuchsia",
    label: "Fuchsia",
    group: "vivid",
    description: "Hot pink · cyan",
    previews: {
      dark: ["#352830", "#2b2027", "#fa72c3", "#50dce8"],
      light: ["#f9eff3", "#fffdfd", "#b51682", "#087782"],
    },
  },
  {
    id: "emerald",
    label: "Emerald",
    group: "vivid",
    description: "Emerald · amber",
    previews: {
      dark: ["#203128", "#192620", "#38d9a2", "#ffc14d"],
      light: ["#eff5f1", "#fcfefd", "#007b54", "#a56400"],
    },
  },
  {
    id: "saffron",
    label: "Saffron",
    group: "vivid",
    description: "Golden yellow · indigo",
    previews: {
      dark: ["#2b2620", "#211e19", "#ffcc47", "#ad99ff"],
      light: ["#f6f2ea", "#fffdf8", "#976100", "#6545d0"],
    },
  },
  {
    id: "cherry",
    label: "Cherry",
    group: "vivid",
    description: "Cherry red · turquoise",
    previews: {
      dark: ["#352830", "#2b2027", "#ff7b8b", "#43dacb"],
      light: ["#f9eff3", "#fffdfd", "#bc2543", "#00796f"],
    },
  },
  {
    id: "amethyst",
    label: "Amethyst",
    group: "vivid",
    description: "Bright violet · lime",
    previews: {
      dark: ["#252031", "#1c1926", "#b189ff", "#c6e65e"],
      light: ["#f4eff9", "#fefcff", "#7637d4", "#647b08"],
    },
  },
  {
    id: "aurora",
    label: "Aurora",
    group: "paired",
    description: "Teal · coral",
    previews: {
      dark: ["#1e3439", "#17282c", "#6dd9c5", "#f0ae94"],
      light: ["#dfefe9", "#fbfefc", "#147563", "#a04435"],
    },
  },
  {
    id: "sunset",
    label: "Sunset",
    group: "paired",
    description: "Violet · apricot",
    previews: {
      dark: ["#382b3b", "#2b2231", "#c6a0f1", "#f7bd8c"],
      light: ["#f5e4df", "#fffbf8", "#7952a4", "#a44f2a"],
    },
  },
  {
    id: "lagoon",
    label: "Lagoon",
    group: "paired",
    description: "Blue · warm sand",
    previews: {
      dark: ["#1f3547", "#162938", "#7cc8f0", "#e8c489"],
      light: ["#e1eff7", "#fbfeff", "#226e9d", "#8f641c"],
    },
  },
  {
    id: "citrus",
    label: "Citrus",
    group: "paired",
    description: "Lime · golden amber",
    previews: {
      dark: ["#303b29", "#252e20", "#bfd877", "#f1bc6a"],
      light: ["#edf0d9", "#fffff8", "#61791d", "#996719"],
    },
  },
  {
    id: "blossom",
    label: "Blossom",
    group: "paired",
    description: "Plum · sage",
    previews: {
      dark: ["#3b2e43", "#302536", "#d6a5cf", "#a6cfae"],
      light: ["#f4e5ef", "#fffbfe", "#984682", "#36754f"],
    },
  },
  {
    id: "terracotta",
    label: "Terracotta",
    group: "paired",
    description: "Clay · sea glass",
    previews: {
      dark: ["#3b3027", "#30271f", "#eeb087", "#83c6bf"],
      light: ["#f4e6d5", "#fffdf7", "#a3522c", "#206f68"],
    },
  },
  {
    id: "graphite",
    label: "Graphite",
    group: "classic",
    previews: {
      dark: ["#27292e", "#202125", "#91b6ff", "#e2b784"],
      light: ["#f2f2f5", "#fcfcfd", "#2759b1", "#946137"],
    },
  },
  {
    id: "pearl",
    label: "Pearl",
    group: "classic",
    previews: {
      dark: ["#292f3b", "#222731", "#a8c5fa", "#e9b7a8"],
      light: ["#f2f5f9", "#ffffff", "#4a6ca4", "#a45140"],
    },
  },
  {
    id: "slate",
    label: "Slate",
    group: "classic",
    previews: {
      dark: ["#1e242f", "#171c24", "#93adf3", "#edbd96"],
      light: ["#f3f6fa", "#fcfdff", "#4565ba", "#9b5b32"],
    },
  },
  {
    id: "midnight",
    label: "Midnight",
    group: "classic",
    previews: {
      dark: ["#16233c", "#101b30", "#94b8ff", "#e8c58c"],
      light: ["#eef3fc", "#fbfcff", "#345da8", "#93611e"],
    },
  },
  {
    id: "cobalt",
    label: "Cobalt",
    group: "classic",
    previews: {
      dark: ["#1e2b48", "#16213a", "#95b4ff", "#f1b39b"],
      light: ["#eef3fe", "#fcfdff", "#2e60c7", "#a34c30"],
    },
  },
  {
    id: "ocean",
    label: "Ocean",
    group: "classic",
    previews: {
      dark: ["#1a2930", "#131f25", "#69c7d5", "#edae9e"],
      light: ["#eef5f7", "#fcfefe", "#08798b", "#a14d3e"],
    },
  },
  {
    id: "mint",
    label: "Mint",
    group: "classic",
    previews: {
      dark: ["#203128", "#192620", "#8ad5b2", "#dfacc7"],
      light: ["#eff5f1", "#fcfefd", "#2b7953", "#9b4e76"],
    },
  },
  {
    id: "sage",
    label: "Sage",
    group: "classic",
    previews: {
      dark: ["#293024", "#21271e", "#bbd297", "#c7b6e8"],
      light: ["#f1f4e9", "#fdfef9", "#607739", "#735699"],
    },
  },
  {
    id: "violet",
    label: "Violet",
    group: "classic",
    previews: {
      dark: ["#252031", "#1c1926", "#b49af0", "#e8ca8e"],
      light: ["#f4eff9", "#fefcff", "#7850b3", "#91691d"],
    },
  },
  {
    id: "lavender",
    label: "Lavender",
    group: "classic",
    previews: {
      dark: ["#2f2a39", "#26222e", "#ccbaef", "#b9d1a8"],
      light: ["#f4eff9", "#fffefd", "#7e5d9f", "#56723e"],
    },
  },
  {
    id: "rose",
    label: "Rose",
    group: "classic",
    previews: {
      dark: ["#352830", "#2b2027", "#eaa9c6", "#9ed0c9"],
      light: ["#f9eff3", "#fffdfd", "#a34670", "#2d776e"],
    },
  },
  {
    id: "peach",
    label: "Peach",
    group: "classic",
    previews: {
      dark: ["#372922", "#2c211d", "#edbc9a", "#9dbfdf"],
      light: ["#fbf0e8", "#fffdfb", "#aa583d", "#386c98"],
    },
  },
  {
    id: "sand",
    label: "Sand",
    group: "classic",
    previews: {
      dark: ["#2b2620", "#211e19", "#d8b77f", "#a1bedb"],
      light: ["#f6f2ea", "#fffdf8", "#906523", "#3d658c"],
    },
  },
  {
    id: "espresso",
    label: "Espresso",
    group: "classic",
    previews: {
      dark: ["#322824", "#28201d", "#d2b49b", "#9bc7c0"],
      light: ["#f4ede4", "#fffdf9", "#8a6544", "#326f66"],
    },
  },
];
export const APPEARANCE_PALETTES = APPEARANCE_THEMES.map(({ id }) => id);

// Mirabelle's own choices, for any the default setup's theme doesn't name.
const BUILT_IN_PREFERENCES = {
  mode: "system",
  palette: "graphite",
  size: "standard",
  contrast: "low",
  saturation: "vivid",
  accentColor: "theme",
  brightness: "bright",
  shadows: "off",
  borders: "standard",
  borderOpacity: 100,
  selectedButtons: "bright",
  backgroundBrightness: "default",
  customColors: {},
  font: "system",
  corners: "soft",
  motion: "system",
  viewportBackground: "black",
  viewportBackgroundColor: DEFAULT_VIEWPORT_COLOR,
  viewport3dBackground: "black",
  viewport3dBackgroundColor: DEFAULT_VIEWPORT_COLOR,
  viewportBorder: "faint",
  viewportBorderColor: DEFAULT_VIEWPORT_BORDER_COLOR,
  viewportBorderWidth: 1,
  viewerBorder: "faint",
  viewerBorderWidth: 1,
  viewportHighlight: "subtle",
  viewportHighlightColor: DEFAULT_VIEWPORT_HIGHLIGHT_COLOR,
  viewportHighlightWidth: 1,
  imageFrameOutline: "faint",
  imageFrameOutlineColor: DEFAULT_IMAGE_FRAME_OUTLINE_COLOR,
  imageFrameOutlineWidth: DEFAULT_IMAGE_FRAME_OUTLINE_WIDTH,
  viewerBorderColor: DEFAULT_VIEWPORT_BORDER_COLOR,
  viewportFrame: "theme",
  viewportFrameColor: DEFAULT_VIEWPORT_COLOR,
  navigationColor: "plain",
  navigationColorCustom: DEFAULT_NAVIGATION_COLOR,
  infoPanelColor: "plain",
  infoPanelColorCustom: DEFAULT_INFO_PANEL_COLOR,
  // Marks preferences saved since Plain became the Mirabelle Info default.
  // Ones saved before hold the old default, Info blue, as if chosen.
  infoPanelPlainDefault: true,
  ...Object.assign({}, ...TINTED_PANELS.map(panelTintDefaults)),
  // Marks preferences saved since None became the panel outline default.
  panelOutlineNoneDefault: true,
  paneRendererTag: "renderer",
  paneRendererTagColor: DEFAULT_PANE_RENDERER_TAG_COLOR,
  navigationText: "auto",
  navigationTextColor: DEFAULT_TEXT_COLOR,
  navigationTextWeight: "default",
  rendererText: "auto",
  rendererTextColor: DEFAULT_TEXT_COLOR,
  rendererTextWeight: "default",
  imageFrameRadius: 6,
  modalBlur: 100,
  modalTint: 100,
  modalTintColor: "default",
  modalTintColorCustom: DEFAULT_MODAL_TINT_COLOR,
  ...DEFAULT_DOCK_LOOK,
  layout: "standard",
  uiStyle: "standard",
  glassPanels: "menus",
  navigationLayout: "exam-slider",
  // Marks preferences saved since Exam slider became the Navigation layout
  // default.
  navigationSliderDefault: true,
  navigationPicture: "large",
  ringColors: { memory: null, graphics: null, network: null },
  scrollbars: "always",
  panelHeadlines: "accent",
  logo: "solid",
};

// What Appearance starts from and resets to: the default setup's theme
// (defaultSetup.json, an Export), with the built-in choice for anything it
// doesn't name.
const DEFAULT_PREFERENCES = { ...BUILT_IN_PREFERENCES, ...DEFAULT_THEME };

/** The floating bars' look that Settings > Panels goes back to. */
export const defaultDockLook = () => dockLookOf(DEFAULT_PREFERENCES);

function isViewportBackground(value) {
  return VIEWPORT_BACKGROUNDS.some(({ id }) => id === value);
}

/** The stored choice when it is one of `options`, else `fallback`. */
function readChoice(options, value, fallback) {
  return options.some(({ id }) => id === value) ? value : fallback;
}

// The three text prefs of one piece ("navigation" or "renderer"):
// <prefix>Text, <prefix>TextColor and <prefix>TextWeight.
function readTextPreferences(parsed, prefix) {
  const choiceKey = `${prefix}Text`;
  const colorKey = `${prefix}TextColor`;
  const weightKey = `${prefix}TextWeight`;
  return {
    [choiceKey]: readChoice(
      TEXT_COLORS,
      parsed?.[choiceKey],
      DEFAULT_PREFERENCES[choiceKey],
    ),
    [colorKey]:
      normalizeHexColor(parsed?.[colorKey]) ?? DEFAULT_PREFERENCES[colorKey],
    [weightKey]: readChoice(
      TEXT_WEIGHTS,
      parsed?.[weightKey],
      DEFAULT_PREFERENCES[weightKey],
    ),
  };
}

function readTintStrength(value) {
  const { min, max } = PANEL_TINT_STRENGTH;
  return Number.isInteger(value) && value >= min && value <= max
    ? value
    : PANEL_TINT_STRENGTH.default;
}

function readPanelTint(parsed, id) {
  const keys = panelTintKeys(id);
  return {
    [keys.color]: readChoice(
      PANEL_TINTS,
      parsed?.[keys.color],
      DEFAULT_PREFERENCES[keys.color],
    ),
    [keys.custom]:
      normalizeHexColor(parsed?.[keys.custom]) ??
      DEFAULT_PREFERENCES[keys.custom],
    [keys.strength]: readTintStrength(parsed?.[keys.strength]),
    [keys.items]: readChoice(
      PANEL_TINT_ITEMS,
      parsed?.[keys.items],
      DEFAULT_PREFERENCES[keys.items],
    ),
    // Saved before None was the default, Tinted was kept as if chosen.
    [keys.outline]: parsed?.panelOutlineNoneDefault
      ? readChoice(
          PANEL_TINT_OUTLINES,
          parsed[keys.outline],
          DEFAULT_PREFERENCES[keys.outline],
        )
      : DEFAULT_PREFERENCES[keys.outline],
    [keys.borders]: readChoice(
      PANEL_TINT_BORDERS,
      parsed?.[keys.borders],
      DEFAULT_PREFERENCES[keys.borders],
    ),
    [keys.title]: readChoice(
      PANEL_TINT_TITLES,
      parsed?.[keys.title],
      DEFAULT_PREFERENCES[keys.title],
    ),
    [keys.accents]: readChoice(
      PANEL_TINT_ACCENTS,
      parsed?.[keys.accents],
      DEFAULT_PREFERENCES[keys.accents],
    ),
  };
}

function readPanelTints(parsed) {
  return Object.assign(
    {},
    ...TINTED_PANELS.map(({ id }) => readPanelTint(parsed, id)),
  );
}

function panelTintsChanged(preferences, snapshot) {
  return TINTED_PANELS.some(({ id }) =>
    Object.values(panelTintKeys(id)).some(
      (key) => preferences[key] !== snapshot[key],
    ),
  );
}

// data-<prefix>-text, data-<prefix>-text-weight and --ui-<prefix>-text, read
// by NavigationPanel.css, ViewportLabel.css and ToolsPanel.css.
function applyTextPreferences(root, preferences, prefix) {
  root.dataset[`${prefix}Text`] = preferences[`${prefix}Text`];
  root.dataset[`${prefix}TextWeight`] = preferences[`${prefix}TextWeight`];
  root.style.setProperty(
    `--ui-${prefix}-text`,
    preferences[`${prefix}TextColor`],
  );
}

/**
 * "light" when the area around the image in a pane is light, so what is drawn
 * there for black (the slice scrollbar, a pane's note) can switch to colours
 * that still show.
 */
function viewportTone(choice, customColor, pageBackground) {
  if (choice === "black") return "dark";
  const color = choice === "custom" ? customColor : pageBackground;
  return getContrastRatio(color, "#000000") > getContrastRatio(color, "#ffffff")
    ? "light"
    : "dark";
}

/** A whole percentage from 0 to 100; anything else falls back to full. */
function readBorderOpacity(value) {
  if (!Number.isFinite(value)) return DEFAULT_PREFERENCES.borderOpacity;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** Whole pixels from 1 to VIEWPORT_BORDER_WIDTH_MAX; else `fallback`. */
function readViewportBorderWidth(
  value,
  fallback = DEFAULT_PREFERENCES.viewportBorderWidth,
) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(VIEWPORT_BORDER_WIDTH_MAX, Math.max(1, Math.round(value)));
}

const DARK_INK = "#14161a";
const LIGHT_INK = "#ffffff";

/** The ink, dark or light, with the stronger contrast on a filled color. */
function readableInkOn(color) {
  const dark = getContrastRatio(color, DARK_INK);
  const light = getContrastRatio(color, LIGHT_INK);
  return dark >= light ? DARK_INK : LIGHT_INK;
}

export const IMAGE_FRAME_RADIUS_MAX = 24;

/** Whole pixels from 0 to IMAGE_FRAME_RADIUS_MAX; anything else falls back. */
function readImageFrameRadius(value) {
  if (!Number.isFinite(value)) return DEFAULT_PREFERENCES.imageFrameRadius;
  return Math.min(IMAGE_FRAME_RADIUS_MAX, Math.max(0, Math.round(value)));
}

// How strongly the page blurs behind a dialog, as a percentage of each
// dialog's own blur (Settings 3px, Details 10px, ...). 0 turns blur off.
export const MODAL_BLUR_MAX = 300;
// How dense the colour laid over the page behind a dialog is, as a
// percentage of each dialog's own (Settings 45%, Details 78%), never past
// solid. 0 leaves the page's colours as they are.
export const MODAL_TINT_MAX = 200;

// The colour --ui-modal-tint holds, as CSS; null keeps each dialog's own.
function modalTintValue(choice, customColor) {
  if (choice === "black") return "#000000";
  if (choice === "theme") return "var(--ui-bg)";
  if (choice === "custom") return customColor;
  return null;
}

/** Each ring's stored colour as #rrggbb, or null for the built-in pair. */
function readRingColors(value) {
  return Object.fromEntries(
    MEASURE_RINGS.map(({ id }) => [id, normalizeHexColor(value?.[id]) ?? null]),
  );
}

// --perf-<ring>-a/-b on <html>, over PerfCharts.css's own pairs.
function applyRingColors(root, ringColors) {
  for (const { id } of MEASURE_RINGS) {
    const color = ringColors[id];
    if (color) {
      root.style.setProperty(
        `--perf-${id}-a`,
        `color-mix(in srgb, ${color} 62%, var(--ui-text))`,
      );
      root.style.setProperty(`--perf-${id}-b`, color);
    } else {
      root.style.removeProperty(`--perf-${id}-a`);
      root.style.removeProperty(`--perf-${id}-b`);
    }
  }
}

/** Whole percent from 0 to `max`; anything else falls back to `fallback`. */
function readPercent(value, max, fallback) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(0, Math.round(value)));
}

// The bars that float over the images (lib/dockLook).
function readDockLook(parsed) {
  return {
    dockColor: readChoice(
      DOCK_COLORS,
      parsed?.dockColor,
      DEFAULT_PREFERENCES.dockColor,
    ),
    dockColorCustom:
      normalizeHexColor(parsed?.dockColorCustom) ??
      DEFAULT_PREFERENCES.dockColorCustom,
    ...Object.fromEntries(
      DOCK_SLIDERS.map(({ key, max }) => [
        key,
        readPercent(parsed?.[key], max, DEFAULT_PREFERENCES[key]),
      ]),
    ),
  };
}

/** Selecting a calm preset also restores its intended quiet presentation. */
export function getThemePreferences(themeOrId) {
  const theme =
    typeof themeOrId === "string"
      ? APPEARANCE_THEMES.find(({ id }) => id === themeOrId)
      : themeOrId;
  if (!theme) return {};
  return {
    palette: theme.id,
    ...(theme.preferredMode ? { mode: theme.preferredMode } : {}),
    customColors: {},
    ...(theme.group === "calm"
      ? {
          saturation: "balanced",
          accentColor: "theme",
          brightness: "natural",
          backgroundBrightness: "default",
          contrast: "standard",
          shadows: "off",
          selectedButtons: "subtle",
          motion: "reduced",
        }
      : {}),
  };
}

// The finer choices "Reset to theme" puts back to their defaults.
const THEME_TUNING_KEYS = Object.freeze([
  "font",
  "corners",
  "motion",
  "contrast",
  "saturation",
  "accentColor",
  "brightness",
  "shadows",
  "borders",
  "borderOpacity",
  "selectedButtons",
  "backgroundBrightness",
]);

/**
 * A theme with its own colors and the finer choices (font, corners, accent,
 * borders, ...) at their defaults: what Appearance's "Reset to theme" applies.
 */
export function getThemeResetPreferences(themeOrId) {
  return {
    ...Object.fromEntries(
      THEME_TUNING_KEYS.map((key) => [key, DEFAULT_PREFERENCES[key]]),
    ),
    customColors: {},
    ...getThemePreferences(themeOrId),
  };
}

export function getAppearanceColors(appearance) {
  const theme =
    APPEARANCE_THEMES.find(({ id }) => id === appearance.palette) ??
    APPEARANCE_THEMES.find(({ id }) => id === "graphite");
  return resolveAppearanceColors(appearance, theme).colors;
}

function readPreferences(value) {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    return {
      mode: APPEARANCE_MODES.includes(parsed?.mode)
        ? parsed.mode
        : DEFAULT_PREFERENCES.mode,
      palette: APPEARANCE_PALETTES.includes(parsed?.palette)
        ? parsed.palette
        : DEFAULT_PREFERENCES.palette,
      size: INTERFACE_SIZES.some(({ id }) => id === parsed?.size)
        ? parsed.size
        : DEFAULT_PREFERENCES.size,
      contrast: APPEARANCE_CONTRASTS.some(({ id }) => id === parsed?.contrast)
        ? parsed.contrast
        : DEFAULT_PREFERENCES.contrast,
      saturation: ACCENT_SATURATIONS.some(({ id }) => id === parsed?.saturation)
        ? parsed.saturation
        : DEFAULT_PREFERENCES.saturation,
      accentColor: ACCENT_COLORS.some(({ id }) => id === parsed?.accentColor)
        ? parsed.accentColor
        : DEFAULT_PREFERENCES.accentColor,
      brightness: ACCENT_BRIGHTNESSES.some(
        ({ id }) => id === parsed?.brightness,
      )
        ? parsed.brightness
        : DEFAULT_PREFERENCES.brightness,
      shadows: APPEARANCE_SHADOWS.some(({ id }) => id === parsed?.shadows)
        ? parsed.shadows
        : DEFAULT_PREFERENCES.shadows,
      borders: APPEARANCE_BORDERS.some(({ id }) => id === parsed?.borders)
        ? parsed.borders
        : DEFAULT_PREFERENCES.borders,
      borderOpacity: readBorderOpacity(parsed?.borderOpacity),
      selectedButtons: SELECTED_BUTTON_STYLES.some(
        ({ id }) => id === parsed?.selectedButtons,
      )
        ? parsed.selectedButtons
        : DEFAULT_PREFERENCES.selectedButtons,
      backgroundBrightness: BACKGROUND_BRIGHTNESSES.some(
        ({ id }) => id === parsed?.backgroundBrightness,
      )
        ? parsed.backgroundBrightness
        : DEFAULT_PREFERENCES.backgroundBrightness,
      customColors: sanitizeCustomColors(parsed?.customColors),
      font: APPEARANCE_FONTS.some(({ id }) => id === parsed?.font)
        ? parsed.font
        : DEFAULT_PREFERENCES.font,
      corners: APPEARANCE_CORNERS.some(({ id }) => id === parsed?.corners)
        ? parsed.corners
        : DEFAULT_PREFERENCES.corners,
      motion: APPEARANCE_MOTIONS.some(({ id }) => id === parsed?.motion)
        ? parsed.motion
        : DEFAULT_PREFERENCES.motion,
      viewportBackground: isViewportBackground(parsed?.viewportBackground)
        ? parsed.viewportBackground
        : DEFAULT_PREFERENCES.viewportBackground,
      viewportBackgroundColor:
        normalizeHexColor(parsed?.viewportBackgroundColor) ??
        DEFAULT_PREFERENCES.viewportBackgroundColor,
      viewport3dBackground: isViewportBackground(parsed?.viewport3dBackground)
        ? parsed.viewport3dBackground
        : DEFAULT_PREFERENCES.viewport3dBackground,
      viewport3dBackgroundColor:
        normalizeHexColor(parsed?.viewport3dBackgroundColor) ??
        DEFAULT_PREFERENCES.viewport3dBackgroundColor,
      viewportBorder: readChoice(
        VIEWPORT_BORDERS,
        parsed?.viewportBorder,
        DEFAULT_PREFERENCES.viewportBorder,
      ),
      viewportBorderColor:
        normalizeHexColor(parsed?.viewportBorderColor) ??
        DEFAULT_PREFERENCES.viewportBorderColor,
      // One setting used to colour both outlines, so preferences stored before
      // the container had its own keep their look: it starts from the panes'.
      viewerBorder: readChoice(
        VIEWPORT_BORDERS,
        parsed?.viewerBorder ?? parsed?.viewportBorder,
        DEFAULT_PREFERENCES.viewerBorder,
      ),
      viewerBorderColor:
        normalizeHexColor(
          parsed?.viewerBorderColor ?? parsed?.viewportBorderColor,
        ) ?? DEFAULT_PREFERENCES.viewerBorderColor,
      viewportBorderWidth: readViewportBorderWidth(parsed?.viewportBorderWidth),
      viewerBorderWidth: readViewportBorderWidth(parsed?.viewerBorderWidth),
      viewportHighlight: readChoice(
        VIEWPORT_HIGHLIGHTS,
        parsed?.viewportHighlight,
        DEFAULT_PREFERENCES.viewportHighlight,
      ),
      viewportHighlightColor:
        normalizeHexColor(parsed?.viewportHighlightColor) ??
        DEFAULT_PREFERENCES.viewportHighlightColor,
      // The pane in use used to take the panes' thickness, so preferences
      // stored before it had its own keep their look.
      viewportHighlightWidth: readViewportBorderWidth(
        parsed?.viewportHighlightWidth ?? parsed?.viewportBorderWidth,
      ),
      imageFrameOutline: readChoice(
        IMAGE_FRAME_OUTLINES,
        parsed?.imageFrameOutline,
        DEFAULT_PREFERENCES.imageFrameOutline,
      ),
      imageFrameOutlineColor:
        normalizeHexColor(parsed?.imageFrameOutlineColor) ??
        DEFAULT_PREFERENCES.imageFrameOutlineColor,
      imageFrameOutlineWidth: readViewportBorderWidth(
        parsed?.imageFrameOutlineWidth,
        DEFAULT_PREFERENCES.imageFrameOutlineWidth,
      ),
      viewportFrame: readChoice(
        VIEWPORT_FRAMES,
        parsed?.viewportFrame,
        DEFAULT_PREFERENCES.viewportFrame,
      ),
      viewportFrameColor:
        normalizeHexColor(parsed?.viewportFrameColor) ??
        DEFAULT_PREFERENCES.viewportFrameColor,
      navigationColor: readChoice(
        NAVIGATION_COLORS,
        parsed?.navigationColor,
        DEFAULT_PREFERENCES.navigationColor,
      ),
      navigationColorCustom:
        normalizeHexColor(parsed?.navigationColorCustom) ??
        DEFAULT_PREFERENCES.navigationColorCustom,
      ...readPanelTints(parsed),
      panelOutlineNoneDefault: true,
      // Preferences saved before Plain was the default go back to Plain once;
      // a choice made since is kept. After readPanelTints, so this one wins.
      infoPanelColor: parsed?.infoPanelPlainDefault
        ? readChoice(
            INFO_PANEL_COLORS,
            parsed.infoPanelColor,
            DEFAULT_PREFERENCES.infoPanelColor,
          )
        : DEFAULT_PREFERENCES.infoPanelColor,
      infoPanelPlainDefault: true,
      infoPanelColorCustom:
        normalizeHexColor(parsed?.infoPanelColorCustom) ??
        DEFAULT_PREFERENCES.infoPanelColorCustom,
      paneRendererTag: readChoice(
        PANE_RENDERER_TAGS,
        parsed?.paneRendererTag,
        DEFAULT_PREFERENCES.paneRendererTag,
      ),
      paneRendererTagColor:
        normalizeHexColor(parsed?.paneRendererTagColor) ??
        DEFAULT_PREFERENCES.paneRendererTagColor,
      ...readTextPreferences(parsed, "navigation"),
      ...readTextPreferences(parsed, "renderer"),
      imageFrameRadius: readImageFrameRadius(parsed?.imageFrameRadius),
      modalBlur: readPercent(
        parsed?.modalBlur,
        MODAL_BLUR_MAX,
        DEFAULT_PREFERENCES.modalBlur,
      ),
      modalTint: readPercent(
        parsed?.modalTint,
        MODAL_TINT_MAX,
        DEFAULT_PREFERENCES.modalTint,
      ),
      modalTintColor: readChoice(
        MODAL_TINT_COLORS,
        parsed?.modalTintColor,
        DEFAULT_PREFERENCES.modalTintColor,
      ),
      modalTintColorCustom:
        normalizeHexColor(parsed?.modalTintColorCustom) ??
        DEFAULT_PREFERENCES.modalTintColorCustom,
      ...readDockLook(parsed),
      layout: INTERFACE_LAYOUTS.some(({ id }) => id === parsed?.layout)
        ? parsed.layout
        : DEFAULT_PREFERENCES.layout,
      uiStyle: readChoice(
        INTERFACE_STYLES,
        parsed?.uiStyle,
        DEFAULT_PREFERENCES.uiStyle,
      ),
      glassPanels: readChoice(
        GLASS_PANEL_PLACES,
        parsed?.glassPanels,
        DEFAULT_PREFERENCES.glassPanels,
      ),
      // Preferences saved before Exam slider was the default go to it once;
      // a choice made since is kept.
      navigationLayout: parsed?.navigationSliderDefault
        ? readChoice(
            NAVIGATION_LAYOUTS,
            parsed.navigationLayout,
            DEFAULT_PREFERENCES.navigationLayout,
          )
        : DEFAULT_PREFERENCES.navigationLayout,
      navigationSliderDefault: true,
      navigationPicture: readChoice(
        NAVIGATION_PICTURES,
        parsed?.navigationPicture,
        DEFAULT_PREFERENCES.navigationPicture,
      ),
      ringColors: readRingColors(parsed?.ringColors),
      scrollbars: readChoice(
        SCROLLBAR_VISIBILITIES,
        parsed?.scrollbars,
        DEFAULT_PREFERENCES.scrollbars,
      ),
      panelHeadlines: readChoice(
        PANEL_HEADLINE_COLORS,
        parsed?.panelHeadlines,
        DEFAULT_PREFERENCES.panelHeadlines,
      ),
      logo: readChoice(LOGO_STYLES, parsed?.logo, DEFAULT_PREFERENCES.logo),
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

/**
 * The factory keeps browser listeners testable and lets initialization happen
 * before React paints, without storing UI preferences in exam state.
 */
export function createAppearanceStore({
  targetWindow = typeof window === "undefined" ? undefined : window,
  root = typeof document === "undefined" ? undefined : document.documentElement,
} = {}) {
  let snapshot = { ...DEFAULT_PREFERENCES, resolvedTheme: "light" };
  let initialized = false;
  let mediaQuery;
  const listeners = new Set();

  function update(preferences) {
    const resolvedTheme =
      preferences.mode === "system"
        ? mediaQuery?.matches
          ? "dark"
          : "light"
        : preferences.mode;
    const changed =
      preferences.mode !== snapshot.mode ||
      preferences.palette !== snapshot.palette ||
      preferences.size !== snapshot.size ||
      preferences.contrast !== snapshot.contrast ||
      preferences.saturation !== snapshot.saturation ||
      preferences.accentColor !== snapshot.accentColor ||
      preferences.brightness !== snapshot.brightness ||
      preferences.shadows !== snapshot.shadows ||
      preferences.borders !== snapshot.borders ||
      preferences.borderOpacity !== snapshot.borderOpacity ||
      preferences.selectedButtons !== snapshot.selectedButtons ||
      preferences.backgroundBrightness !== snapshot.backgroundBrightness ||
      preferences.font !== snapshot.font ||
      preferences.corners !== snapshot.corners ||
      preferences.motion !== snapshot.motion ||
      preferences.viewportBackground !== snapshot.viewportBackground ||
      preferences.viewportBackgroundColor !==
        snapshot.viewportBackgroundColor ||
      preferences.viewport3dBackground !== snapshot.viewport3dBackground ||
      preferences.viewport3dBackgroundColor !==
        snapshot.viewport3dBackgroundColor ||
      preferences.viewportBorder !== snapshot.viewportBorder ||
      preferences.viewportBorderColor !== snapshot.viewportBorderColor ||
      preferences.viewerBorder !== snapshot.viewerBorder ||
      preferences.viewportBorderWidth !== snapshot.viewportBorderWidth ||
      preferences.viewerBorderWidth !== snapshot.viewerBorderWidth ||
      preferences.viewportHighlight !== snapshot.viewportHighlight ||
      preferences.viewportHighlightColor !== snapshot.viewportHighlightColor ||
      preferences.viewportHighlightWidth !== snapshot.viewportHighlightWidth ||
      preferences.imageFrameOutline !== snapshot.imageFrameOutline ||
      preferences.imageFrameOutlineColor !== snapshot.imageFrameOutlineColor ||
      preferences.imageFrameOutlineWidth !== snapshot.imageFrameOutlineWidth ||
      preferences.viewerBorderColor !== snapshot.viewerBorderColor ||
      preferences.viewportFrame !== snapshot.viewportFrame ||
      preferences.viewportFrameColor !== snapshot.viewportFrameColor ||
      preferences.navigationColor !== snapshot.navigationColor ||
      preferences.navigationColorCustom !== snapshot.navigationColorCustom ||
      preferences.infoPanelColor !== snapshot.infoPanelColor ||
      preferences.infoPanelColorCustom !== snapshot.infoPanelColorCustom ||
      panelTintsChanged(preferences, snapshot) ||
      preferences.paneRendererTag !== snapshot.paneRendererTag ||
      preferences.paneRendererTagColor !== snapshot.paneRendererTagColor ||
      preferences.navigationText !== snapshot.navigationText ||
      preferences.navigationTextColor !== snapshot.navigationTextColor ||
      preferences.navigationTextWeight !== snapshot.navigationTextWeight ||
      preferences.rendererText !== snapshot.rendererText ||
      preferences.rendererTextColor !== snapshot.rendererTextColor ||
      preferences.rendererTextWeight !== snapshot.rendererTextWeight ||
      preferences.imageFrameRadius !== snapshot.imageFrameRadius ||
      preferences.modalBlur !== snapshot.modalBlur ||
      preferences.modalTint !== snapshot.modalTint ||
      preferences.modalTintColor !== snapshot.modalTintColor ||
      preferences.modalTintColorCustom !== snapshot.modalTintColorCustom ||
      dockLookChanged(preferences, snapshot) ||
      preferences.layout !== snapshot.layout ||
      preferences.uiStyle !== snapshot.uiStyle ||
      preferences.glassPanels !== snapshot.glassPanels ||
      preferences.navigationLayout !== snapshot.navigationLayout ||
      preferences.navigationPicture !== snapshot.navigationPicture ||
      JSON.stringify(preferences.ringColors) !==
        JSON.stringify(snapshot.ringColors) ||
      preferences.scrollbars !== snapshot.scrollbars ||
      preferences.panelHeadlines !== snapshot.panelHeadlines ||
      preferences.logo !== snapshot.logo ||
      JSON.stringify(preferences.customColors) !==
        JSON.stringify(snapshot.customColors) ||
      resolvedTheme !== snapshot.resolvedTheme;

    if (root) {
      root.dataset.theme = resolvedTheme;
      root.dataset.themeMode = preferences.mode;
      root.dataset.palette = preferences.palette;
      root.dataset.uiSize = preferences.size;
      root.dataset.contrast = preferences.contrast;
      root.dataset.saturation = preferences.saturation;
      root.dataset.accentColor = preferences.accentColor;
      root.dataset.brightness = preferences.brightness;
      root.dataset.shadows = preferences.shadows;
      root.dataset.borders = preferences.borders;
      root.style.setProperty(
        "--ui-border-opacity",
        `${preferences.borderOpacity}%`,
      );
      root.dataset.selectedButtons = preferences.selectedButtons;
      root.dataset.backgroundBrightness = preferences.backgroundBrightness;
      root.dataset.font = preferences.font;
      root.dataset.corners = preferences.corners;
      root.dataset.motion = preferences.motion;
      root.dataset.viewportBackground = preferences.viewportBackground;
      root.dataset.viewport3dBackground = preferences.viewport3dBackground;
      // index.css reads these when the choice is "custom".
      root.style.setProperty(
        "--ui-viewport-custom-bg",
        preferences.viewportBackgroundColor,
      );
      root.style.setProperty(
        "--ui-viewport-3d-custom-bg",
        preferences.viewport3dBackgroundColor,
      );
      root.dataset.viewportBorder = preferences.viewportBorder;
      root.dataset.viewerBorder = preferences.viewerBorder;
      root.dataset.viewportHighlight = preferences.viewportHighlight;
      root.dataset.imageFrameOutline = preferences.imageFrameOutline;
      root.dataset.viewportFrame = preferences.viewportFrame;
      root.style.setProperty(
        "--ui-viewport-border-custom",
        preferences.viewportBorderColor,
      );
      root.style.setProperty(
        "--ui-viewer-border-custom",
        preferences.viewerBorderColor,
      );
      root.style.setProperty(
        "--ui-viewport-border-width",
        `${preferences.viewportBorderWidth}px`,
      );
      root.style.setProperty(
        "--ui-viewer-border-width",
        `${preferences.viewerBorderWidth}px`,
      );
      root.style.setProperty(
        "--ui-viewport-highlight-custom",
        preferences.viewportHighlightColor,
      );
      // With no outline of its own, the pane in use keeps the panes' thickness.
      const highlightWidth =
        preferences.viewportHighlight === "none"
          ? preferences.viewportBorderWidth
          : preferences.viewportHighlightWidth;
      root.style.setProperty(
        "--ui-viewport-active-border-width",
        `${highlightWidth}px`,
      );
      root.style.setProperty(
        "--ui-image-frame-outline-custom",
        preferences.imageFrameOutlineColor,
      );
      root.style.setProperty(
        "--ui-image-frame-outline-width",
        `${preferences.imageFrameOutlineWidth}px`,
      );
      root.style.setProperty(
        "--ui-viewport-frame-custom",
        preferences.viewportFrameColor,
      );
      root.style.setProperty(
        "--ui-viewport-frame-custom-ink",
        readableInkOn(preferences.viewportFrameColor),
      );
      root.dataset.navigationColor = preferences.navigationColor;
      root.style.setProperty(
        "--ui-navigation-custom",
        preferences.navigationColorCustom,
      );
      root.style.setProperty(
        "--ui-navigation-custom-ink",
        readableInkOn(preferences.navigationColorCustom),
      );
      // Panel tints are drawn by each panel's frame (lib/panelTint).
      root.dataset.paneRendererTag = preferences.paneRendererTag;
      root.style.setProperty(
        "--ui-pane-renderer-tag-custom",
        preferences.paneRendererTagColor,
      );
      root.style.setProperty(
        "--ui-pane-renderer-tag-custom-ink",
        readableInkOn(preferences.paneRendererTagColor),
      );
      applyTextPreferences(root, preferences, "navigation");
      applyTextPreferences(root, preferences, "renderer");
      // The frame around the image in 2D panes (VolumeViewport.css).
      root.style.setProperty(
        "--ui-image-frame-radius",
        `${preferences.imageFrameRadius}px`,
      );
      // Multiply the blur and colour behind every dialog (SettingsDialog.css
      // etc.).
      root.style.setProperty(
        "--ui-modal-blur-scale",
        `${preferences.modalBlur / 100}`,
      );
      root.style.setProperty(
        "--ui-modal-tint-scale",
        `${preferences.modalTint / 100}`,
      );
      const modalTint = modalTintValue(
        preferences.modalTintColor,
        preferences.modalTintColorCustom,
      );
      if (modalTint) root.style.setProperty("--ui-modal-tint", modalTint);
      else root.style.removeProperty("--ui-modal-tint");
      applyDockLook(root, preferences);
      root.dataset.uiLayout = preferences.layout;
      // glassStyle.css draws the Glass look from these two.
      root.dataset.uiStyle = preferences.uiStyle;
      root.dataset.glassPanels = preferences.glassPanels;
      root.dataset.navigationLayout = preferences.navigationLayout;
      applyRingColors(root, preferences.ringColors);
      root.dataset.scrollbars = preferences.scrollbars;
      root.dataset.panelHeadlines = preferences.panelHeadlines;
      root.dataset.logo = preferences.logo;
      applyLogoFavicon(preferences.logo);
      const theme = APPEARANCE_THEMES.find(
        ({ id }) => id === preferences.palette,
      );
      const { colors: effective, accents: colors } = resolveAppearanceColors(
        { ...preferences, resolvedTheme },
        theme,
      );
      // Remove unselected overrides before restoring normal CSS palette tokens.
      for (const { id, token } of CUSTOM_COLOR_FIELDS) {
        if (preferences.customColors[id]) {
          root.style.setProperty(token, effective[id]);
        } else {
          root.style.removeProperty(token);
        }
      }
      root.dataset.viewportTone = viewportTone(
        preferences.viewportBackground,
        preferences.viewportBackgroundColor,
        effective.background,
      );
      // The same for the Native renderer's 3D pane, which has its own colour.
      root.dataset.viewport3dTone = viewportTone(
        preferences.viewport3dBackground,
        preferences.viewport3dBackgroundColor,
        effective.background,
      );
      const background = getBackgroundBrightness(
        resolvedTheme,
        preferences.backgroundBrightness,
      );
      root.style.setProperty("--ui-background-tint", background.target);
      root.style.setProperty(
        "--ui-background-mix",
        `${background.strength * 100}%`,
      );
      root.style.setProperty("--ui-accent", colors.accent);
      root.style.setProperty("--ui-accent-hover", colors.hover);
      root.style.setProperty("--ui-secondary", colors.secondary);
      root.style.setProperty("--ui-on-accent", colors.onAccent);
      root.style.setProperty("--ui-accent-ink", colors.ink);
      root.style.setProperty("--ui-secondary-ink", colors.secondaryInk);
      for (const [name, color] of Object.entries(colors.status)) {
        root.style.setProperty(`--ui-${name}`, color.color);
        root.style.setProperty(`--ui-${name}-ink`, color.ink);
        root.style.setProperty(`--ui-on-${name}`, color.onColor);
      }
      root.classList.toggle("dark", resolvedTheme === "dark");
    }
    if (!changed) return;
    snapshot = { ...preferences, resolvedTheme };
    listeners.forEach((listener) => listener());
  }

  function onSystemThemeChange() {
    if (snapshot.mode === "system") update(snapshot);
  }

  function onStorageChange(event) {
    if (event.key === APPEARANCE_STORAGE_KEY || event.key === null) {
      update(readPreferences(event.newValue));
    }
  }

  function initialize() {
    if (initialized) return;
    initialized = true;
    try {
      mediaQuery = targetWindow?.matchMedia?.("(prefers-color-scheme: dark)");
    } catch {
      // A restricted embedding can omit matchMedia; light remains usable.
    }
    let preferences;
    try {
      preferences = readPreferences(
        targetWindow?.localStorage.getItem(APPEARANCE_STORAGE_KEY),
      );
    } catch {
      preferences = { ...DEFAULT_PREFERENCES };
    }
    update(preferences);
    if (mediaQuery?.addEventListener) {
      mediaQuery.addEventListener("change", onSystemThemeChange);
    } else {
      mediaQuery?.addListener?.(onSystemThemeChange);
    }
    targetWindow?.addEventListener("storage", onStorageChange);
  }

  function setAppearance(patch) {
    initialize();
    const preferences = readPreferences({ ...snapshot, ...patch });
    update(preferences);
    try {
      targetWindow?.localStorage.setItem(
        APPEARANCE_STORAGE_KEY,
        JSON.stringify(preferences),
      );
    } catch {
      // Preferences still work for this tab when browser storage is blocked.
    }
  }

  // Back to Mirabelle's default setup's theme (defaultSetup.json), with the
  // built-in values for any choice it doesn't name.
  function resetAppearance() {
    setAppearance(DEFAULT_PREFERENCES);
  }

  function subscribe(listener) {
    initialize();
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function destroy() {
    if (mediaQuery?.removeEventListener) {
      mediaQuery.removeEventListener("change", onSystemThemeChange);
    } else {
      mediaQuery?.removeListener?.(onSystemThemeChange);
    }
    targetWindow?.removeEventListener("storage", onStorageChange);
    listeners.clear();
    initialized = false;
  }

  return {
    initialize,
    setAppearance,
    resetAppearance,
    subscribe,
    getSnapshot: () => snapshot,
    destroy,
  };
}

const appearanceStore = createAppearanceStore();
export const initializeAppearance = appearanceStore.initialize;
export const setAppearance = appearanceStore.setAppearance;
export const resetAppearance = appearanceStore.resetAppearance;
export const subscribeAppearance = appearanceStore.subscribe;
export const getAppearance = appearanceStore.getSnapshot;

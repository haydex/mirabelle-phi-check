/**
 * The title bar's buttons that a curator can place, and the tools the left
 * rail can carry: their names and defaults, with no React, so the settings
 * catalog can read them (features/settings/settingsCatalog.js).
 *
 * Each title-bar button sits in the bar, in one of the bar's two menus, or
 * nowhere (Settings > Title bar and rail). A button out of sight stays on the
 * page, hidden, so its key still works and what it opens still opens
 * (TitleBarButtons.jsx).
 */

export const PLACES = Object.freeze({
  BAR: "bar",
  MENU: "menu",
  HIDDEN: "hidden",
});

/** The bar's two menus, in the order they sit in. */
export const MENUS = Object.freeze({
  view: Object.freeze({
    label: "View",
    icon: "space_dashboard",
    tip: "View: panels, viewports, Full screen and Safe Screenshot",
  }),
  more: Object.freeze({
    label: "More",
    icon: "more_horiz",
    tip: "More: favorite, share, production, shortcuts, settings, appearance and account",
  }),
});

/**
 * In the order they sit in, in the bar or in their menu. `canHide: false`:
 * Settings is where a hidden button comes back from, so it never goes.
 * `place` is where a button starts, when that isn't its menu.
 */
export const TITLE_BAR_ITEMS = Object.freeze(
  [
    {
      id: "sides",
      menu: "view",
      label: "Panels",
      hint: "Folds the left or right panels, or hides any side.",
    },
    {
      id: "viewports",
      menu: "view",
      label: "Viewports",
      hint: "Which panes show, and how they're laid out.",
    },
    {
      id: "fullScreen",
      menu: "view",
      label: "Full screen",
      hint: "The images take the whole screen; its styles and Reload.",
    },
    {
      id: "safeScreenshot",
      menu: "view",
      label: "Safe Screenshot",
      hint: "A picture of the page with its PHI hidden.",
    },
    {
      id: "favorite",
      menu: "more",
      label: "Favorite",
      hint: "Stars the exam on screen, for the Favorites lists.",
      place: PLACES.BAR,
    },
    {
      id: "share",
      menu: "more",
      label: "Share link",
      hint: "Copies a link to what is on screen.",
    },
    {
      id: "production",
      menu: "more",
      label: "Open in production",
      hint: "The same exam in production Mirabelle.",
    },
    {
      id: "shortcuts",
      menu: "more",
      label: "Keyboard shortcuts",
      hint: "The list of keys. The ? key opens it too.",
    },
    {
      id: "settings",
      menu: "more",
      label: "Settings",
      hint: "This dialog. It can't be hidden.",
      canHide: false,
    },
    {
      id: "appearance",
      menu: "more",
      label: "Appearance",
      hint: "Theme, colours and sizes.",
    },
    {
      id: "account",
      menu: "more",
      label: "Account",
      hint: "Who is signed in to Posda, and signing out.",
    },
  ].map((item) => Object.freeze(item)),
);

export const placeSettingId = (itemId) =>
  `titleBar${itemId[0].toUpperCase()}${itemId.slice(1)}`;

/**
 * The left rail's mouse tools: each runs the Tools panel's own shortcut
 * (`shortcut`), so the rail does exactly what that panel's button does, and
 * shows only where that button is live. `button` and `value` say which
 * mouse button's option (features/optionSlice) holds it when it is chosen.
 * `short` is the word under its icon.
 */
export const RAIL_TOOLS = Object.freeze(
  [
    {
      id: "window",
      shortcut: "tool.window",
      name: "Window Level",
      short: "Window",
      icon: "exposure",
      button: "leftClick",
      value: "window_level",
    },
    {
      id: "crosshair",
      shortcut: "tool.crosshair",
      name: "Crosshairs",
      short: "Cross",
      icon: "point_scan",
      button: "leftClick",
      value: "crosshairs",
    },
    {
      id: "select",
      shortcut: "tool.select",
      name: "Selection",
      short: "Select",
      icon: "gesture_select",
      button: "leftClick",
      value: "selection",
    },
    {
      id: "zoom",
      shortcut: "tool.zoom",
      name: "Zoom",
      short: "Zoom",
      icon: "search",
      button: "rightClick",
      value: "zoom",
    },
    {
      id: "pan",
      shortcut: "tool.pan",
      name: "Pan",
      short: "Pan",
      icon: "pan_tool",
      button: "rightClick",
      value: "pan",
    },
  ].map((tool) => Object.freeze(tool)),
);

export const railToolSettingId = (toolId) =>
  `railTool${toolId[0].toUpperCase()}${toolId.slice(1)}`;

/**
 * The left rail's view buttons, under its mouse tools. Each runs the page's
 * own shortcut, so it does what the key and the Tools panel's button do, and
 * it is on the rail only where the page offers that.
 *
 * - `shortcut`: one press runs it.
 * - `views`: the button steps through the page's views instead, and shows
 *   the one that is on (`value` is its name in features/optionSlice's
 *   `view`).
 * - `option`: the display option that is true while what the button shows
 *   or hides is on screen, and `group` the tools group (presentationSlice's
 *   toolsConfig) a page has when it can show it at all. Without it on the
 *   exam the button stays, dimmed, so the rail keeps its height.
 */
export const RAIL_ACTIONS = Object.freeze(
  [
    {
      id: "reset",
      name: "Reset cameras",
      short: "Reset",
      icon: "center_focus_strong",
      shortcut: "view.resetCameras",
      hint: "Puts zoom, pan, slices and the 3D rotation back.",
    },
    {
      id: "expand",
      name: "Expand or restore the pane",
      short: "Expand",
      icon: "open_in_full",
      shortcut: "view.expand",
      hint: "Gives the pane under the pointer, or the active one, the whole viewer, and takes it back.",
    },
    {
      id: "view",
      name: "View",
      short: "View",
      icon: "deployed_code",
      hint: "Shows which view is on (Volume, MIP, MinIP, Stack or Tomo), and each press goes to the next one the page has.",
      views: [
        {
          shortcut: "view.volume",
          value: "volume",
          name: "Volume",
          short: "Volume",
          icon: "deployed_code",
        },
        {
          shortcut: "view.mip",
          value: "projection",
          name: "MIP",
          short: "MIP",
          icon: "light_mode",
        },
        {
          shortcut: "view.minip",
          value: "min_projection",
          name: "MinIP",
          short: "MinIP",
          icon: "dark_mode",
        },
        {
          shortcut: "view.stack",
          value: "stack",
          name: "Stack",
          short: "Stack",
          icon: "stacks",
        },
        {
          shortcut: "view.tomo",
          value: "tomo",
          name: "Tomo",
          short: "Tomo",
          icon: "layers",
        },
      ],
    },
    {
      id: "selection",
      name: "Selection",
      short: "Box",
      icon: "visibility",
      iconOff: "visibility_off",
      shortcut: "mask.toggleSelection",
      option: "maskVisible",
      group: "maskToolGroup",
      hint: "Shows or hides the selection box on the images.",
    },
    {
      id: "previousMask",
      name: "Previous mask",
      short: "Before",
      icon: "visibility",
      iconOff: "visibility_off",
      shortcut: "mask.toggleSubmitted",
      option: "prevMaskVisible",
      group: "prevMaskToolGroup",
      hint: "Shows or hides the mask the exam already has.",
    },
  ].map((action) => Object.freeze(action)),
);

/** Whether a side's rail stays shown (features/focus-mode/railAutoHide). */
export const railPinSettingId = (side) =>
  `railPin${side[0].toUpperCase()}${side.slice(1)}`;

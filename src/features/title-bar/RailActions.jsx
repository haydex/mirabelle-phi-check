/**
 * The view buttons on the left rail, under its mouse tools: Reset cameras,
 * Expand, the view that is on, and what shows or hides the selection and the
 * previous mask (barItems' RAIL_ACTIONS).
 *
 * Like the mouse tools, each press runs the page's own shortcut, so the rail
 * does exactly what the key does, and a button is here only on a page that
 * offers it. Each one says where things stand: the View button carries the
 * name and icon of the view that is on, and the two eyes are filled while
 * what they show is on the images. Settings > Title bar and rail turns each
 * one off.
 */
import React, { useSyncExternalStore } from "react";
import { useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import { settingValue, useSettings } from "@/features/settings/settingsStore";
import { shortcutProps } from "@/features/shortcuts";
import {
  canRunShortcut,
  getShortcutsVersion,
  runShortcut,
  subscribeShortcuts,
} from "@/features/shortcuts/shortcutRegistry";

import { RAIL_ACTIONS, railToolSettingId } from "./barItems";
import { pageOffers } from "./RailTools";

const liveViews = (action) =>
  action.views.filter(({ shortcut }) => canRunShortcut(shortcut));

/** Whether this page has the button at all. */
function isOnPage(action, toolsConfig) {
  // One view is nothing to step through.
  if (action.views) return liveViews(action).length > 1;
  if (action.group) return Boolean(toolsConfig[action.group]?.visible);
  return pageOffers(action.shortcut);
}

function pressButton(action) {
  const live = canRunShortcut(action.shortcut);
  return {
    icon: action.icon,
    word: action.short,
    tip: live ? action.name : `${action.name}: not ready yet`,
    disabled: !live,
    shortcut: action.shortcut,
  };
}

function viewButton(action, view) {
  const views = liveViews(action);
  const at = views.findIndex(({ value }) => value === view);
  const current = views[at] ?? null;
  const next = views[(at + 1) % views.length];
  return {
    icon: current?.icon ?? action.icon,
    word: current?.short ?? action.short,
    tip: current
      ? `View: ${current.name}. Click for ${next.name}`
      : `View: click for ${next.name}`,
    disabled: false,
    shortcut: next.shortcut,
  };
}

function showHideButton(action, shown) {
  const live = canRunShortcut(action.shortcut);
  const on = live && shown;
  const state = shown ? "shown. Click to hide" : "hidden. Click to show";
  return {
    icon: on ? action.icon : action.iconOff,
    word: action.short,
    tip: live ? `${action.name}: ${state}` : `${action.name}: not on this exam`,
    pressed: on,
    disabled: !live,
    shortcut: action.shortcut,
  };
}

function buttonFor(action, options) {
  if (action.views) return viewButton(action, options.view);
  if (action.option) return showHideButton(action, options[action.option]);
  return pressButton(action);
}

function RailAction({ action, button, tipSide }) {
  // The View button runs a different key each press, so it names none.
  const keys = action.views ? {} : shortcutProps(button.shortcut);
  return (
    <button
      type="button"
      className="rail-icon rail-tool"
      data-rail-action={action.id}
      data-tip={button.tip}
      data-tip-side={tipSide}
      aria-label={action.name}
      aria-pressed={button.pressed}
      disabled={button.disabled}
      {...keys}
      onClick={() => runShortcut(button.shortcut)}
    >
      <MaterialIcon icon={button.icon} />
      <span className="rail-tool__word" aria-hidden="true">
        {button.word}
      </span>
    </button>
  );
}

export default function RailActions({ tipSide }) {
  useSettings();
  // Re-read whenever a shortcut starts or stops being live.
  useSyncExternalStore(subscribeShortcuts, getShortcutsVersion);
  const options = useSelector((state) => state.options);
  const toolsConfig = useSelector((state) => state.presentation.toolsConfig);
  const actions = RAIL_ACTIONS.filter(
    (action) =>
      settingValue(railToolSettingId(action.id)) !== false &&
      isOnPage(action, toolsConfig),
  );
  if (actions.length === 0) return null;
  return (
    <div className="rail-tools rail-actions" role="group" aria-label="View">
      {actions.map((action) => (
        <RailAction
          key={action.id}
          action={action}
          button={buttonFor(action, options)}
          tipSide={tipSide}
        />
      ))}
    </div>
  );
}

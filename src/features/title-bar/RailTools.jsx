/**
 * The mouse tools on the left rail, under its panel icons: Window Level,
 * Crosshairs and Selection for the left button, Zoom and Pan for the right.
 *
 * Each press runs the Tools panel's own shortcut, so the rail does exactly
 * what that panel's button does, and a tool is here only while that button
 * is live on the page (a page without Crosshairs has none). The tool each
 * mouse button has now is filled, and under each icon is its name and which
 * button it goes on. Settings > Title bar and rail turns each one off.
 *
 * Window Level and Zoom read out the pane's window and zoom instead of their
 * name (features/readouts), in a ring like the rail's panel icons.
 */
import React, { useSyncExternalStore } from "react";
import { useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import Readout, { tipWithReadout } from "@/features/readouts/Readout";
import { settingValue, useSettings } from "@/features/settings/settingsStore";
import { shortcutProps } from "@/features/shortcuts";
import {
  canRunShortcut,
  getShortcutsVersion,
  runShortcut,
  subscribeShortcuts,
} from "@/features/shortcuts/shortcutRegistry";

import { RAIL_TOOLS, railToolSettingId } from "./barItems";

import "./railTools.css";

const MOUSE_WORDS = { leftClick: "left", rightClick: "right" };

// The page offers a tool when its key is live, or its button is on the page
// but not ready yet (Selection, until the image has loaded). The rail's own
// buttons carry the same shortcut, so they don't count.
export const pageOffers = (shortcut) =>
  canRunShortcut(shortcut) ||
  Boolean(
    document.querySelector(`[data-shortcut="${shortcut}"]:not(.rail-tool)`),
  );

function toolTip(label, live, readout) {
  if (!live) return `${label}: not ready yet`;
  return tipWithReadout(label, readout);
}

function RailTool({ tool, chosen, tipSide, readout }) {
  const live = canRunShortcut(tool.shortcut);
  const label = `${tool.name} on the ${MOUSE_WORDS[tool.button]} mouse button`;
  return (
    <button
      type="button"
      className={`rail-icon rail-tool${readout ? " has-readout" : ""}`}
      data-tip={toolTip(label, live, readout)}
      data-tip-side={tipSide}
      data-mouse={MOUSE_WORDS[tool.button]}
      aria-label={label}
      aria-pressed={chosen}
      disabled={!live}
      {...shortcutProps(tool.shortcut)}
      onClick={() => runShortcut(tool.shortcut)}
    >
      {readout ? (
        <Readout icon={tool.icon} readout={readout} />
      ) : (
        <>
          <MaterialIcon icon={tool.icon} />
          <span className="rail-tool__word" aria-hidden="true">
            {tool.short}
          </span>
        </>
      )}
    </button>
  );
}

/**
 * @param {object} props
 * @param {string} props.tipSide
 * @param {Record<string, object | null>} [props.readouts] by tool id
 */
export default function RailTools({ tipSide, readouts = {} }) {
  useSettings();
  // Re-read whenever a shortcut starts or stops being live.
  useSyncExternalStore(subscribeShortcuts, getShortcutsVersion);
  const options = useSelector((state) => state.options);
  const tools = RAIL_TOOLS.filter(
    (tool) =>
      settingValue(railToolSettingId(tool.id)) !== false &&
      pageOffers(tool.shortcut),
  );
  if (tools.length === 0) return null;
  return (
    <div className="rail-tools" role="group" aria-label="Mouse tools">
      {tools.map((tool) => (
        <RailTool
          key={tool.id}
          tool={tool}
          chosen={options[tool.button] === tool.value}
          tipSide={tipSide}
          readout={readouts[tool.id] ?? null}
        />
      ))}
    </div>
  );
}

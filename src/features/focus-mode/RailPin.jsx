/**
 * The pin at the top of a side rail that can hide (railAutoHide.js): filled
 * while the rail is pinned, and a click lets it hide again. It shows with
 * its rail; while the rail waits, the button in the middle of that edge
 * stands for it (EdgeHandles).
 */
import React from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { useSettings } from "@/features/settings/settingsStore";

import { isRailPinned, toggleRailPin } from "./railAutoHide";

const NAMES = { left: "Left rail", right: "Right rail" };

export default function RailPin({ side, tipSide }) {
  useSettings();
  const pinned = isRailPinned(side);
  const tip = pinned
    ? `${NAMES[side]}: pinned. Click to let it hide again`
    : `${NAMES[side]}: click to keep it shown`;
  return (
    <button
      type="button"
      className="rail-icon rail-pin"
      data-rail-pin={side}
      data-tip={tip}
      data-tip-side={tipSide}
      aria-label={`Keep the ${side} rail shown`}
      aria-pressed={pinned}
      onClick={() => toggleRailPin(side)}
    >
      <MaterialIcon icon="keep" className="rail-pin__pin" />
    </button>
  );
}

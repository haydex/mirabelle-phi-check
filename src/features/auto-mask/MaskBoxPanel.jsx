import React, { useSyncExternalStore } from "react";
import { useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import {
  getPhiSnapshot,
  subscribe,
  usePhiSnapshot,
} from "@/features/phi/phiStore";
import { MASK_MODE } from "@/lib/maskViewPrefs";
import { PANEL_ICONS, PANEL_TITLES } from "@/lib/panelLayout";

import MaskBoxSummary from "./MaskBoxSummary";

const hasMaskBoxes = () => Boolean(getPhiSnapshot().maskBoxes);

/**
 * Whether the page has mask boxes to list: in the Multi mode, or with Auto PHI
 * masks on. Single on the Mask page keeps an empty list only to hold the PHI
 * flags' outlines off the image (useAutoMask), so it shows no panel. Reads a
 * yes or no, so a running scan doesn't re-render the caller.
 *
 * @returns {boolean}
 */
export function useMaskBoxPanelShown() {
  const boxes = useSyncExternalStore(subscribe, hasMaskBoxes);
  const detects = useSelector((state) => state.options.autoMask);
  const multi = useSelector(
    (state) => state.options.maskMode === MASK_MODE.MULTI,
  );
  return boxes && (detects || multi);
}

/**
 * The Masks side panel: the boxes on the exam, and the ones the curator drew.
 * The layout (components/RouteLayout) shows it while useMaskBoxPanelShown says
 * so, in the right column until a curator moves it.
 */
export default function MaskBoxPanel() {
  const snapshot = usePhiSnapshot();
  return (
    <div id="mask-boxes-panel" className="side-panel">
      <h2 id="title">
        <MaterialIcon icon={PANEL_ICONS.masks} />
        {PANEL_TITLES.masks}
      </h2>
      <div className="wrapper">
        <MaskBoxSummary snapshot={snapshot} />
      </div>
    </div>
  );
}

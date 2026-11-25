import { useMemo } from "react";
import { useSelector } from "react-redux";

import useMediaQuery from "@/hooks/useMediaQuery";

import { gridPlacement } from "./paneArrangement";

// The screens VolumeView.css scrolls the panes on, one under another: there
// the panes keep the automatic grid.
const SCROLLING_VIEWER =
  "(max-width: 1100px) and (max-height: 600px), " +
  "(max-width: 600px) and (orientation: portrait)";

/**
 * The curator's arrangement as a CSS grid (see gridPlacement), or null on a
 * screen too small to arrange panes on.
 */
export default function usePanePlacement() {
  const arrangement = useSelector((state) => state.options.paneArrangement);
  const scrolls = useMediaQuery(SCROLLING_VIEWER);
  return useMemo(
    () => (scrolls ? null : gridPlacement(arrangement)),
    [arrangement, scrolls],
  );
}

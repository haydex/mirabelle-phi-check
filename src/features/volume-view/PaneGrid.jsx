/**
 * The grid a volume exam's four panes sit in, wherever the curator has put
 * them. Shared by the two views that fill it: VolumeView (Cornerstone's
 * panes) and native-view/NativeVolumeView (Mirabelle's own).
 */
import React, { useLayoutEffect, useRef } from "react";
import { useSelector } from "react-redux";
import { useMatches } from "react-router-dom";

import { examStartArrangement } from "@/features/settings/settingsStore";

import PaneDividers from "./PaneDividers";
import { sameArrangement } from "./paneArrangement";
import usePaneArrangement from "./usePaneArrangement";
import usePanePlacement from "./usePanePlacement";
import {
  closeExamLayout,
  examKeyFrom,
  hiddenPaneIds,
  openExamLayout,
} from "./viewportPanes";

import "./VolumeView.css";

/** An arrangement's grid as the custom properties VolumeView.css reads. */
function gridProperties({ columns, rows, areas }) {
  const properties = {
    "--pane-column-tracks": columns,
    "--pane-row-tracks": rows,
  };
  Object.entries(areas).forEach(([pane, area]) => {
    properties[`--pane-area-${pane}`] = area;
  });
  return properties;
}

/**
 * This exam's pane layout: what PaneGrid draws, and `arrangement` for a view
 * that has to do something when the panes change size.
 */
export function usePaneGrid() {
  // Panes that are off stay mounted, tiny: the mask boxes, tools and PHI marks
  // all go through every pane, and a pane added later would miss what they drew.
  const shownPanes = useSelector((state) => state.options.shownPanes);
  // Where the curator put them (paneArrangement.js). The panes stay in this
  // order in the page whatever the arrangement: it only moves them in the grid.
  const [arrangement, setArrangement] = usePaneArrangement();
  const placement = usePanePlacement();
  const gridRef = useRef(null);
  // The page's own route, read from the whole match: the viewer is drawn from
  // above the pages (ViewerHost), where useParams has none of the exam's.
  const examKey = examKeyFrom(useMatches().at(-1)?.params ?? {});

  // Each exam opens with the arrangement it was left with, and one not opened
  // yet with the Settings default. A layout effect, so the switch lands before
  // the panes set up and they open at their real size.
  useLayoutEffect(() => {
    const remembered = openExamLayout(examKey, () =>
      examStartArrangement(arrangement),
    );
    if (remembered && !sameArrangement(remembered, arrangement)) {
      setArrangement(remembered, { keep: false });
    }
    return () => closeExamLayout(examKey);
  }, [examKey]);

  // A pane left full size goes back into the grid, through its own button,
  // which keeps that button's state in step.
  const collapseExpandedPane = () =>
    gridRef.current
      ?.querySelector(".viewport.expanded .viewport-expand-button")
      ?.click();

  return { shownPanes, arrangement, placement, gridRef, collapseExpandedPane };
}

/**
 * @param {object} props
 * @param {object} props.grid From usePaneGrid.
 * @param {React.ReactNode} props.children The four panes.
 * @param {boolean} [props.waiting] The next exam is loading: what the panes
 *   show of the last one is hidden (see HeldViewer).
 */
export default function PaneGrid({ grid, children, waiting = false }) {
  const { shownPanes, placement, gridRef } = grid;
  // Set by hand, like the full-size classes the panes put on the grid
  // (toggleViewportExpanded): a class list React rewrote would drop those.
  useLayoutEffect(() => {
    gridRef.current?.classList.toggle("is-waiting", waiting);
  }, [waiting]);
  return (
    <div
      id="volume-view"
      className="viewer"
      ref={gridRef}
      data-pane-count={shownPanes.length}
      data-hidden-panes={hiddenPaneIds(shownPanes).join(" ")}
      data-arranged={placement ? "" : undefined}
      style={placement ? gridProperties(placement) : undefined}
    >
      {children}
      {placement && <PaneDividers dividers={placement.dividers} />}
    </div>
  );
}

import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { useDispatch, useSelector } from "react-redux";
import { useLocation } from "react-router-dom";
import ConnectionPage, { useConnectionPageKind } from "./ConnectionPage";
import ErrorBoundary from "./ErrorBoundary";
import { CrashState } from "./ErrorState";
import {
  ColumnResizer,
  DockFrame,
  DockKeysHelp,
  DockSlot,
  DropIndicator,
  usePanelDock,
  usePanelNodes,
} from "./PanelDock";
import PanelRail from "./PanelRail";
import ViewportGridPlaceholder from "./ViewportGridPlaceholder";
import { PanelCrashCard, ViewerAreaNotice } from "./WorkspaceNotice";
import AppVersion from "@/components/AppVersion";
import MaterialIcon from "@/components/MaterialIcon";
import {
  RAIL_STYLES,
  getFocusStyle,
  subscribeFocusStyle,
} from "@/features/focus-mode/focusStore";
import EdgeHandles from "@/features/focus-mode/EdgeHandles";
import { useRailAutoHide } from "@/features/focus-mode/railAutoHide";
import useOpenPart from "@/features/focus-mode/useOpenPart";
import MaskBoxPanel, {
  useMaskBoxPanelShown,
} from "@/features/auto-mask/MaskBoxPanel";
import { PhiPanel } from "@/features/phi";
import { setCompactPanel } from "@/features/presentationSlice";
import useMediaQuery from "@/hooks/useMediaQuery";
import { useGlassPanelMenus } from "@/lib/glassStyle";
import { messages } from "@/lib/messages";
import { holdEntrancesIfSwapped, notePageLeft } from "@/lib/pageSwapMotion";
import { ExamSearchSource } from "@/features/search";
import {
  DEFAULT_COLUMNS,
  FILL_PANELS,
  SIDES,
  columnHeights,
  getPanelLayout,
  subscribePanelLayout,
} from "@/lib/panelLayout";

import "./RouteLayout.css";
import "./SidePanelFit.css";

// Made once, so a re-render of the layout (a drag updates it at every
// pointer move) doesn't re-render the panel.
const PHI_PANEL = <PhiPanel />;
const MASK_BOX_PANEL = <MaskBoxPanel />;
// The middle panel threw: the viewport grid stays, empty, with the crash over
// it, and the side panels carry on.
const MIDDLE_PANEL_CRASH = (
  <div id="middle-panel" data-notice="">
    <ViewportGridPlaceholder paneNote={messages.viewport.paneNote.crash} />
    <ViewerAreaNotice>
      <CrashState />
    </ViewerAreaNotice>
  </div>
);
// The Mirabelle Info card: on every page, in the right column until moved.
const INFO_PANEL = (
  <div className="side-panel app-version-panel">
    <AppVersion />
  </div>
);

// The sides whose floating bar opened `part`, which stay while it is open.
// The slices open from the right rail, and Navigation from the title bar
// while its explorer button is there.
function sidesHolding(part, placed) {
  if (!part) return [];
  if (part === "slices") return ["right"];
  if (part === "actions") return ["bottom"];
  if (
    part === "navigation" &&
    document.querySelector('#navigation-bar [data-part-icon="navigation"]')
  ) {
    return ["top"];
  }
  return SIDES.filter((side) => placed[side].includes(part));
}

/**
 * The page around the viewer. `panels` maps the side panels this page has to
 * their ids in lib/panelLayout (navigation, tools, seg, details) or to
 * `explorer`, which goes in the Navigation card, and the layout adds the PHI
 * check, the Masks panel while there are mask boxes to list, and the Mirabelle
 * Info card. Where each one sits is the curator's
 * layout; a falsy entry is a panel this page doesn't show yet.
 *
 * Errors stay inside the page, so the curator never sees it empty: `notice`
 * (or a problem reaching Posda before anything loaded) shows over the
 * viewer's place, a middle panel that throws leaves the empty viewport grid
 * with the crash over it, and a side card that throws leaves a small card of
 * its own in its place.
 */
export default function RouteLayout({
  panels,
  middlePanel,
  notice,
  showLeftPanel,
  showRightPanel,
  routeName,
}) {
  const dispatch = useDispatch();
  const { pathname } = useLocation();
  const connectionKind = useConnectionPageKind();
  const shownNotice =
    notice ?? (connectionKind && <ConnectionPage kind={connectionKind} />);
  const { visibility, compactPanel } = useSelector(
    (s) => s.presentation.panelConfig,
  );
  const compact = useMediaQuery("(max-width: 1100px)");
  const leftRef = useRef(null);
  const rightRef = useRef(null);
  const activePanel = compact && visibility[compactPanel] ? compactPanel : null;
  const leftOpen = compact ? activePanel === "left" : showLeftPanel;
  const rightOpen = compact ? activePanel === "right" : showRightPanel;

  // On wide screens a hidden column folds into a rail of icons, and so do
  // both columns in three of Full screen's styles and under Glass with its
  // panels in menus. A panel then opens from its icon.
  const focusStyle = useSyncExternalStore(subscribeFocusStyle, getFocusStyle);
  const glassMenus = useGlassPanelMenus();
  const openPart = useOpenPart(!compact);
  const foldsAll = RAIL_STYLES.has(focusStyle) || glassMenus;
  const isRail = {
    left: !compact && (foldsAll || !leftOpen),
    right: !compact && (foldsAll || !rightOpen),
  };

  const layout = useSyncExternalStore(subscribePanelLayout, getPanelLayout);
  const showsMaskBoxes = useMaskBoxPanelShown();
  const nodeFor = usePanelNodes();
  const dock = usePanelDock({
    compact,
    columns: { left: leftRef, right: rightRef },
  });
  // The IEC Explorer sits in the Navigation card, under its buttons: both
  // move between the review's exams. An exam opened outside a review has only
  // Navigation, with the numbers to open another.
  const { explorer, ...pagePanels } = panels ?? {};
  const panelElements = {
    masks: showsMaskBoxes && MASK_BOX_PANEL,
    phi: PHI_PANEL,
    info: INFO_PANEL,
    ...pagePanels,
    navigation: (pagePanels.navigation || explorer) && (
      <>
        {pagePanels.navigation}
        {explorer}
      </>
    ),
  };
  const columns = compact ? DEFAULT_COLUMNS : layout.columns;
  const placed = Object.fromEntries(
    SIDES.map((side) => [
      side,
      visibility[side] ? columns[side].filter((id) => panelElements[id]) : [],
    ]),
  );
  // A floating bar that can hide stays while something it opened is open.
  const hiddenBars = useRailAutoHide(sidesHolding(openPart, placed));
  const heights = {
    ...columnHeights(placed.left, layout.heights),
    ...columnHeights(placed.right, layout.heights),
  };
  // A dragged width never squeezes the images on a small window. The cap is
  // part of the variable, so what places the panel toggles reads it too.
  const columnWidths = Object.fromEntries(
    SIDES.filter((side) => layout.widths[side]).map((side) => [
      `--${side}-panel-width`,
      `min(calc(${layout.widths[side]}px * var(--ui-scale, 1)), 30vw)`,
    ]),
  );

  // Taking another exam page's place, this one shows as that one was, not
  // with every entrance playing again.
  useLayoutEffect(() => {
    holdEntrancesIfSwapped();
    return notePageLeft;
  }, []);

  // Rotation must not leave a drawer queued to reopen on the next resize.
  useEffect(() => {
    if (!compact && compactPanel) dispatch(setCompactPanel(null));
  }, [compact, compactPanel, dispatch]);

  useEffect(() => {
    if (!activePanel) return;
    const panel = activePanel === "left" ? leftRef.current : rightRef.current;
    const previousFocus = document.activeElement;
    const header = document.getElementById("header");
    const headerWasInert = header?.hasAttribute("inert");
    header?.setAttribute("inert", "");
    panel.querySelector(".compact-panel-close")?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dispatch(setCompactPanel(null));
      }
      if (event.key !== "Tab") return;
      const items = [
        ...panel.querySelectorAll(
          'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
        ),
      ].filter((el) => el.getClientRects().length > 0);
      const first = items[0];
      const last = items.at(-1);
      if (
        event.shiftKey &&
        (document.activeElement === first ||
          !panel.contains(document.activeElement))
      ) {
        event.preventDefault();
        last?.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last ||
          !panel.contains(document.activeElement))
      ) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (!headerWasInert) header?.removeAttribute("inert");
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [activePanel, dispatch]);

  const columnsClass = visibility.left
    ? visibility.right
      ? "main--3col"
      : "main--2col-left"
    : visibility.right
      ? "main--2col-right"
      : "main--1col";

  // A narrow screen's closed drawer is out of reach altogether. A wide
  // screen's hidden column is a rail, and its icons stay in reach.
  const panelProps = (side, open, ref) => ({
    id: `${side}-panel`,
    ref,
    className: `${open ? "" : "collapsed"} ${isRail[side] ? "is-rail" : ""} ${activePanel === side ? "compact-open" : ""}`,
    role: compact && open ? "dialog" : undefined,
    "aria-modal": compact && open ? true : undefined,
    "aria-label": side === "left" ? "Tools and navigation" : "Exam details",
    "aria-hidden": compact && !open,
    inert: compact && !open,
  });
  const closeButton = (label) => (
    <div className="compact-panel-heading">
      <strong>{label}</strong>
      <button
        className="compact-panel-close"
        type="button"
        aria-label={`Close ${label.toLowerCase()}`}
        onClick={() => dispatch(setCompactPanel(null))}
      >
        <MaterialIcon icon="close" />
      </button>
    </div>
  );

  return (
    <main
      id="main"
      className={`${routeName ?? ""} ${columnsClass}`}
      style={columnWidths}
    >
      {(visibility.left || visibility.right) && (
        <nav
          className="workspace-mobile-toolbar"
          aria-label="Workspace panels"
          inert={!!activePanel}
        >
          {visibility.left && (
            <button
              type="button"
              aria-expanded={activePanel === "left"}
              aria-controls="left-panel"
              onClick={() => dispatch(setCompactPanel("left"))}
            >
              <MaterialIcon icon="tune" />
              Tools
            </button>
          )}
          {visibility.right && (
            <button
              type="button"
              aria-expanded={activePanel === "right"}
              aria-controls="right-panel"
              onClick={() => dispatch(setCompactPanel("right"))}
            >
              <MaterialIcon icon="info" />
              Details
            </button>
          )}
        </nav>
      )}
      {activePanel && (
        <button
          className="compact-panel-backdrop"
          tabIndex={-1}
          type="button"
          aria-label="Close panel"
          onClick={() => dispatch(setCompactPanel(null))}
        />
      )}
      {visibility.left && (
        <div {...panelProps("left", leftOpen, leftRef)}>
          {closeButton("Tools")}
          <PanelRail side="left" ids={placed.left} openPart={openPart} />
          {placed.left.map((id) => (
            <DockSlot key={id} node={nodeFor(id)} />
          ))}
          <ColumnResizer side="left" dock={dock} />
        </div>
      )}
      <ErrorBoundary resetKey={pathname} fallback={MIDDLE_PANEL_CRASH}>
        <div
          id="middle-panel"
          inert={!!activePanel}
          data-notice={shownNotice ? "" : undefined}
        >
          <ExamSearchSource />
          {middlePanel}
          {shownNotice && <ViewerAreaNotice>{shownNotice}</ViewerAreaNotice>}
        </div>
      </ErrorBoundary>
      {visibility.right && (
        <div {...panelProps("right", rightOpen, rightRef)}>
          {closeButton("Details")}
          <PanelRail side="right" ids={placed.right} openPart={openPart} />
          {placed.right.map((id) => (
            <DockSlot key={id} node={nodeFor(id)} />
          ))}
          <ColumnResizer side="right" dock={dock} />
        </div>
      )}
      {/* After the columns, so that each slot has put its node in the page
          before the panel inside runs its effects. */}
      {[...placed.left, ...placed.right].map((id) =>
        createPortal(
          <DockFrame
            id={id}
            fills={FILL_PANELS.has(id)}
            height={heights[id]}
            dragging={dock.drag?.id === id}
            flownOut={openPart === id}
            dock={dock}
          >
            <ErrorBoundary
              resetKey={pathname}
              fallback={(retry) => <PanelCrashCard onRetry={retry} />}
            >
              {panelElements[id]}
            </ErrorBoundary>
          </DockFrame>,
          nodeFor(id),
          id,
        ),
      )}
      {!compact && <EdgeHandles hidden={hiddenBars} />}
      <DropIndicator indicator={dock.drag?.indicator} />
      <DockKeysHelp />
      <p className="sr-only" aria-live="polite">
        {dock.announcement}
      </p>
    </main>
  );
}

/**
 * The shortcuts that belong to no one control: the side panels, the mask
 * overlays, the pane under the pointer and its slices. (A tool's or a view's
 * shortcut is bound with its button, in MaterialButtonSet.)
 */
import { useDispatch, useSelector, useStore } from "react-redux";
import { useLocation } from "react-router-dom";
import { getViewport } from "@/engine";

import { RAIL_STYLES, getFocusStyle } from "@/features/focus-mode/focusStore";
import { setOption } from "@/features/optionSlice";
import {
  setSidesShown,
  toggleLeftPanel,
  toggleRightPanel,
} from "@/features/presentationSlice";
import { getPageHeader } from "@/lib/pageHeader";
import { SIDES } from "@/lib/shownSides";

import useShortcut from "./useShortcut";

const PAGE_OF_SLICES = 10;

/**
 * The 2D pane a slice key works on: the one under the pointer, else the one
 * last clicked, else the first. Not the 3D pane, and not a projection, which
 * has no slice to step.
 */
function paneForSlices(activeId) {
  const panes = [
    ...document.querySelectorAll("#volume-view > .viewport:not(.projection)"),
  ].filter((pane) => pane.querySelector(".viewport-slice-scrollbar"));
  return (
    panes.find((pane) => pane.matches(":hover")) ??
    panes.find((pane) => pane.id === activeId) ??
    panes.find(
      (pane) => pane.getClientRects().length > 0 && pane.offsetWidth > 1,
    )
  );
}

function usePanelShortcuts(onViewer) {
  const dispatch = useDispatch();
  const store = useStore();
  const { left, right } = useSelector(
    (state) => state.presentation.panelConfig.visibility,
  );
  const toggle = (side, action) => () => {
    // These Full screen styles keep both columns folded whatever is chosen.
    if (RAIL_STYLES.has(getFocusStyle())) return false;
    dispatch(action());
    const { open } = store.getState().presentation.panelConfig;
    return `${side} panels ${open[side.toLowerCase()] ? "shown" : "folded to icons"}`;
  };
  useShortcut("panel.left", toggle("Left", toggleLeftPanel), {
    enabled: onViewer && left,
  });
  useShortcut("panel.right", toggle("Right", toggleRightPanel), {
    enabled: onViewer && right,
  });
  useShortcut(
    "panel.all",
    () => {
      // Full screen says where the controls go by itself.
      if (getFocusStyle() !== null) return false;
      const { open } = store.getState().presentation.panelConfig;
      const shown = !SIDES.some(({ id }) => open[id]);
      dispatch(
        setSidesShown(Object.fromEntries(SIDES.map(({ id }) => [id, shown]))),
      );
      return shown ? "All sides shown" : "All sides hidden";
    },
    { enabled: onViewer },
  );
}

function useMaskOverlayShortcuts(onViewer) {
  const dispatch = useDispatch();
  const store = useStore();
  const toolsConfig = useSelector((state) => state.presentation.toolsConfig);
  const submittedAvailable = useSelector(
    (state) => state.options.prevMaskAvailable,
  );
  const flip = (key, name) => () => {
    const shown = !store.getState().options[key];
    dispatch(setOption({ key, value: shown }));
    return `${name} ${shown ? "shown" : "hidden"}`;
  };
  useShortcut("mask.toggleSelection", flip("maskVisible", "Selection"), {
    enabled: onViewer && toolsConfig.maskToolGroup.visible,
  });
  useShortcut(
    "mask.toggleSubmitted",
    flip("prevMaskVisible", "Previously submitted mask"),
    {
      enabled:
        onViewer && toolsConfig.prevMaskToolGroup.visible && submittedAvailable,
    },
  );
}

function usePaneShortcuts(onViewer) {
  const store = useStore();
  const isVolume = useSelector(
    (state) =>
      onViewer &&
      state.presentation.toolsConfig.viewToolGroup.visibility.volume,
  );

  // Through the pane's own button, which keeps that button's state in step.
  const expandPane = () => {
    const pane =
      document.querySelector("#volume-view > .viewport.expanded") ??
      document.querySelector("#volume-view > .viewport:hover") ??
      document.querySelector("#volume-view > .viewport.active");
    const button = pane?.querySelector(".viewport-expand-button");
    if (!button) return false;
    const restoring = pane.classList.contains("expanded");
    button.click();
    return restoring ? "Pane restored" : "Pane expanded";
  };
  useShortcut("view.expand", expandPane, { enabled: isVolume });

  const step = (slicesFor) => () => {
    const pane = paneForSlices(store.getState().options.viewport);
    // Cornerstone's pane or Mirabelle's own, whichever is showing the exam.
    const viewport = getViewport(pane?.id);
    const total = viewport?.getNumberOfSlices?.();
    const index = viewport?.getSliceIndex?.();
    if (!Number.isFinite(total) || !Number.isFinite(index)) return false;
    const target = Math.min(total - 1, Math.max(0, slicesFor(index, total)));
    if (target !== index) viewport.scroll(target - index);
    // The picture is the answer; a note on every slice would be noise.
    return false;
  };
  const options = { enabled: isVolume };
  useShortcut(
    "slice.previous",
    step((index) => index - 1),
    options,
  );
  useShortcut(
    "slice.next",
    step((index) => index + 1),
    options,
  );
  useShortcut(
    "slice.back10",
    step((index) => index - PAGE_OF_SLICES),
    options,
  );
  useShortcut(
    "slice.forward10",
    step((index) => index + PAGE_OF_SLICES),
    options,
  );
  useShortcut(
    "slice.first",
    step(() => 0),
    options,
  );
  useShortcut(
    "slice.last",
    step((index, total) => total - 1),
    options,
  );
}

export default function GlobalShortcuts() {
  // The viewer's settings outlive the page, so the page says whether an exam
  // is on screen. Elsewhere the arrow keys are the page's own again.
  const { pathname } = useLocation();
  const onViewer = getPageHeader(pathname).showsImages;
  usePanelShortcuts(onViewer);
  useMaskOverlayShortcuts(onViewer);
  usePaneShortcuts(onViewer);
  return null;
}

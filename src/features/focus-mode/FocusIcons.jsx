/**
 * The icons of focus mode's icon style: one for each part of the page, where
 * that part normally sits. Pointing at an icon opens its part beside it
 * (revealParts in revealOnHover.js); the rest of the time only the icons
 * cover the images. Side panels get their icon on the side the curator has
 * docked them (lib/panelLayout), with their own heading's icon.
 */
import React, { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useDispatch } from "react-redux";
import MaterialIcon from "@/components/MaterialIcon";
import {
  toggleLeftPanel,
  toggleRightPanel,
} from "@/features/presentationSlice";
import {
  PANEL_TITLES,
  getPanelLayout,
  subscribePanelLayout,
} from "@/lib/panelLayout";
import { PAGE_PARTS } from "./revealOnHover";

const PANEL_ICONS = {
  navigation: "folder_open",
  explorer: "photo_library",
  tools: "tune",
  phi: "shield",
  seg: "segment",
  details: "info",
};

const PAGE_ICONS = {
  filters: { icon: "filter_list", label: "Filters", side: "top" },
  actions: { icon: "fact_check", label: "Review actions", side: "bottom" },
  slices: { icon: "burst_mode", label: "Slices", side: "right" },
};

const FOCUSABLE =
  "button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex='0']";

// Panels open from their icons here, so none may stay tucked away. Read when
// it runs, as the route opens them on each exam too.
function openTuckedPanels(dispatch, getState) {
  const { open } = getState().presentation.panelConfig;
  if (!open.left) dispatch(toggleLeftPanel());
  if (!open.right) dispatch(toggleRightPanel());
}

function partElement(id) {
  return document.querySelector(
    PAGE_PARTS[id] ?? `.dock-frame[data-panel="${id}"]`,
  );
}

function PartIcon({ id, icon, label, open, panel = false }) {
  return (
    <button
      type="button"
      className={`focus-icon${panel ? " focus-icon--panel" : ""}`}
      data-focus-part={id}
      aria-label={label}
      aria-expanded={open}
      onClick={(event) => {
        // Enter or Space take focus into the part. A mouse click doesn't, so
        // no field there catches the review hotkeys. The part is shown first,
        // since a hidden one can't take focus; the focus then holds it open.
        if (event.detail !== 0) return;
        document.documentElement.dataset.focusOpen = id;
        const controls = partElement(id)?.querySelectorAll(FOCUSABLE) ?? [];
        [...controls]
          .find((control) => control.getClientRects().length)
          ?.focus();
      }}
    >
      <MaterialIcon icon={icon} />
    </button>
  );
}

export default function FocusIcons({ openPart }) {
  const dispatch = useDispatch();
  const layout = useSyncExternalStore(subscribePanelLayout, getPanelLayout);

  useEffect(() => {
    dispatch(openTuckedPanels);
  }, [dispatch]);

  const host = document.getElementById("app");
  if (!host) return null;

  const panelIcons = (side) =>
    layout.columns[side].map((id) => (
      <PartIcon
        key={id}
        id={id}
        icon={PANEL_ICONS[id] ?? "widgets"}
        label={PANEL_TITLES[id] ?? id}
        open={openPart === id}
        panel
      />
    ));
  const pageIcons = (side) =>
    Object.entries(PAGE_ICONS)
      .filter(([, part]) => part.side === side)
      .map(([id, part]) => (
        <PartIcon
          key={id}
          id={id}
          icon={part.icon}
          label={part.label}
          open={openPart === id}
        />
      ));

  return createPortal(
    <>
      <nav className="focus-icons focus-icons--left" aria-label="Panels">
        {panelIcons("left")}
      </nav>
      <nav className="focus-icons focus-icons--right" aria-label="Panels">
        {panelIcons("right")}
        {pageIcons("right")}
      </nav>
      <div className="focus-icons focus-icons--top">{pageIcons("top")}</div>
      <div className="focus-icons focus-icons--bottom">
        {pageIcons("bottom")}
      </div>
    </>,
    host,
  );
}

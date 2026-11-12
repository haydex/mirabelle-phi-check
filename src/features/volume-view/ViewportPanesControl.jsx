/**
 * The title bar's choice of which viewports a volume exam shows. One button
 * names the current layout and opens a menu of ready-made layouts, each drawn
 * as a small picture of the panes (3D in the accent colour), plus a toggle per
 * viewport for any other mix. It applies at once; this exam keeps it, and exams
 * not opened yet start with it.
 */
import React, { useEffect, useId, useRef, useState } from "react";
import { useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import { messages } from "@/lib/messages";

import useShownPanes from "./useShownPanes";
import {
  GRID_ORDER,
  PANE_3D,
  VIEWPORT_LAYOUTS,
  VIEWPORT_PANES,
  layoutShowing,
} from "./viewportPanes";

import "./ViewportPanesControl.css";

const text = messages.viewportPanes;

// Material Symbols for a mix that isn't one of the ready-made layouts.
const COUNT_ICONS = {
  1: "crop_square",
  2: "view_column_2",
  3: "space_dashboard",
  4: "grid_view",
};

/** A small picture of the viewer's grid with these panes on. */
function LayoutPicture({ panes }) {
  const shown = GRID_ORDER.filter((id) => panes.includes(id));
  return (
    <span
      className="viewport-layout-picture"
      data-pane-count={shown.length}
      aria-hidden="true"
    >
      {shown.map((id) => (
        <span key={id} className={id === PANE_3D ? "is-3d" : undefined} />
      ))}
    </span>
  );
}

function PaneToggles({ shownPanes, setShownPanes }) {
  const isOnlyPane = (id) => shownPanes.length === 1 && shownPanes[0] === id;

  const togglePane = (id) => {
    if (isOnlyPane(id)) return;
    setShownPanes(
      shownPanes.includes(id)
        ? shownPanes.filter((paneId) => paneId !== id)
        : [...shownPanes, id],
    );
  };

  const titleOf = (id, name) => {
    if (isOnlyPane(id)) return text.lastOne;
    return shownPanes.includes(id) ? text.hide(name) : text.show(name);
  };

  return (
    <span
      className="viewport-pane-toggles"
      role="group"
      aria-label={text.pickOwn}
    >
      {VIEWPORT_PANES.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          title={titleOf(id, name)}
          aria-label={name}
          aria-pressed={shownPanes.includes(id)}
          aria-disabled={isOnlyPane(id) || undefined}
          onClick={() => togglePane(id)}
        >
          {id === PANE_3D ? (
            <MaterialIcon icon="view_in_ar" />
          ) : (
            <span className="viewport-pane-letter">{name[0]}</span>
          )}
        </button>
      ))}
    </span>
  );
}

function LayoutMenu({ menuId, shownPanes, setShownPanes, onChosen }) {
  const current = layoutShowing(shownPanes);
  return (
    <div className="viewport-layout-menu" id={menuId}>
      <p className="viewport-layout-caption">{text.label}</p>
      <div role="group" aria-label={text.label}>
        {VIEWPORT_LAYOUTS.map(({ id, panes }) => (
          <button
            key={id}
            type="button"
            className="viewport-layout-item"
            aria-pressed={current?.id === id}
            onClick={() => {
              setShownPanes([...panes]);
              onChosen();
            }}
          >
            <LayoutPicture panes={panes} />
            <span className="viewport-layout-words">
              {text.layouts[id].name}
              <span>{text.layouts[id].detail}</span>
            </span>
            <MaterialIcon icon="check" className="viewport-layout-check" />
          </button>
        ))}
      </div>
      <div className="viewport-layout-own">
        <span>{text.pickOwn}</span>
        <PaneToggles shownPanes={shownPanes} setShownPanes={setShownPanes} />
      </div>
      <p className="viewport-layout-note">{text.remembered}</p>
    </div>
  );
}

/** Closes the menu on a click outside it or Esc, as Appearance does. */
function useCloseOnOutside(open, setOpen, containerRef, triggerRef) {
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event) {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    }
    function onKeyDown(event) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, setOpen, containerRef, triggerRef]);
}

/** Shown on a page with images, when the exam opens as a volume. */
export default function ViewportPanesControl({ available }) {
  const isVolume = useSelector(
    (state) =>
      state.presentation?.toolsConfig?.viewToolGroup?.visibility?.volume,
  );
  if (!available || !isVolume) return null;
  return <ViewportLayoutButton />;
}

function ViewportLayoutButton() {
  const [shownPanes, setShownPanes] = useShownPanes();
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const menuId = useId();
  useCloseOnOutside(open, setOpen, containerRef, triggerRef);

  const current = layoutShowing(shownPanes);
  const label = current
    ? text.layouts[current.id].name
    : text.count(shownPanes.length);

  return (
    <div className="viewport-layout" ref={containerRef}>
      <button
        type="button"
        ref={triggerRef}
        className="viewport-layout-trigger"
        title={text.button(label)}
        aria-label={text.button(label)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <MaterialIcon icon={current?.icon ?? COUNT_ICONS[shownPanes.length]} />
        <span className="viewport-layout-label">{label}</span>
        <MaterialIcon
          icon={open ? "expand_less" : "expand_more"}
          className="viewport-layout-chevron"
        />
      </button>
      {open && (
        <LayoutMenu
          menuId={menuId}
          shownPanes={shownPanes}
          setShownPanes={setShownPanes}
          onChosen={() => setOpen(false)}
        />
      )}
    </div>
  );
}

import React, { useEffect, useId, useRef, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";

// The gap between the button and the menu, and the least room the menu
// keeps from the window's edges, in px.
const MENU_GAP_PX = 6;
const EDGE_PX = 8;

/**
 * The Filters button beside the IEC Explorer's search, and the menu it
 * opens with the explorer's filters and tile size (IecExplorer.jsx passes
 * them as `children`). `activeCount` is how many filters are on, shown on the
 * button. `withText` adds the word Filters beside the icon (Navigation laid
 * out search first).
 */
export default function ExplorerFilterMenu({
  activeCount,
  withText = false,
  children,
}) {
  return (
    <ExplorerMenu
      icon="filter_list"
      label={
        activeCount > 0
          ? `Filters and tile size: ${activeCount} on`
          : "Filters and tile size"
      }
      menuLabel="Explorer filters and tile size"
      text={withText ? "Filters" : null}
      count={activeCount}
      isOn={activeCount > 0}
    >
      {children}
    </ExplorerMenu>
  );
}

/**
 * A button in the explorer's bar and the menu it opens. The menu is a
 * popover: it opens in the browser's top layer, so the side panel doesn't
 * clip it, and a press outside or Escape closes it. `text` is a word beside
 * the icon, `count` a number on the button, and `isOn` lights the button
 * while what the menu sets isn't as it starts out.
 */
export function ExplorerMenu({
  icon,
  label,
  menuLabel,
  text = null,
  count = 0,
  isOn = false,
  children,
}) {
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();
  const open = useMenuPlacement(buttonRef, menuRef);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`iec-explorer__icon-button iec-explorer__filter-button${
          isOn ? " is-on" : ""
        }${text ? " has-text" : ""}`}
        popoverTarget={menuId}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        title={label}
      >
        <MaterialIcon icon={icon} />
        {text && (
          <span className="iec-explorer__button-text" aria-hidden="true">
            {text}
          </span>
        )}
        {count > 0 && (
          <span className="iec-explorer__filter-count" aria-hidden="true">
            {count}
          </span>
        )}
      </button>
      <div
        ref={menuRef}
        id={menuId}
        className="iec-explorer__menu"
        popover="auto"
        role="dialog"
        aria-label={menuLabel}
      >
        {children}
      </div>
    </>
  );
}

/** One titled part of the menu. */
export function MenuSection({ title, className = "", children }) {
  return (
    <section className={`iec-explorer__menu-section ${className}`}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/**
 * Puts the menu under its button, right edges lined up, and moves it back
 * inside the window if it would leave it. Returns whether it is open. A
 * resize closes it, since the button moves with the column.
 */
function useMenuPlacement(buttonRef, menuRef) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const menu = menuRef.current;
    const placeUnderButton = (event) => {
      if (event.newState !== "open") return;
      const button = buttonRef.current.getBoundingClientRect();
      menu.style.top = `${button.bottom + MENU_GAP_PX}px`;
      menu.style.left = "auto";
      menu.style.right = `${Math.max(EDGE_PX, window.innerWidth - button.right)}px`;
    };
    const keepInWindow = (event) => {
      const isOpen = event.newState === "open";
      setOpen(isOpen);
      if (!isOpen) return;
      const box = menu.getBoundingClientRect();
      if (box.left < EDGE_PX) {
        menu.style.right = "auto";
        menu.style.left = `${EDGE_PX}px`;
      }
      if (box.bottom > window.innerHeight - EDGE_PX) {
        const top = window.innerHeight - EDGE_PX - box.height;
        menu.style.top = `${Math.max(EDGE_PX, top)}px`;
      }
    };
    const close = () => {
      if (menu.matches(":popover-open")) menu.hidePopover();
    };
    menu.addEventListener("beforetoggle", placeUnderButton);
    menu.addEventListener("toggle", keepInWindow);
    window.addEventListener("resize", close);
    return () => {
      menu.removeEventListener("beforetoggle", placeUnderButton);
      menu.removeEventListener("toggle", keepInWindow);
      window.removeEventListener("resize", close);
    };
  }, [buttonRef, menuRef]);
  return open;
}

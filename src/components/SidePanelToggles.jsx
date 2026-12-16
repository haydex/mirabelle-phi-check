/**
 * The title bar's buttons for what surrounds the images. Two fold a column of
 * side panels, or bring it back; the third opens a menu with all four sides
 * (title bar, left, right, review actions) and one press for the lot. A hidden
 * side floats over the images as buttons (features/focus-mode/sideDocks), so
 * this menu is always in reach.
 *
 * Full screen has its own styles for all this, so the buttons that would do
 * nothing there are left out. Narrow screens open the panels as drawers
 * (SidePanelToggles.css).
 */
import React, {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useDispatch, useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import {
  RAIL_STYLES,
  getFocusStyle,
  subscribeFocusStyle,
} from "@/features/focus-mode/focusStore";
import { setSidesShown } from "@/features/presentationSlice";
import { openSettings } from "@/features/settings/openSettings";
import { shortcutProps } from "@/features/shortcuts/shortcuts";
import { useGlassPanelMenus } from "@/lib/glassStyle";
import { SIDES } from "@/lib/shownSides";

import "./SidePanelToggles.css";

const COLUMNS = new Set(["left", "right"]);

const iconOf = ({ id, icon }, open) => `${icon}_${open[id] ? "close" : "open"}`;

/** Folds one column of side panels to icons, or brings it back. */
function ColumnToggle({ side, open, setShown }) {
  const { id } = side;
  const label = open[id]
    ? `Fold the ${id} panels to icons`
    : `Show the ${id} panels`;
  return (
    // It looks like the gear in every style, so it shares its class.
    <button
      type="button"
      className="settings-button"
      data-tip={label}
      aria-label={label}
      aria-controls={`${id}-panel`}
      {...shortcutProps(`panel.${id}`)}
      onClick={() => setShown({ [id]: !open[id] })}
    >
      <MaterialIcon icon={iconOf(side, open)} />
    </button>
  );
}

/** The menu, drawn like the Viewports one beside it. */
function SidesMenu({ menuId, sides, open, setShown, onClose }) {
  const anyShown = sides.some(({ id }) => open[id]);
  const setAll = (shown) =>
    setShown(Object.fromEntries(sides.map(({ id }) => [id, shown])));
  return (
    <div className="viewport-layout-menu sides-menu" id={menuId}>
      <p className="viewport-layout-caption">Show around the images</p>
      {sides.map((side) => (
        <label key={side.id} className="viewport-layout-switch">
          <MaterialIcon icon={iconOf(side, open)} />
          <span className="sides-menu-name">{side.name}</span>
          <input
            type="checkbox"
            role="switch"
            checked={open[side.id]}
            onChange={(event) => setShown({ [side.id]: event.target.checked })}
          />
          <span className="viewport-layout-switch-track" aria-hidden="true" />
        </label>
      ))}
      <button
        type="button"
        className="viewport-layout-reset sides-menu-all"
        {...shortcutProps("panel.all")}
        onClick={() => setAll(!anyShown)}
      >
        <MaterialIcon icon={anyShown ? "visibility_off" : "visibility"} />
        {anyShown ? "Hide all sides" : "Show all sides"}
      </button>
      <button
        type="button"
        className="viewport-layout-reset"
        onClick={() => {
          onClose();
          openSettings("panels");
        }}
      >
        <MaterialIcon icon="settings" />
        Choose what starts hidden
      </button>
      <p className="viewport-layout-note">
        A hidden side floats over the images as buttons.
      </p>
    </div>
  );
}

/** Closes the menu on a press outside it or Esc, as Viewports does. */
function useCloseOnOutside(isOpen, close, containerRef, triggerRef) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onPointerDown = (event) => {
      if (!containerRef.current?.contains(event.target)) close();
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, close, containerRef, triggerRef]);
}

function SidesMenuButton({ sides, open, setShown }) {
  const [isOpen, setIsOpen] = useState(false);
  const close = useRef(() => setIsOpen(false)).current;
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const menuId = useId();
  useCloseOnOutside(isOpen, close, containerRef, triggerRef);
  return (
    <div className="sides-menu-holder" ref={containerRef}>
      <button
        type="button"
        ref={triggerRef}
        className="settings-button"
        data-tip="Show or hide the sides"
        aria-label="Show or hide the sides"
        aria-haspopup="true"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => setIsOpen((wasOpen) => !wasOpen)}
      >
        <MaterialIcon
          icon={
            sides.some(({ id }) => open[id]) ? "web_asset" : "web_asset_off"
          }
        />
      </button>
      {isOpen && (
        <SidesMenu
          menuId={menuId}
          sides={sides}
          open={open}
          setShown={setShown}
          onClose={close}
        />
      )}
    </div>
  );
}

export default function SidePanelToggles({ available }) {
  const dispatch = useDispatch();
  const { visibility, open } = useSelector(
    (state) => state.presentation.panelConfig,
  );
  const focusStyle = useSyncExternalStore(subscribeFocusStyle, getFocusStyle);
  const glassMenus = useGlassPanelMenus();
  // Glass with its panels in menus, and three Full screen styles, keep both
  // columns folded whatever is chosen.
  const columnsFixed = glassMenus || RAIL_STYLES.has(focusStyle);
  const sides = SIDES.filter(
    ({ id }) => !COLUMNS.has(id) || (visibility[id] && !columnsFixed),
  );
  const columns = sides.filter(({ id }) => COLUMNS.has(id));
  const hasMenu = focusStyle === null;
  if (!available || (columns.length === 0 && !hasMenu)) return null;

  const setShown = (shown) => dispatch(setSidesShown(shown));
  return (
    <div className="side-panel-toggles" role="group" aria-label="Sides">
      {columns.map((side) => (
        <ColumnToggle
          key={side.id}
          side={side}
          open={open}
          setShown={setShown}
        />
      ))}
      {hasMenu && (
        <SidesMenuButton sides={sides} open={open} setShown={setShown} />
      )}
    </div>
  );
}

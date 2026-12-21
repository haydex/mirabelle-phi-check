/**
 * The title bar's buttons that a curator places (Settings > Title bar and
 * rail): each sits in the bar, in its menu (View or More), or nowhere.
 *
 * Wherever it is, the button is the same component, and it stays on the page:
 * a closed menu and the place for hidden ones are only hidden. So its key
 * still works, Full screen stays on while its menu is shut, and what a button
 * opens (Settings, the shortcut list, Safe Screenshot) still opens.
 *
 * The two menu buttons read like the measures beside them (Memory, Server):
 * a ring with the menu's icon, and under it what is set now.
 */
import React, {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useSelector } from "react-redux";

import AccountMenu from "@/components/AccountMenu";
import AppearanceControl from "@/components/AppearanceControl";
import ButtonMeasure from "@/components/ButtonMeasure";
import ProductionLink from "@/components/ProductionLink";
import ShareLink from "@/components/ShareLink";
import SidePanelToggles from "@/components/SidePanelToggles";
import FavoriteExamButton, {
  FavoriteExamStatus,
} from "@/features/explorer/FavoriteStar";
import { FocusModeToggle } from "@/features/focus-mode";
import {
  getFocusStyle,
  subscribeFocusStyle,
} from "@/features/focus-mode/focusStore";
import { SafeScreenshot } from "@/features/safe-screenshot";
import { SettingsButton } from "@/features/settings";
import { SETTINGS } from "@/features/settings/settingsCatalog";
import {
  isCustomized,
  settingValue,
  useSettings,
} from "@/features/settings/settingsStore";
import { ShortcutsButton } from "@/features/shortcuts";
import ViewportPanesControl from "@/features/volume-view/ViewportPanesControl";
import { useAccount } from "@/lib/posdaSession";
import { SIDES } from "@/lib/shownSides";

import { MENUS, PLACES, TITLE_BAR_ITEMS, placeSettingId } from "./barItems";

import "./titleBar.css";

const RENDER = {
  sides: ({ available }) => <SidePanelToggles available={available} />,
  viewports: ({ available }) => <ViewportPanesControl available={available} />,
  fullScreen: ({ available }) => <FocusModeToggle available={available} />,
  safeScreenshot: () => <SafeScreenshot />,
  favorite: () => <FavoriteExamButton />,
  share: () => <ShareLink />,
  production: () => <ProductionLink />,
  shortcuts: () => <ShortcutsButton />,
  settings: () => <SettingsButton />,
  appearance: () => <AppearanceControl />,
  account: () => <AccountMenu />,
};

// The control a press on a row's name stands for. Rows not here have one
// button, or several of equal weight (Panels), and their name presses none.
const MAIN_CONTROL = {
  viewports: ".viewport-layout-trigger",
  fullScreen: ".focus-mode-toggle",
  safeScreenshot: "button",
  favorite: "button",
  share: "button, a[href]",
  production: "button, a[href]",
  shortcuts: "button",
  settings: "button",
  appearance: ".appearance-trigger",
  account: "#username",
};

// The presses that are done once they happen (a dialog or a new tab opens,
// Full screen starts): the menu shuts after them. A press that opens a menu
// of the button's own (Viewports, Appearance, Account) leaves it open.
const SHUTS_MENU = {
  fullScreen: ".focus-mode-toggle, .focus-mode-reload",
  safeScreenshot: "button",
  production: "button, a[href]",
  shortcuts: "button",
  settings: "button",
};

/** Where a button sits now. Settings never goes out of reach. */
function placeOf(item) {
  const place = settingValue(placeSettingId(item.id));
  if (!Object.values(PLACES).includes(place)) {
    return item.place ?? PLACES.MENU;
  }
  if (place === PLACES.HIDDEN && item.canHide === false) return PLACES.MENU;
  return place;
}

function Control({ item, available }) {
  return RENDER[item.id]({ available });
}

// ————— What each row says is set now —————

const styleName = (id) =>
  id
    .split("-")
    .map((word, index) =>
      index === 0 ? `${word[0].toUpperCase()}${word.slice(1)}` : word,
    )
    .join("-");

const SIDE_WORDS = {
  top: "Title bar",
  left: "Left",
  right: "Right",
  bottom: "Actions",
};

function SidesStatus() {
  const open = useSelector((state) => state.presentation.panelConfig.open);
  const hidden = SIDES.filter(({ id }) => open[id] === false);
  if (hidden.length === 0) return "All sides shown";
  if (hidden.length === SIDES.length) return "All sides hidden";
  return `${hidden.map(({ id }) => SIDE_WORDS[id]).join(", ")} hidden`;
}

function FullScreenStatus() {
  const style = useSyncExternalStore(subscribeFocusStyle, getFocusStyle);
  return style ? `On · ${styleName(style)}` : "Off";
}

function SettingsStatus() {
  useSettings();
  const changed = SETTINGS.filter(({ id }) => isCustomized(id)).length;
  if (changed === 0) return "All at their defaults";
  return `${changed} changed from the default`;
}

const ROW_STATUS = {
  sides: SidesStatus,
  fullScreen: FullScreenStatus,
  favorite: FavoriteExamStatus,
  share: () => "Copies the address of this page",
  production: () => "posda.uams.edu/mira, in a new tab",
  shortcuts: () => "Or press ?",
  settings: SettingsStatus,
};

// ————— A menu —————

/** Shuts the menu on a press outside it, or on Esc. */
function useShutOnOutside(open, shut, rootRef, triggerRef) {
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) shut();
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      shut();
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, shut, rootRef, triggerRef]);
}

/**
 * One button in a menu: its name, what is set now under it, and the button
 * itself at the row's end. A press on the name presses the button.
 */
function MenuRow({ item, available, shut }) {
  const Status = ROW_STATUS[item.id];
  const onClick = (event) => {
    const row = event.currentTarget;
    if (event.target.closest(".title-menu__text")) {
      const main = MAIN_CONTROL[item.id];
      if (main)
        row.querySelector(`.title-menu__controls :is(${main})`)?.click();
      return;
    }
    const shuts = SHUTS_MENU[item.id];
    if (shuts && event.target.closest(`.title-menu__controls :is(${shuts})`)) {
      shut();
    }
  };
  return (
    // The buttons inside take the keyboard; the name is a shortcut for the
    // pointer only.
    <div
      className="title-menu__row"
      data-item={item.id}
      data-presses={MAIN_CONTROL[item.id] ? "" : undefined}
      onClick={onClick}
    >
      <span className="title-menu__text">
        <span className="title-menu__name">{item.label}</span>
        {Status && (
          <span className="title-menu__status">
            <Status />
          </span>
        )}
      </span>
      <span className="title-menu__controls">
        <Control item={item} available={available} />
      </span>
    </div>
  );
}

/** View's measure: the panes on screen, else the Full screen style. */
function useViewMeasure() {
  const isVolume = useSelector(
    (state) =>
      state.presentation?.toolsConfig?.viewToolGroup?.visibility?.volume,
  );
  const panes = useSelector((state) => state.options.shownPanes) ?? [];
  const style = useSyncExternalStore(subscribeFocusStyle, getFocusStyle);
  if (isVolume && panes.length > 0) {
    const unit = panes.length === 1 ? "pane" : "panes";
    return {
      value: `${panes.length} ${unit}`,
      short: { number: `${panes.length}`, unit },
      share: panes.length / 4,
    };
  }
  const word = style ? styleName(style) : "View";
  return { value: word, short: { number: "", unit: word }, share: null };
}

/** More's measure: who is signed in, or the menu's name. */
function useMoreMeasure() {
  const account = useAccount();
  const name = account?.username;
  if (!name) return { value: "More", short: { number: "", unit: "More" } };
  const shortName = name.length > 8 ? `${name.slice(0, 7)}…` : name;
  return {
    value: name,
    short: { number: "", unit: shortName },
    share: null,
  };
}

const MEASURES = { view: useViewMeasure, more: useMoreMeasure };

function TitleBarMenu({ menuId, items, available }) {
  const [open, setOpen] = useState(false);
  const shut = useRef(() => setOpen(false)).current;
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const panelId = useId();
  useShutOnOutside(open, shut, rootRef, triggerRef);
  const menu = MENUS[menuId];
  const measure = MEASURES[menuId]();
  return (
    <div className="title-menu" data-menu={menuId} ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="notifications-button title-menu__trigger"
        data-tip={menu.tip}
        aria-label={menu.label}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <ButtonMeasure
          icon={menu.icon}
          name={menu.label}
          value={measure.value}
          short={measure.short}
          share={measure.share ?? null}
          tone={measure.share == null ? "none" : "view"}
        />
      </button>
      {/* Hidden, not unmounted, while shut: see the top of this file. */}
      <div
        id={panelId}
        className="title-menu__panel"
        role="group"
        aria-label={menu.label}
        hidden={!open}
      >
        {items.map((item) => (
          <MenuRow
            key={item.id}
            item={item}
            available={available}
            shut={shut}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Everything but the account, in the bar's order: the buttons placed in the
 * bar, then the two menus, then the hidden ones. The account comes after the
 * measures (TitleBarAccount).
 */
export default function TitleBarButtons({ available }) {
  useSettings();
  const inPlace = (place) =>
    TITLE_BAR_ITEMS.filter((item) => placeOf(item) === place);
  const inBar = inPlace(PLACES.BAR).filter(({ id }) => id !== "account");
  const hidden = inPlace(PLACES.HIDDEN);
  return (
    <>
      {inBar.map((item) => (
        <Control key={item.id} item={item} available={available} />
      ))}
      {Object.keys(MENUS).map((menuId) => {
        const items = inPlace(PLACES.MENU).filter(
          ({ menu }) => menu === menuId,
        );
        return items.length > 0 ? (
          <TitleBarMenu
            key={menuId}
            menuId={menuId}
            items={items}
            available={available}
          />
        ) : null;
      })}
      <div className="title-bar-hidden" hidden>
        {hidden.map((item) => (
          <Control key={item.id} item={item} available={available} />
        ))}
      </div>
    </>
  );
}

/** The account's pill, when it is placed in the bar: after the measures. */
export function TitleBarAccount() {
  useSettings();
  const account = TITLE_BAR_ITEMS.find(({ id }) => id === "account");
  return placeOf(account) === PLACES.BAR ? <AccountMenu /> : null;
}

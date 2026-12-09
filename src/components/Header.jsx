import React, { useEffect, useRef, useSyncExternalStore } from "react";
import { useSelector } from "react-redux";

import { Link, useLocation } from "react-router-dom";
import MirabelleLogo from "@/components/MirabelleLogo";
import { getPageHeader } from "@/lib/pageHeader";
import MaterialIcon from "@/components/MaterialIcon";
import CacheStatus from "./CacheStatus";
import AccountMenu from "./AccountMenu";
import AppearanceControl from "@/components/AppearanceControl";
import { PhiStatusChip } from "@/features/phi";
import { SafeScreenshot } from "@/features/safe-screenshot";
import { ExplorerCloseButton } from "@/features/explorer";
import { FocusModeToggle } from "@/features/focus-mode";
import {
  dockFitLevel,
  getFocusStyle,
  subscribeFocusStyle,
} from "@/features/focus-mode/focusStore";
import { ShortcutsButton } from "@/features/shortcuts";
import { SettingsButton } from "@/features/settings";
import { NotificationsButton } from "@/features/notifications";
import ViewportPanesControl from "@/features/volume-view/ViewportPanesControl";
import MaskReviewSwitch from "@/features/mask/MaskReviewSwitch";
import { HEADER_FILTERS_SLOT } from "@/components/FilterPanel";
import { HEADER_NAVIGATION_SLOT } from "@/components/NavigationPanel";
import { HeaderSearch } from "@/features/search";
import { useHomePalette } from "@/lib/homePalette";
import useFitLevel, { childrenStickOut } from "@/hooks/useFitLevel";

import "./Header.css";
import "./HeaderFit.css";

// How many times the bar can give up room (the levels are in HeaderFit.css).
const FIT_LEVELS = 7;
// Where Full screen's Dock style starts the bar: search, Appearance,
// Viewports, Memory and the account are their icons.
const DOCK_FIT_LEVEL = 4;

/**
 * The bar is too full when a control runs off its end, or when the page
 * title is cut short to keep the controls on. A title a page has taken out of
 * the row (the Mask | Review switch stands in for it) isn't part of the fit.
 */
function headerIsCramped(header) {
  if (childrenStickOut(header)) return true;
  const title = header.querySelector(".header-title");
  if (!title || getComputedStyle(title).position === "absolute") return false;
  return title.scrollWidth > title.clientWidth + 1;
}

function Header() {
  const headerRef = useRef(null);
  const focusStyle = useSyncExternalStore(subscribeFocusStyle, getFocusStyle);
  useFitLevel(
    headerRef,
    FIT_LEVELS,
    headerIsCramped,
    dockFitLevel(focusStyle, DOCK_FIT_LEVEL),
  );
  const { pathname } = useLocation();
  const view = useSelector((state) => state.options.view);
  const page = getPageHeader(pathname, view);
  // On the homepage the header wears the page's palette so the two match.
  const homePalette = useHomePalette();
  const onHome = pathname === "/";
  const phiPlaceholder = (
    <span
      className="phi-chip phi-chip--clear"
      title="Open an exam to run PHI Check"
    >
      <MaterialIcon icon="shield" />
      <span className="phi-chip-label">PHI Check</span>
    </span>
  );

  useEffect(() => {
    // Browser tabs/history get the same authored labels, never exam text.
    document.title = `${page.title} · Mirabelle`;
  }, [page.title]);

  return (
    <header
      id="header"
      ref={headerRef}
      className={onHome ? "home-palette" : undefined}
      style={onHome ? homePalette.style : undefined}
    >
      <div id="logo">
        <Link to="/" aria-label="Mirabelle home" data-curator-target="home">
          <MirabelleLogo />
        </Link>
      </div>
      <div id="title">
        <div className="header-title-row">
          <h1 className="header-title">{page.title}</h1>
          <MaskReviewSwitch />
          {page.view && (
            <span className="header-view">
              <MaterialIcon icon={page.view.icon} />
              <span>{page.view.label}</span>
            </span>
          )}
        </div>
        <p className="header-subtitle">{page.description}</p>
      </div>
      {/* The page's exam filters portal in here (components/FilterPanel). */}
      <div id={HEADER_FILTERS_SLOT} className="header-filters" />
      {/* In Full screen, the exam navigation's buttons portal in here
          (components/NavigationPanel). */}
      <div id={HEADER_NAVIGATION_SLOT} className="header-navigation" />
      <HeaderSearch />
      <div className="header-status">
        {page.examSelected ? (
          <PhiStatusChip fallback={phiPlaceholder} />
        ) : (
          phiPlaceholder
        )}
      </div>
      <ViewportPanesControl available={page.showsImages} />
      <FocusModeToggle available={page.showsImages} />
      <SafeScreenshot />
      <ShortcutsButton />
      <SettingsButton />
      <AppearanceControl />
      <CacheStatus />
      <NotificationsButton />
      <AccountMenu />
      <ExplorerCloseButton />
    </header>
  );
}

export default Header;

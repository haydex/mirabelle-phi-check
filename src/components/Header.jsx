import React, { useEffect, useRef } from "react";
import { useSelector } from "react-redux";

import { Link, useLocation } from "react-router-dom";
import MirabelleLogo from "@/components/MirabelleLogo";
import { getPageHeader } from "@/lib/pageHeader";
import MaterialIcon from "@/components/MaterialIcon";
import CacheStatus from "./CacheStatus";
import AccountMenu from "./AccountMenu";
import ExamHistory from "./ExamHistory";
import HeaderCrumbs from "./HeaderCrumbs";
import ProductionLink from "./ProductionLink";
import ShareLink from "./ShareLink";
import SidePanelToggles from "./SidePanelToggles";
import AppearanceControl from "@/components/AppearanceControl";
import { SafeScreenshot } from "@/features/safe-screenshot";
import { ExplorerCloseButton } from "@/features/explorer";
import { FocusModeToggle } from "@/features/focus-mode";
import { useIsDocked, useSideDocks } from "@/features/focus-mode/sideDocks";
import { ShortcutsButton } from "@/features/shortcuts";
import { SettingsButton } from "@/features/settings";
import { NotificationsButton } from "@/features/notifications";
import { ServerStatusButton } from "@/features/server-status";
import ViewportPanesControl from "@/features/volume-view/ViewportPanesControl";
import MaskReviewSwitch from "@/features/mask/MaskReviewSwitch";
import { HEADER_FILTERS_SLOT } from "@/components/FilterPanel";
import { HEADER_NAVIGATION_SLOT } from "@/components/NavigationPanel";
import { HeaderSearch } from "@/features/search";
import { useHomePalette } from "@/lib/homePalette";
import { useGlassStyle } from "@/lib/glassStyle";
import useFitLevel, { childrenStickOut } from "@/hooks/useFitLevel";

import "./Header.css";
import "./HeaderFit.css";

// How many times the bar can give up room (the levels are in HeaderFit.css).
const FIT_LEVELS = 7;
// Where the bar starts as a dock over the images (Full screen's Dock style, or
// hidden): search, Appearance, Viewports, Memory and the account are their
// icons.
const DOCK_FIT_LEVEL = 4;
// Where Glass starts it: a toolbar of icons, as in Apple's apps (Appearance,
// Viewports, Memory and the account), each opening its own menu. The search
// field keeps its width.
const GLASS_FIT_LEVEL = 2;

/**
 * A breadcrumb cut short asks for the levels that fold its words (HeaderFit
 * 1 and 3) and the one that makes search an icon (4), but no more: past
 * those, a cut trail is accepted rather than giving up controls or wrapping
 * the bar.
 */
function crumbsAreCut(header) {
  if (header.matches('[data-fit~="4"]')) return false;
  const nav = header.querySelector(".header-crumbs");
  if (!nav) return false;
  if (nav.scrollWidth > nav.clientWidth + 1) return true;
  return [
    ...nav.querySelectorAll(
      ".header-crumb:not([data-short]) .header-crumb-text",
    ),
  ].some((text) => text.scrollWidth > text.clientWidth + 1);
}

/**
 * The bar is too full when a control runs off its end, or when the page
 * title is cut short to keep the controls on. A title a page has taken out of
 * the row (the Mask | Review switch stands in for it) isn't part of the fit.
 */
function headerIsCramped(header) {
  if (childrenStickOut(header)) return true;
  if (crumbsAreCut(header)) return true;
  const title = header.querySelector(".header-title");
  if (!title || getComputedStyle(title).position === "absolute") return false;
  return title.scrollWidth > title.clientWidth + 1;
}

function Header() {
  const headerRef = useRef(null);
  const { pathname } = useLocation();
  const view = useSelector((state) => state.options.view);
  const page = getPageHeader(pathname, view);
  useSideDocks(page.showsImages);
  const docked = useIsDocked("top");
  const glass = useGlassStyle();
  useFitLevel(
    headerRef,
    FIT_LEVELS,
    headerIsCramped,
    Math.max(docked ? DOCK_FIT_LEVEL : 0, glass ? GLASS_FIT_LEVEL : 0),
  );
  // On the homepage the header wears the page's palette so the two match.
  const homePalette = useHomePalette();
  const onHome = pathname === "/";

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
        <HeaderCrumbs pathname={pathname} title={page.title} />
      </div>
      <ExamHistory available={page.showsImages} />
      {/* The page's exam filters portal in here (components/FilterPanel). */}
      <div id={HEADER_FILTERS_SLOT} className="header-filters" />
      {/* In Full screen, the exam navigation's buttons portal in here
          (components/NavigationPanel). */}
      <div id={HEADER_NAVIGATION_SLOT} className="header-navigation" />
      <HeaderSearch />
      <SidePanelToggles available={page.showsImages} />
      <ViewportPanesControl available={page.showsImages} />
      <FocusModeToggle available={page.showsImages} />
      <SafeScreenshot />
      <ShareLink />
      <ProductionLink />
      <ShortcutsButton />
      <SettingsButton />
      <AppearanceControl />
      <CacheStatus />
      <ServerStatusButton />
      <NotificationsButton />
      <AccountMenu />
      <ExplorerCloseButton />
    </header>
  );
}

export default Header;

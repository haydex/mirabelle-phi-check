import React, { useEffect } from "react";
import { useSelector } from "react-redux";

import { Link, useLocation } from "react-router-dom";
import MirabelleLogo from "@/components/MirabelleLogo";
import { getPageHeader } from "@/lib/pageHeader";
import MaterialIcon from "@/components/MaterialIcon";
import CacheStatus from "./CacheStatus";
import AppearanceControl from "@/components/AppearanceControl";
import { PhiStatusChip } from "@/features/phi";
import { SafeScreenshot } from "@/features/safe-screenshot";
import { FocusModeToggle } from "@/features/focus-mode";
import { ShortcutsButton } from "@/features/shortcuts";
import ViewportPanesControl from "@/features/volume-view/ViewportPanesControl";
import packageInfo from "../../package.json";

import "./Header.css";

function Header() {
  const { pathname } = useLocation();
  const view = useSelector((state) => state.options.view);
  const page = getPageHeader(pathname, view);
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
    <header id="header">
      <div id="logo">
        <Link to="/" aria-label="Mirabelle home" data-curator-target="home">
          <MirabelleLogo />
        </Link>
        <span
          className="header-version"
          aria-label={`Version ${packageInfo.version}`}
        >
          v{packageInfo.version}
        </span>
      </div>
      <div id="title">
        <div className="header-title-row">
          <h1 className="header-title">{page.title}</h1>
          {page.view && (
            <span className="header-view">
              <MaterialIcon icon={page.view.icon} />
              <span>{page.view.label}</span>
            </span>
          )}
        </div>
        <p className="header-subtitle">{page.description}</p>
      </div>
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
      <AppearanceControl />
      <CacheStatus />
      <div id="username" aria-label="Curator workspace">
        <MaterialIcon icon="account_circle" />
        <span>Curator</span>
      </div>
    </header>
  );
}

export default Header;

import React from "react";
import { useLocation } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import {
  hasWorkflow,
  numberId,
  placeOfViewerPath,
  viewerPathOf,
} from "@/features/explorer/explorerPlaces";

import "./ProductionLink.css";

const PRODUCTION_ORIGIN = "https://posda.uams.edu";
const PRODUCTION_APP = `${PRODUCTION_ORIGIN}/mira`;

/** Whether this is production Mirabelle itself. */
export function inProduction() {
  return window.location.origin === PRODUCTION_ORIGIN;
}

/** The viewer page of a review open in the Explorer, or null. */
function viewerPathOfExplorer(pathname) {
  const [page, format, vr, workflow = "review"] = pathname
    .split("/")
    .filter(Boolean);
  const id = numberId(vr);
  if (page !== "explore" || !id || !hasWorkflow(format, workflow)) return null;
  return viewerPathOf({ scope: "vr", format, workflow, id });
}

/**
 * The production address of the review or exam on this page, or null on a page
 * that shows neither. Viewer addresses are the same there, filters included.
 * Production has no Explorer, so a review's grid opens as the review itself.
 *
 * @param {string} pathname without the app's base ("/mira")
 * @returns {string | null}
 */
export function productionUrlOf(pathname) {
  const path = placeOfViewerPath(pathname)
    ? pathname
    : viewerPathOfExplorer(pathname);
  return path && `${PRODUCTION_APP}${path}`;
}

/**
 * The title bar's way to the same review or exam in production Posda, in a new
 * tab. Not shown in production itself, where it would only reopen the page.
 */
export default function ProductionLink() {
  const { pathname } = useLocation();
  const url = productionUrlOf(pathname);
  if (!url || inProduction()) return null;
  return (
    // It looks like the gear in every style, so it shares the gear's class.
    <a
      className="settings-button production-link"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      data-tip="Open in production Posda"
      aria-label="Open in production Posda (new tab)"
    >
      <MaterialIcon icon="open_in_new" />
    </a>
  );
}

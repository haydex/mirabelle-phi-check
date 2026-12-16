import React from "react";
import { Link } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import {
  explorerPathOf,
  numberId,
  placeOfViewerPath,
} from "@/features/explorer/explorerPlaces";
import { explorerReturnFor } from "@/features/explorer/explorerReturn";
import { SCOPE_ICONS } from "@/features/explorer/explorerTones";
import { useExamReview } from "@/lib/examReviews";

import "./HeaderCrumbs.css";

const HOME = Object.freeze({
  label: "Home",
  icon: "home",
  to: "/",
  short: true,
});
const EXPLORER = Object.freeze({
  label: "Explorer",
  icon: "grid_view",
  to: "/explore",
  short: true,
});

/** The review crumb, with the review's number. */
function reviewCrumb(id, to) {
  return { label: "Visual review", icon: SCOPE_ICONS.vr, id, to };
}

function examCrumb(id) {
  return { label: "Exam", icon: SCOPE_ICONS.exam, id };
}

/** Crumbs for an Explorer page: the library, or one review's grid. */
function explorerCrumbs(parts) {
  const id = numberId(parts[2]);
  if (!id) return [HOME, { ...EXPLORER, to: undefined, short: false }];
  return [HOME, EXPLORER, reviewCrumb(id)];
}

/**
 * Crumbs for an exam opened on its own. Its review, once known, links to the
 * grid of all the review's exams: the mask lists hold only the flagged ones,
 * which may leave this exam out.
 */
function loneExamCrumbs({ format, id }, reviewId) {
  const review = numberId(reviewId);
  if (!review) return [HOME, EXPLORER, examCrumb(id)];
  const to = explorerPathOf({ format, id: review });
  return [HOME, EXPLORER, reviewCrumb(review, to), examCrumb(id)];
}

/**
 * Crumbs for a viewer page. The review crumb goes back to the Explorer page
 * the exam was opened from, or else to that review's grid.
 */
function viewerCrumbs(pathname, place, reviewId) {
  if (place.scope === "exam") return loneExamCrumbs(place, reviewId);
  const to = explorerReturnFor(pathname) ?? explorerPathOf(place);
  if (!place.examId) return [HOME, EXPLORER, reviewCrumb(place.id)];
  return [HOME, EXPLORER, reviewCrumb(place.id, to), examCrumb(place.examId)];
}

/**
 * Any other page sits right under Home, named by its header title
 * (lib/pageHeader). An address no route knows keeps the app's name there.
 */
function pageCrumbs(parts, title) {
  if (parts.length === 0) return [{ ...HOME, to: undefined, short: false }];
  const known = title !== "Mirabelle";
  return [HOME, { label: known ? title : "Page not found" }];
}

/**
 * The trail of pages down to this one, on every page. The last crumb is the
 * page itself and has no link. Review and exam crumbs carry their numbers:
 * from the address, or, for the review of an exam opened on its own, from
 * `reviewId` (never exam text).
 *
 * @param {string} pathname without the app's base ("/mira")
 * @param {string} title the page's header title (lib/pageHeader)
 * @param {string | null} [reviewId] the review of a lone exam, if known
 * @returns {{ label: string, icon?: string, id?: string, to?: string,
 *   short?: boolean }[]}
 */
export function getPageCrumbs(pathname, title, reviewId = null) {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] === "explore") return explorerCrumbs(parts);
  const place = placeOfViewerPath(pathname);
  return place
    ? viewerCrumbs(pathname, place, reviewId)
    : pageCrumbs(parts, title);
}

/** Icon, words and number. Safe Screenshot hides `.header-crumb-id`. */
function CrumbContent({ crumb }) {
  return (
    <>
      {crumb.icon && (
        <MaterialIcon icon={crumb.icon} className="header-crumb-icon" />
      )}
      <span className="header-crumb-text">
        <span className="header-crumb-label">{crumb.label}</span>
        {crumb.id && <span className="header-crumb-id"> {crumb.id}</span>}
      </span>
    </>
  );
}

function Crumb({ crumb, last }) {
  // HeaderFit.css may fold a crumb's words away (`data-short`: to its icon;
  // with a number: to icon and number), so it keeps them as a tooltip (fixed
  // words only, never the number).
  const foldable = crumb.short || Boolean(crumb.id);
  const shared = {
    className: "header-crumb",
    "data-short": crumb.short ? "" : undefined,
    title: foldable ? crumb.label : undefined,
  };
  if (last || !crumb.to) {
    return (
      <span {...shared} aria-current={last ? "page" : undefined}>
        <CrumbContent crumb={crumb} />
      </span>
    );
  }
  return (
    <Link {...shared} to={crumb.to}>
      <CrumbContent crumb={crumb} />
    </Link>
  );
}

/**
 * The header's second line: a breadcrumb on every page. It keeps the
 * subtitle's class, so Full screen, the fit levels and Safe Screenshot
 * treat it as they did the page's description.
 */
export default function HeaderCrumbs({ pathname, title }) {
  const place = placeOfViewerPath(pathname);
  // Only DICOM exams are filed here: a NIfTI file can share an IEC's number.
  const loneExam =
    place?.scope === "exam" && place.format === "dicom" ? place.id : null;
  const reviewId = useExamReview(loneExam);
  const crumbs = getPageCrumbs(pathname, title, reviewId);
  return (
    <nav className="header-subtitle header-crumbs" aria-label="Breadcrumb">
      {crumbs.map((crumb, index) => (
        <React.Fragment key={crumb.label}>
          {index > 0 && (
            <MaterialIcon icon="chevron_right" className="header-crumb-sep" />
          )}
          <Crumb crumb={crumb} last={index === crumbs.length - 1} />
        </React.Fragment>
      ))}
    </nav>
  );
}

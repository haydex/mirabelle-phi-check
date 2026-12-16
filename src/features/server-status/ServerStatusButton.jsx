/**
 * The title bar's server status: whether Posda and its Masker are working. A
 * dot on the button says it at a glance (green: fine, "!": something is
 * wrong), and the panel under it says what and what to do. What is checked
 * and when is in serverStatus.js.
 */
import React, { useEffect, useId } from "react";
import { useLocation } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import {
  numberId,
  placeOfViewerPath,
} from "@/features/explorer/explorerPlaces";
import useHeaderPanel from "@/hooks/useHeaderPanel";
import { useConnectionNotice } from "@/lib/connectionProblems";
import { useExamReview } from "@/lib/examReviews";
import { messages } from "@/lib/messages";

import {
  describeMasker,
  describePosda,
  formatAge,
  worstTone,
} from "./describeStatus";
import {
  checkServer,
  startChecking,
  useServerStatus,
  watchReview,
} from "./serverStatus";

import "./serverStatus.css";

const copy = messages.serverStatus;

const needsAttention = (tone) => tone === "warning" || tone === "danger";

/** The DICOM review on this page, or null. NIfTI exams have no masks. */
function useReviewOnPage() {
  const { pathname } = useLocation();
  const place = placeOfViewerPath(pathname);
  const isDicomExam = place?.scope === "exam" && place.format === "dicom";
  const examReview = useExamReview(isDicomExam ? place.id : null);
  if (isDicomExam) return numberId(examReview);
  if (place) return place.format === "dicom" ? place.id : null;
  const [page, format, id] = pathname.split("/").filter(Boolean);
  return page === "explore" && format === "dicom" ? numberId(id) : null;
}

export default function ServerStatusButton() {
  const status = useServerStatus();
  const notice = useConnectionNotice();
  const reviewId = useReviewOnPage();
  const { open, placement, toggle, buttonRef, panelRef } = useHeaderPanel();
  const panelId = useId();
  useEffect(startChecking, []);
  useEffect(() => watchReview(reviewId), [reviewId]);

  const posda = describePosda(status.posda, notice);
  const masker = describeMasker(status);
  const tone = worstTone([posda.tone, masker.tone]);

  return (
    <>
      {/* It looks like the activity log's in every style, so it shares the
          class. */}
      <button
        type="button"
        className="notifications-button server-status-button"
        ref={buttonRef}
        data-tip={copy.title}
        aria-label={copy.buttonLabel(posda.state, masker.state)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
      >
        <MaterialIcon icon="dns" />
        <span
          className="server-status-mark"
          data-tone={tone}
          aria-hidden="true"
        >
          {needsAttention(tone) && "!"}
        </span>
      </button>
      {open && (
        <section
          id={panelId}
          ref={panelRef}
          className="notifications-panel server-status-panel"
          style={placement}
          role="dialog"
          aria-label={copy.title}
        >
          <PanelHead checking={status.checking} />
          <div className="server-status-rows" aria-live="polite">
            <StatusRow icon="database" name={copy.posda.name} {...posda} />
            <StatusRow icon="ink_eraser" name={copy.masker.name} {...masker}>
              {masker.isCurrent && <MaskerFacts reading={status.masker} />}
            </StatusRow>
          </div>
          <p className="server-status-foot">{describeCheck(status.posda)}</p>
        </section>
      )}
    </>
  );
}

function PanelHead({ checking }) {
  return (
    <div className="notifications-panel__head">
      <h2 className="notifications-panel__title">{copy.title}</h2>
      <button
        type="button"
        className="notifications-panel__clear"
        disabled={checking}
        onClick={checkServer}
      >
        {checking ? copy.checking : copy.checkNow}
      </button>
    </div>
  );
}

function StatusRow({ icon, name, state, note, tone, children }) {
  return (
    <section className="server-status-row" aria-label={name}>
      <MaterialIcon icon={icon} className="server-status-row__icon" />
      <div className="server-status-row__body">
        <div className="server-status-row__head">
          <h3>{name}</h3>
          <span className="server-status-row__state" data-tone={tone}>
            {state}
          </span>
        </div>
        {note && <p>{note}</p>}
        {children}
      </div>
    </section>
  );
}

function MaskerFacts({ reading }) {
  const { counts, review, longestWait, basis } = copy.masker;
  return (
    <>
      <dl className="server-status-counts">
        {Object.entries(counts).map(([key, label]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{reading[key].toLocaleString("en-US")}</dd>
          </div>
        ))}
      </dl>
      {reading.waitMs !== null && (
        <p>{longestWait(formatAge(reading.waitMs))}</p>
      )}
      <p>
        {review} {reading.reviewId}. {basis}
      </p>
    </>
  );
}

function describeCheck(posda) {
  if (!posda) return copy.notChecked;
  const time = new Date(posda.at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return copy.checkedAt(time);
}

/**
 * The title bar's server status: whether Posda and its Masker are working. A
 * ring like the Memory button's says it at a glance (how quickly Posda
 * answers, or in amber or red what is wrong), a card shows the way to both
 * while the pointer rests on it (ServerPeek.jsx), and a press opens the same
 * with all its details (ServerPanel.jsx). What is checked and when is in serverStatus.js.
 */
import React, { useEffect, useId } from "react";
import { useLocation } from "react-router-dom";

import ButtonMeasure from "@/components/ButtonMeasure";
import {
  numberId,
  placeOfViewerPath,
} from "@/features/explorer/explorerPlaces";
import useHeaderPanel from "@/hooks/useHeaderPanel";
import useHoverCard from "@/hooks/useHoverCard";
import { useConnectionNotice } from "@/lib/connectionProblems";
import { useExamReview } from "@/lib/examReviews";
import { messages } from "@/lib/messages";

import ServerPanel from "./ServerPanel";
import ServerPeek from "./ServerPeek";
import { describeMasker, describePosda } from "./describeStatus";
import { buttonMeasure } from "./measures";
import { startChecking, useServerStatus, watchReview } from "./serverStatus";

import "./serverStatus.css";

const copy = messages.serverStatus;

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
  const peekId = useId();
  const [peekAsked, peekHandlers, cardHandlers] = useHoverCard();
  // Never over the open panel, which says it all.
  const peekShown = peekAsked && !open;
  useEffect(startChecking, []);
  useEffect(() => watchReview(reviewId), [reviewId]);

  const posda = describePosda(status.posda, notice);
  const masker = describeMasker(status);

  return (
    <>
      {/* It sits with the activity log's in every style, so it shares the
          class. */}
      <button
        type="button"
        className="notifications-button server-status-button"
        ref={buttonRef}
        // The card stands in for the tooltip.
        data-tip=""
        aria-label={copy.buttonLabel(posda.state, masker.state)}
        aria-describedby={peekShown ? peekId : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
        {...peekHandlers}
      >
        <ButtonMeasure {...buttonMeasure(posda, masker, status.posda)} />
      </button>
      {peekShown && (
        <ServerPeek
          id={peekId}
          buttonRef={buttonRef}
          status={status}
          posda={posda}
          masker={masker}
          onOpen={toggle}
          hoverHandlers={cardHandlers}
        />
      )}
      {open && (
        <ServerPanel
          id={panelId}
          panelRef={panelRef}
          placement={placement}
          status={status}
          posda={posda}
          masker={masker}
        />
      )}
    </>
  );
}

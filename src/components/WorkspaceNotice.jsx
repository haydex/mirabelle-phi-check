import React from "react";

import MaterialIcon from "./MaterialIcon";
import { messages } from "@/lib/messages";
import { useNotifyWhenShown } from "@/lib/notificationLog";
import "./WorkspaceNotice.css";

const panelCopy = messages.pages.panelCrash;

/**
 * The exam pages: Mask, Mask review, DICOM and NIfTI review. An error there
 * shows inside the page, never in its place, so the curator still sees every
 * panel and the viewport grid around it.
 *
 * @param {string} pathname
 */
export function isWorkspacePath(pathname) {
  return /^\/(mask|review)\//.test(pathname);
}

/**
 * A message over the viewer's place in the middle panel. The panes stay drawn
 * behind it and the operations bar under it stays usable. The middle panel
 * takes `data-notice` alongside it, which hides the viewer's own placeholder.
 */
export function ViewerAreaNotice({ children }) {
  return <div className="viewer-area-notice">{children}</div>;
}

/**
 * In the place of one side card that threw while rendering: the other cards,
 * the viewer and the title bar carry on.
 *
 * @param {object} props
 * @param {() => void} props.onRetry
 */
export function PanelCrashCard({ onRetry }) {
  useNotifyWhenShown(panelCopy.message);
  return (
    <div className="side-panel panel-crash-card" role="alert">
      <div className="wrapper">
        <MaterialIcon icon="error" className="panel-crash-card__icon" />
        <p className="panel-crash-card__message">{panelCopy.message}</p>
        <button type="button" onClick={onRetry}>
          <MaterialIcon icon="refresh" />
          {panelCopy.retry}
        </button>
      </div>
    </div>
  );
}

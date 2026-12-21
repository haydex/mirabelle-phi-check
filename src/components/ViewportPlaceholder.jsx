import React from "react";

import { messages } from "@/lib/messages";
import "./ViewportPlaceholder.css";

/**
 * Neutral, muted placeholder shown in an image viewport when there is nothing
 * to display (e.g. a load failed, or no item is selected).
 *
 * Deliberately NOT styled as an error: actual failures are surfaced to the
 * user as toasts, so the viewport itself stays clean.
 *
 * @param {object} props
 * @param {string} [props.message]
 * @param {string} [props.detail] One quieter line under the message: what
 *   happens next, or what to do.
 * @param {string} [props.icon] Material symbol above the message.
 * @param {{label: string, onClick: function, icon?: string}} [props.action]
 *   Optional action button below the message (e.g. "Reload Image" after a
 *   failed load).
 */
export default function ViewportPlaceholder({
  message = messages.viewport.noImage,
  detail,
  icon = "image",
  action,
}) {
  return (
    <div className="viewport-placeholder">
      <span
        className="viewport-placeholder__icon material-symbols-outlined"
        aria-hidden="true"
      >
        {icon}
      </span>
      <p className="viewport-placeholder__message">{message}</p>
      {detail && <p className="viewport-placeholder__detail">{detail}</p>}
      {action && (
        <button type="button" className="mt-4" onClick={action.onClick}>
          {action.icon && (
            <span className="material-symbols-outlined" aria-hidden="true">
              {action.icon}
            </span>
          )}
          {action.label}
        </button>
      )}
    </div>
  );
}

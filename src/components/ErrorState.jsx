import React from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { messages } from "@/lib/messages";
import { useNotifyWhenShown } from "@/lib/notificationLog";
import "./ErrorState.css";

// A plain link rather than the router's: these pages also show where there's
// no router (the viewer failing to start), and a fresh start is the point.
const HOME_URL = "/mira/";

const RELOAD = {
  label: messages.pages.reload,
  icon: "refresh",
  onClick: () => window.location.reload(),
};

const HOME = { label: messages.pages.home, icon: "home", href: HOME_URL };

/**
 * Full-page state for when a page can't be shown at all: a crash, an address
 * that matches no page, or the image viewer failing to start. Not for image
 * viewports, whose load failures are toasts, nor for problems reaching Posda,
 * which are the banner under the header (ConnectionNotice).
 *
 * @param {object} props
 * @param {string} [props.icon]      Material Symbols name.
 * @param {string} [props.title]
 * @param {string} [props.message]
 * @param {string[]} [props.notes]   More to say, under the message.
 * @param {string[]} [props.steps]   What to try, in order.
 * @param {"danger" | "warning"} [props.tone] The icon's colour.
 * @param {Action[]} [props.actions] Buttons; the first is the main one.
 * @param {string} [props.detail]    Short technical detail, like the HTTP
 *   status. Never an error's message or a server's reply: either can quote PHI.
 * @param {() => void} [props.onRetry] Adds a "Try again" button first.
 *
 * @typedef {object} Action
 * @property {string} label
 * @property {string} [icon]
 * @property {string} [href]   makes it a link
 * @property {() => void} [onClick]
 */
export default function ErrorState({
  icon = "error",
  title = messages.pages.crash.title,
  message = messages.errors.generic,
  notes = [],
  steps = [],
  tone = "danger",
  actions = [],
  detail,
  onRetry,
}) {
  const buttons = onRetry
    ? [{ label: "Try again", icon: "refresh", onClick: onRetry }, ...actions]
    : actions;
  return (
    <div className={`error-state error-state--${tone}`} role="alert">
      <div className="error-state__card">
        <span className="error-state__icon">
          <MaterialIcon icon={icon} />
        </span>
        <h1 className="error-state__title">{title}</h1>
        <p className="error-state__message">{message}</p>
        {notes.map((note) => (
          <p key={note} className="error-state__note">
            {note}
          </p>
        ))}
        {steps.length > 0 && (
          <ol className="error-state__steps">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        )}
        {buttons.length > 0 && (
          <div className="error-state__actions">
            {buttons.map((action, index) => (
              <ErrorAction
                key={action.label}
                action={action}
                primary={index === 0}
              />
            ))}
          </div>
        )}
        {detail ? <p className="error-state__detail">{detail}</p> : null}
      </div>
    </div>
  );
}

function ErrorAction({ action, primary }) {
  const className = primary
    ? "error-state__action error-state__action--primary"
    : "error-state__action";
  const content = (
    <>
      {action.icon && <MaterialIcon icon={action.icon} />}
      {action.label}
    </>
  );
  if (action.href) {
    return (
      <a className={className} href={action.href}>
        {content}
      </a>
    );
  }
  return (
    <button type="button" className={className} onClick={action.onClick}>
      {content}
    </button>
  );
}

// The pages below go in the bell's list too. Not ErrorState itself: the
// connection page uses it, and connectionProblems.js lists those problems.
function useNotifyPage({ title, message }, detail = null) {
  const shownDetail = [message, detail].filter(Boolean).join(" · ");
  useNotifyWhenShown(title, { detail: shownDetail });
}

/** The address matches no page. */
export function NotFoundState() {
  useNotifyPage(messages.pages.notFound);
  return (
    <ErrorState
      icon="travel_explore"
      {...messages.pages.notFound}
      actions={[HOME]}
    />
  );
}

/**
 * A page threw while rendering.
 *
 * @param {object} props
 * @param {string} [props.message] an ApiError's userMessage, if it was one
 * @param {string | null} [props.detail] the HTTP status, if a request failed
 */
export function CrashState({ message, detail }) {
  const shownMessage = message ?? messages.pages.crash.message;
  useNotifyPage({ ...messages.pages.crash, message: shownMessage }, detail);
  return (
    <ErrorState
      {...messages.pages.crash}
      message={shownMessage}
      actions={[RELOAD, HOME]}
      detail={detail}
    />
  );
}

/** The image viewer (Cornerstone) couldn't start, so no page can show images. */
export function ViewerFailedState() {
  useNotifyPage(messages.pages.viewerFailed);
  return (
    <ErrorState
      icon="broken_image"
      {...messages.pages.viewerFailed}
      actions={[RELOAD]}
    />
  );
}

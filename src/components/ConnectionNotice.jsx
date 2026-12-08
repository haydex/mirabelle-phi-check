import React from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { useConnectionPageKind } from "@/components/ConnectionPage";
import SignInDialog from "@/components/SignInDialog";
import {
  hideConnectionNotice,
  ON_DEV_SERVER,
  openSignIn,
  shownKind,
  useConnectionNotice,
} from "@/lib/connectionProblems";
import { messages } from "@/lib/messages";

import "./ConnectionNotice.css";

const LOOK = {
  signedOut: { icon: "lock_person", tone: "warning" },
  unreachable: { icon: "vpn_lock", tone: "danger" },
  offline: { icon: "wifi_off", tone: "danger" },
  serverDown: { icon: "cloud_off", tone: "danger" },
  slow: { icon: "hourglass_top", tone: "info" },
};

/**
 * The banner under the header for a problem reaching Posda: not signed in,
 * Posda out of reach, Posda not answering, offline, or a request that's taking
 * long (lib/connectionProblems). It says what to do, and goes away by itself
 * once requests get through again. It is for a problem that comes up over an
 * exam on screen: with nothing loaded yet, ConnectionPage shows instead.
 *
 * Not being signed in also brings up the sign-in screen (SignInDialog), which
 * the banner's Sign in button reopens after a "Not now".
 *
 * Its slot is always rendered, even when empty: it's a row of the app's grid,
 * of no height, and the banner floats over the page below (ConnectionNotice.css).
 */
export default function ConnectionNotice() {
  const notice = useConnectionNotice();
  const kind = shownKind(notice);
  // With nothing loaded, the problem has the page to itself (ConnectionPage).
  const onPage = useConnectionPageKind() !== null;
  return (
    <div className="connection-notice-slot">
      {kind && kind !== notice.hidden && !onPage && (
        <Banner key={kind} kind={kind} notice={notice} />
      )}
      {notice.signInOpen && <SignInDialog notice={notice} />}
    </div>
  );
}

function Banner({ kind, notice }) {
  const copy = messages.connection[kind];
  const { icon, tone } = LOOK[kind];
  return (
    <section
      className={`connection-notice connection-notice--${tone}`}
      role={kind === "slow" ? "status" : "alert"}
      aria-labelledby="connection-notice-title"
    >
      <MaterialIcon icon={icon} className="connection-notice__icon" />
      <div className="connection-notice__text">
        <h2 id="connection-notice-title" className="connection-notice__title">
          {copy.title}
          {notice.status ? (
            <span className="connection-notice__status">
              HTTP {notice.status}
            </span>
          ) : null}
        </h2>
        {bodyOf(kind, notice).map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <div className="connection-notice__actions">
        {/* The dev server is signed in by its .env token, not by a curator. */}
        {kind === "signedOut" && !ON_DEV_SERVER && (
          <button
            type="button"
            className="connection-notice__action connection-notice__action--primary"
            onClick={openSignIn}
          >
            <MaterialIcon icon="login" />
            {messages.connection.signIn}
          </button>
        )}
        {offersReload(kind, notice) && (
          <button
            type="button"
            className="connection-notice__action"
            onClick={() => window.location.reload()}
          >
            <MaterialIcon icon="refresh" />
            {messages.connection.reload}
          </button>
        )}
        <button
          type="button"
          className="connection-notice__hide"
          aria-label={messages.connection.hide}
          title={messages.connection.hide}
          onClick={hideConnectionNotice}
        >
          <MaterialIcon icon="close" />
        </button>
      </div>
    </section>
  );
}

function bodyOf(kind, { changeFailed, status }) {
  const copy = messages.connection[kind];
  const lines = [
    changeFailed && copy.bodyAfterChange ? copy.bodyAfterChange : copy.body,
  ];
  if (kind === "signedOut" && status === 403) lines.push(copy.forbidden);
  if (kind === "signedOut" && ON_DEV_SERVER) lines.push(copy.devServer);
  return lines;
}

// Reloading would lose a change that didn't save, and can't help while
// offline or while a request is still on its way.
function offersReload(kind, { changeFailed }) {
  return !changeFailed && kind !== "offline" && kind !== "slow";
}

import React from "react";
import { useLocation, useNavigate } from "react-router-dom";

import ErrorState from "@/components/ErrorState";
import {
  leavesPageEmpty,
  ON_DEV_SERVER,
  openSignIn,
  useConnectionNotice,
} from "@/lib/connectionProblems";
import { messages } from "@/lib/messages";

const copy = messages.connection;

const LOOK = {
  signedOut: { icon: "lock_person", tone: "warning" },
  unreachable: { icon: "vpn_lock", tone: "danger" },
  offline: { icon: "wifi_off", tone: "danger" },
  serverDown: { icon: "cloud_off", tone: "danger" },
};

// The home page and the dev pages show without Posda, so there a problem
// reaching it stays a banner.
function needsPosda(pathname) {
  return pathname !== "/" && !pathname.startsWith("/dev/");
}

/**
 * The connection problem that takes the page's place, or null when the page
 * shows as usual (with the banner, if there is a problem).
 *
 * @returns {import("@/lib/connectionProblems").Problem | null}
 */
export function useConnectionPageKind() {
  const notice = useConnectionNotice();
  const { pathname } = useLocation();
  return needsPosda(pathname) && leavesPageEmpty(notice)
    ? notice.problem
    : null;
}

/**
 * A problem reaching Posda, shown in the page's place when nothing has loaded:
 * the page would otherwise be empty panels under the banner, which looks
 * broken. Says what's wrong and what to try, like the banner does.
 *
 * @param {object} props
 * @param {import("@/lib/connectionProblems").Problem} props.kind
 */
export default function ConnectionPage({ kind }) {
  const { status } = useConnectionNotice();
  const navigate = useNavigate();
  // Through the router: with Posda out of reach, a fresh page load could fail.
  const home = {
    label: messages.pages.home,
    icon: "home",
    onClick: () => navigate("/"),
  };
  return (
    <ErrorState
      {...LOOK[kind]}
      {...copy.page[kind]}
      notes={notesOf(kind, status)}
      actions={[...actionsOf(kind), home]}
      detail={status ? `HTTP ${status}` : undefined}
    />
  );
}

function notesOf(kind, status) {
  if (kind !== "signedOut") return [];
  return [
    status === 403 && copy.signedOut.forbidden,
    ON_DEV_SERVER && copy.signedOut.devServer,
  ].filter(Boolean);
}

const RELOAD = {
  label: copy.reload,
  icon: "refresh",
  onClick: () => window.location.reload(),
};

const SIGN_IN = { label: copy.signIn, icon: "login", onClick: openSignIn };

function actionsOf(kind) {
  // Reloading can't help while offline: the page comes back by itself.
  if (kind === "offline") return [];
  // The dev server is signed in by its .env token, not by a curator.
  if (kind === "signedOut" && !ON_DEV_SERVER) return [SIGN_IN, RELOAD];
  return [RELOAD];
}

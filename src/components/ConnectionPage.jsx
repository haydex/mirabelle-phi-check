import React, { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import ErrorState from "@/components/ErrorState";
import { isWorkspacePath } from "@/components/WorkspaceNotice";
import {
  leavesPageEmpty,
  ON_DEV_SERVER,
  openSignIn,
  useConnectionNotice,
} from "@/lib/connectionProblems";
import { messages } from "@/lib/messages";
import { loadAccount } from "@/lib/posdaSession";

const copy = messages.connection;

// The problems that can end without the curator doing anything here: the VPN
// comes back, Posda restarts. (Offline already ends by the browser's own
// "online" event, and signing in has its own screen.)
const RECHECKED = new Set(["unreachable", "serverDown"]);
const RECHECK_MS = 10_000;

/**
 * Asks Posda again, every RECHECK_MS and whenever the window comes back to the
 * front, while nothing has loaded because of `kind` (AppLayout, on every
 * page). The question is the account request the app makes at start
 * (read-only, small). Like any request, its answer clears the problem
 * (lib/http), and then AppLayout mounts the page again so it loads. A check
 * waits for the last to end, since off the VPN one can hang for a minute.
 *
 * @param {import("@/lib/connectionProblems").Problem | null} kind
 */
export function useRecheckPosda(kind) {
  useEffect(() => {
    if (!RECHECKED.has(kind)) return undefined;
    let timer = 0;
    let checking = false;
    let stopped = false;

    async function check() {
      if (checking || stopped) return;
      checking = true;
      clearTimeout(timer);
      await loadAccount(); // Logs a failure itself, never throws.
      checking = false;
      if (!stopped) timer = setTimeout(check, RECHECK_MS);
    }

    timer = setTimeout(check, RECHECK_MS);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
    };
  }, [kind]);
}

const LOOK = {
  signedOut: { icon: "lock_person", tone: "warning" },
  unreachable: { icon: "vpn_lock", tone: "danger" },
  offline: { icon: "wifi_off", tone: "danger" },
  serverDown: { icon: "cloud_off", tone: "danger" },
};

/**
 * The connection problem an exam page shows over its viewer's place, or null
 * when it shows the banner instead (or nothing is wrong). Other pages keep the
 * banner and say themselves what didn't load (the Explorer's list, say).
 *
 * @returns {import("@/lib/connectionProblems").Problem | null}
 */
export function useConnectionPageKind() {
  const notice = useConnectionNotice();
  const { pathname } = useLocation();
  return isWorkspacePath(pathname) && leavesPageEmpty(notice)
    ? notice.problem
    : null;
}

/**
 * A problem reaching Posda when nothing has loaded, shown over an exam page's
 * viewer (RouteLayout): every panel stays drawn around it, and its images
 * would otherwise read "No image" with no reason given. Says what's wrong and
 * what to try, like the banner does.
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
  if (RECHECKED.has(kind)) return [copy.recheck];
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

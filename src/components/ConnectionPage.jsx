import React, { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import ErrorState from "@/components/ErrorState";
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
 * front, while the page shows `kind`. The question is the account request the
 * app makes at start (read-only, small). Like any request, its answer clears
 * the problem (lib/http), and then the page itself mounts and loads. A check
 * waits for the last to end, since off the VPN one can hang for a minute.
 */
function useRecheckPosda(kind) {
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
  useRecheckPosda(kind);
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

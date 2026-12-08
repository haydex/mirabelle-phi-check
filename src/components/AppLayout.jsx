import React, { useEffect } from "react";
import { useDispatch } from "react-redux";
import { Outlet, useLocation } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import Header from "./Header";
import ConnectionNotice from "./ConnectionNotice";
import ConnectionPage, { useConnectionPageKind } from "./ConnectionPage";

import "./AppLayout.css";
import "./notifications.css";
import ErrorBoundary from "./ErrorBoundary";
import TestError from "./TestError";
import useDecimateInUrl from "@/hooks/useDecimateInUrl";
import useErrorsPerImage from "@/hooks/useErrorsPerImage";
import CuratorAssistant from "@/features/curator-assistant/CuratorAssistant";
import { useRecordVisitedPlaces } from "@/features/explorer";
import { ShortcutLayer } from "@/features/shortcuts";
import { setLoading } from "@/features/optionSlice";

// The page that was loading is gone once the connection page takes its place,
// and nothing else would lower its "loading" flag: the app-wide spinner
// (LoadingOverlay) stayed on top of the error. The page raises it again
// itself when it mounts once Posda answers.
function useNoSpinnerOverConnectionPage(connectionPageKind) {
  const dispatch = useDispatch();
  useEffect(() => {
    if (connectionPageKind) dispatch(setLoading(false));
  }, [connectionPageKind, dispatch]);
}

export default function AppLayout() {
  const { pathname } = useLocation();
  useDecimateInUrl();
  useErrorsPerImage();
  useRecordVisitedPlaces();
  const connectionPageKind = useConnectionPageKind();
  useNoSpinnerOverConnectionPage(connectionPageKind);

  return (
    <div id="app">
      <Toaster
        position="top-center"
        containerClassName="app-toaster"
        toastOptions={{
          // Base look. Colors come from CSS variables that flip with the OS
          // color scheme (see notifications.css). Per-type accents are added
          // via class names in notify.js.
          style: {
            background: "var(--toast-bg)",
            color: "var(--toast-fg)",
            boxShadow: "var(--toast-shadow)",
            borderRadius: "var(--ui-radius-control)",
            padding: "11px 14px",
            maxWidth: "440px",
            fontSize: "1rem",
            lineHeight: "1.4",
          },
          success: {
            iconTheme: {
              primary: "var(--toast-success)",
              secondary: "var(--toast-bg)",
            },
          },
          error: {
            iconTheme: {
              primary: "var(--toast-error)",
              secondary: "var(--toast-bg)",
            },
            ariaProps: { role: "alert", "aria-live": "assertive" },
          },
        }}
      />
      <Header />
      <ConnectionNotice />
      {/* A page that crashes shows its error under the header, so the curator
          can still go elsewhere, and leaving the page clears it. */}
      <ErrorBoundary resetKey={pathname}>
        {/* Nothing could load: say so in the page's place, not over its empty
            panels. The page mounts again, and loads, once requests work. */}
        {connectionPageKind ? (
          <ConnectionPage kind={connectionPageKind} />
        ) : (
          <Outlet />
        )}
      </ErrorBoundary>
      <CuratorAssistant />
      {/* Tooltips, key hints and the shortcut sheet, for every page. */}
      <ShortcutLayer />
    </div>
  );
}

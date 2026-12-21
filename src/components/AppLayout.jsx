import React, { Fragment, useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { Outlet, useLocation } from "react-router-dom";
import AppToaster from "./AppToaster";
import Header from "./Header";
import TopProgressLine from "./TopProgressLine";
import ConnectionNotice from "./ConnectionNotice";
import { useConnectionPageKind, useRecheckPosda } from "./ConnectionPage";
import PageCrashState from "./PageCrashState";

import "./AppLayout.css";
import "./notifications.css";
import ErrorBoundary from "./ErrorBoundary";
import TestError from "./TestError";
import useDecimateInUrl from "@/hooks/useDecimateInUrl";
import useErrorsPerImage from "@/hooks/useErrorsPerImage";
import CuratorAssistant from "@/features/curator-assistant/CuratorAssistant";
import { useRecordVisitedPlaces } from "@/features/explorer";
import { ViewerHost } from "@/features/native-view";
import { ShortcutLayer } from "@/features/shortcuts";
import { setLoading } from "@/features/optionSlice";
import { leavesPageEmpty, useConnectionNotice } from "@/lib/connectionProblems";

// The exam page's requests failed, and nothing else would lower its "loading"
// flag: the top progress line kept running over the connection card. The
// page raises it again itself when it mounts once Posda answers.
function useNoSpinnerOverConnectionPage(connectionPageKind) {
  const dispatch = useDispatch();
  useEffect(() => {
    if (connectionPageKind) dispatch(setLoading(false));
  }, [connectionPageKind, dispatch]);
}

/**
 * A key for the page that changes once Posda answers after nothing could
 * load: the page, its requests all failed, mounts again and loads.
 *
 * @param {boolean} pageEmpty
 */
function usePageKeyAcrossReconnect(pageEmpty) {
  const [reconnects, setReconnects] = useState(0);
  const wasEmpty = useRef(pageEmpty);
  useEffect(() => {
    if (wasEmpty.current && !pageEmpty) setReconnects((count) => count + 1);
    wasEmpty.current = pageEmpty;
  }, [pageEmpty]);
  return reconnects;
}

export default function AppLayout() {
  const { pathname } = useLocation();
  useDecimateInUrl();
  useErrorsPerImage();
  useRecordVisitedPlaces();
  const connectionPageKind = useConnectionPageKind();
  useNoSpinnerOverConnectionPage(connectionPageKind);
  const notice = useConnectionNotice();
  const pageEmpty = leavesPageEmpty(notice);
  useRecheckPosda(pageEmpty ? notice.problem : null);
  const pageKey = usePageKeyAcrossReconnect(pageEmpty);

  return (
    <div id="app">
      <AppToaster />
      <TopProgressLine />
      <Header />
      <ConnectionNotice />
      {/* A page that crashes shows its error under the header, so the curator
          can still go elsewhere, and leaving the page clears it. An exam page
          keeps its panels and viewport grid around it (PageCrashState). */}
      <ErrorBoundary resetKey={pathname} fallback={<PageCrashState />}>
        {/* Nothing could load: the page stays, every panel drawn, and says
            why (an exam page over its viewer, others with the banner). It
            mounts again, and loads, once requests work. */}
        <Fragment key={pageKey}>
          <Outlet />
        </Fragment>
        {/* The Native viewer, drawn into the place an exam page lends it, so
            it stays on screen from one page and exam to the next. */}
        <ViewerHost />
      </ErrorBoundary>
      <CuratorAssistant />
      {/* Tooltips, key hints and the shortcut sheet, for every page. */}
      <ShortcutLayer />
    </div>
  );
}

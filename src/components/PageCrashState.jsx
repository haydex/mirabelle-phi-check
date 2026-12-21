import React from "react";
import { useLocation, useMatches } from "react-router-dom";

import ErrorBoundary from "./ErrorBoundary";
import { CrashState } from "./ErrorState";
import NavigationPanel from "./NavigationPanel";
import RouteLayout from "./RouteLayout";
import ViewportGridPlaceholder from "./ViewportGridPlaceholder";
import { isWorkspacePath } from "./WorkspaceNotice";
import DetailsPanel from "@/features/details/DetailsPanel";
import { messages } from "@/lib/messages";
import ToolsWithoutExam from "@/features/tools/ToolsWithoutExam";

/**
 * A page that threw while rendering. On an exam page the crash shows in the
 * viewer's place, inside a page with every panel still drawn: Navigation, to
 * open another exam, Tools, Details (values hidden), the PHI check and
 * Mirabelle Info. Elsewhere, and should that page itself fail, the plain
 * crash page under the title bar.
 *
 * @param {object} props
 * @param {string} [props.message] an ApiError's userMessage, if it was one
 * @param {string | null} [props.detail] the HTTP status, if a request failed
 */
export default function PageCrashState({ message, detail }) {
  const { pathname } = useLocation();
  const crash = <CrashState message={message} detail={detail} />;
  if (!isWorkspacePath(pathname)) return crash;
  return (
    <ErrorBoundary fallback={crash}>
      <WorkspaceCrashPage crash={crash} />
    </ErrorBoundary>
  );
}

function WorkspaceCrashPage({ crash }) {
  // The exam page's own address, read here above it (as PaneGrid does).
  const { iec, file } = useMatches().at(-1)?.params ?? {};
  return (
    <RouteLayout
      panels={{
        navigation: (
          <NavigationPanel
            hasNext={false}
            hasPrevious={false}
            currentId={iec ?? file}
            idLabel={file ? "File" : "IEC"}
          />
        ),
        tools: <ToolsWithoutExam />,
        details: <DetailsPanel details={null} />,
      }}
      middlePanel={
        <ViewportGridPlaceholder paneNote={messages.viewport.paneNote.crash} />
      }
      notice={crash}
      showLeftPanel
      showRightPanel
    />
  );
}

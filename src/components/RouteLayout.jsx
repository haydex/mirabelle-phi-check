import React from "react";
import { useSelector } from "react-redux";
import ErrorBoundary from "./ErrorBoundary";
import { ViewerLoadingIndicator } from "./LoadingOverlay";
import { PhiPanel } from "@/features/phi";

import "./RouteLayout.css";
import TestError from "./TestError";

function RouteLayout({
  // topPanel,
  leftPanel,
  middlePanel,
  rightPanel,
  showLeftPanel,
  showRightPanel,
  routeName,
}) {
  const leftPanelVisibility = useSelector(
    (s) => s.presentation.panelConfig.visibility.left,
  );
  const rightPanelVisibility = useSelector(
    (s) => s.presentation.panelConfig.visibility.right,
  );

  let columnsClass;

  if (leftPanelVisibility) {
    columnsClass = rightPanelVisibility ? "main--3col" : "main--2col-left";
  } else {
    columnsClass = rightPanelVisibility ? "main--2col-right" : "main--1col";
  }

  return (
    <div id="main" className={`${routeName} ${columnsClass}`}>
      {/* <div id="top-panel">
                {topPanel}
            </div> */}
      {leftPanelVisibility && (
        <div id="left-panel" className={showLeftPanel ? "" : "collapsed"}>
          {leftPanel}
        </div>
      )}
      <ErrorBoundary>
        <div id="middle-panel">
          {middlePanel}
          <ViewerLoadingIndicator />
        </div>
      </ErrorBoundary>
      {rightPanelVisibility && (
        <div id="right-panel" className={showRightPanel ? "" : "collapsed"}>
          <PhiPanel />
          {rightPanel}
        </div>
      )}
    </div>
  );
}

export default RouteLayout;

import React, { useEffect, useState } from "react";

import { ViewerFailedState } from "@/components/ErrorState";
import { LoadingPage } from "@/components/LoadingSpinner";
import {
  isCornerstoneStarted,
  needCornerstone,
} from "@/engine/cornerstoneLink";
import { describeError } from "@/lib/describeError";

/**
 * Shows a page that still runs on Cornerstone, loading Cornerstone first if
 * it isn't there. With the Cornerstone engine chosen it already is, and the
 * page shows at once. With the Mirabelle engine it is fetched here, and the
 * version line then says what it was loaded for.
 *
 * @param {object} props
 * @param {string} props.reason What needs Cornerstone, in a few words
 *   (messages.engine.neededFor).
 * @param {React.ReactNode} props.children The page.
 */
export default function CornerstoneGate({ reason, children }) {
  const [isReady, setIsReady] = useState(isCornerstoneStarted);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let isGone = false;
    needCornerstone(reason).then(
      () => {
        if (!isGone) setIsReady(true);
      },
      (error) => {
        console.error("[CornerstoneGate]", describeError(error));
        if (!isGone) setFailed(true);
      },
    );
    return () => {
      isGone = true;
    };
  }, [reason]);

  if (failed) return <ViewerFailedState />;
  if (!isReady) return <LoadingPage />;
  return <>{children}</>;
}

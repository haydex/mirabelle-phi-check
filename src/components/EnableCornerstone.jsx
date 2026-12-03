import React, { useState, useEffect } from "react";

import { ViewerFailedState } from "@/components/ErrorState";
import {
  needCornerstone,
  releaseCornerstoneWhenUnused,
} from "@/engine/cornerstoneLink";
import {
  useNativeEngineChoice,
  usesNativeEngine,
} from "@/features/settings/settingsStore";
import { describeError } from "@/lib/describeError";
import { messages } from "@/lib/messages";

import "./EnableCornerstone.css";

/**
 * With the Cornerstone engine chosen (Settings > Viewing > Viewer),
 * holds the app back until Cornerstone is ready, as it always has.
 *
 * With the Native renderer the app starts without it: nothing of Cornerstone
 * is fetched until something asks (needCornerstone in engine/cornerstoneLink:
 * an exam the Native renderer can't read that the curator opens with
 * Cornerstone). Its start-up itself is in cornerstone/startCornerstone.js.
 *
 * When the curator picks the Native renderer while Cornerstone is running,
 * Cornerstone is shut down as soon as its panes have closed, so the exams it
 * cached, its graphics memory and its workers don't stay beside the Native
 * renderer's own.
 */
function EnableCornerstone({ children }) {
  const nativeIsChosen = useNativeEngineChoice();
  useEffect(() => {
    if (!nativeIsChosen) return undefined;
    return releaseCornerstoneWhenUnused();
  }, [nativeIsChosen]);

  // The choice as the app starts. Changing it later takes effect page by
  // page: each one asks for Cornerstone when it needs it.
  const [startsWithCornerstone] = useState(() => !usesNativeEngine());
  const [isInitialized, setIsInitialized] = useState(!startsWithCornerstone);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!startsWithCornerstone) return;
    // Nothing else is on screen yet, not even the toasts, so a failure here
    // has to replace the page or it would read "Loading..." forever.
    needCornerstone(messages.engine.neededFor.chosenEngine).then(
      () => setIsInitialized(true),
      (error) => {
        console.error("[EnableCornerstone]", describeError(error));
        setFailed(true);
      },
    );
  }, []); // passing no value causes this to run ONLY ONCE during mount

  if (failed) {
    return <ViewerFailedState />;
  }

  // short-circuit if Cornerstone hasn't loaded yet
  if (!isInitialized) {
    return <div>Loading...</div>;
  }

  return <>{children}</>;
}

export default EnableCornerstone;

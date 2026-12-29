import React, { Suspense, lazy, useCallback, useEffect, useState } from "react";

import { notify } from "@/lib/notify";

import { OPEN_AURORA_STUDIO_EVENT } from "./openAuroraStudio";

/** Stands in when the Studio's code couldn't load: closes again at once. */
function StudioUnavailable({ onUnavailable }) {
  useEffect(() => onUnavailable(), [onUnavailable]);
  return null;
}

/**
 * Says that the Studio didn't open, and why it usually doesn't: the page is
 * older than the app's code (a tab left open over an update), so the
 * Studio's part no longer fits it and a reload brings both back in step.
 */
function tellStudioDidNotLoad(error) {
  notify.error(error, "The Aurora studio couldn't open.", {
    hint: "This page is likely older than the app. Reload it, then open the studio again.",
    action: { label: "Reload", onClick: () => window.location.reload() },
  });
}

// The Studio's code loads the first time it is opened. A failed load is not
// kept: the next press tries again (loadStudio is called anew).
const loadStudio = () =>
  lazy(() =>
    import("./AuroraStudio").catch((error) => {
      tellStudioDidNotLoad(error);
      return { default: StudioUnavailable };
    }),
  );

/** Opens the Aurora Studio when openAuroraStudio() asks, from anywhere. */
export default function AuroraStudioHost() {
  const [open, setOpen] = useState(false);
  const [Studio, setStudio] = useState(loadStudio);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_AURORA_STUDIO_EVENT, show);
    return () => window.removeEventListener(OPEN_AURORA_STUDIO_EVENT, show);
  }, []);

  const close = useCallback(() => setOpen(false), []);
  // The stand-in closes at once; what opens next is a fresh try.
  const closeUnavailable = useCallback(() => {
    setOpen(false);
    setStudio(loadStudio);
  }, []);

  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <Studio onClose={close} onUnavailable={closeUnavailable} />
    </Suspense>
  );
}

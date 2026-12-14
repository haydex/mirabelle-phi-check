import React, { Suspense, lazy, useCallback, useEffect, useState } from "react";

import { describeError } from "@/lib/describeError";

import { OPEN_AURORA_STUDIO_EVENT } from "./openAuroraStudio";

/** Stands in when the Studio's code couldn't load: closes again at once. */
function StudioUnavailable({ onClose }) {
  useEffect(() => onClose(), [onClose]);
  return null;
}

// The Studio's code loads the first time it is opened.
const AuroraStudio = lazy(() =>
  import("./AuroraStudio").catch((error) => {
    console.warn(
      "[assistant] the Aurora studio couldn't load:",
      describeError(error),
    );
    return { default: StudioUnavailable };
  }),
);

/** Opens the Aurora Studio when openAuroraStudio() asks, from anywhere. */
export default function AuroraStudioHost() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_AURORA_STUDIO_EVENT, show);
    return () => window.removeEventListener(OPEN_AURORA_STUDIO_EVENT, show);
  }, []);

  const close = useCallback(() => setOpen(false), []);

  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <AuroraStudio onClose={close} />
    </Suspense>
  );
}

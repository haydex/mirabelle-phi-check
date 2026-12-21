/**
 * Draws the Native viewer an exam page shows, from above the pages (it sits
 * in AppLayout), into the place that page lends it (HeldViewer). So the
 * viewer stays mounted from one page to the next; see viewerHostStore.js.
 */
import { cloneElement, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import {
  hostContainer,
  hostedViewer,
  subscribeHostedViewer,
} from "./viewerHostStore";

export default function ViewerHost() {
  const { element, waiting } = useSyncExternalStore(
    subscribeHostedViewer,
    hostedViewer,
  );
  if (!element) return null;
  return createPortal(cloneElement(element, { waiting }), hostContainer());
}

/**
 * The viewer's place on an exam page.
 *
 * A Native viewer isn't drawn here but by ViewerHost, above the pages, and
 * this place only lends it room on screen (viewerHostStore.js). So the panes stay
 * where they are, with their names and buttons, when the curator moves to
 * the next exam, goes from Mask to Review or back through the exam history:
 * they take the new images in, and are never taken away and built again.
 *
 * While the next exam loads, the viewer is held with the last exam's picture
 * hidden (`waiting`).
 *
 * Any other viewer (Cornerstone's, or a notice in the viewer's place) is
 * drawn here: Cornerstone's panes work through tool groups that each exam
 * makes anew, so they can't be held. When one goes (the next exam, Mask to
 * Review, a change of Viewer either way), a still copy of its panes stands in
 * with the picture hidden until the next viewer is ready (viewerCopy.js), so
 * its panes don't vanish either. With neither, the page's placeholder shows.
 */
import React, { useLayoutEffect, useRef, useSyncExternalStore } from "react";

import { useNativeEngineChoice } from "@/features/settings/settingsStore";

import NativeStackView from "./NativeStackView";
import NativeVolumeView from "./NativeVolumeView";
import {
  dropViewer,
  holdViewer,
  hostContainer,
  hostedViewerType,
  releaseViewer,
  showViewer,
  subscribeHostedViewer,
} from "./viewerHostStore";
import {
  copyOfViewerOnScreen,
  forgetViewerCopy,
  viewerCopyShown,
} from "./viewerCopy";

const isNativeViewer = (viewer) =>
  viewer?.type === NativeVolumeView || viewer?.type === NativeStackView;

// What the host does for this page: show its viewer, hold the one it has, or
// let it go.
function hostingOf(viewer, volumetric, hostedType, nativeIsChosen) {
  if (viewer) return isNativeViewer(viewer) ? "show" : "drop";
  // Cornerstone was chosen (Settings > Viewing > Viewer, or a pane's tag):
  // the exam opens again with it, a fresh start, and a copy of the panes
  // stands in. A Native viewer held through that load would follow its
  // volume, which Cornerstone's loader lets go, to Cornerstone's copy.
  if (!nativeIsChosen) return "drop";
  const wantedType = volumetric ? NativeVolumeView : NativeStackView;
  return hostedType === wantedType ? "hold" : "drop";
}

/**
 * Where the host's viewer appears on this page. Gives the place up when the
 * page goes, and the viewer goes with it unless the next page takes it.
 */
function ViewerSlot() {
  const slotRef = useRef(null);
  useLayoutEffect(() => {
    slotRef.current.appendChild(hostContainer());
    return releaseViewer;
  }, []);
  return <div ref={slotRef} className="viewer-slot" />;
}

/**
 * Where a still copy of the last viewer stands in (viewerCopy.js). Laid out
 * as the host's viewer is, so the copy's panes sit where the viewer's were,
 * in Full screen too.
 */
function ViewerCopy({ node }) {
  const hostRef = useRef(null);
  useLayoutEffect(() => {
    hostRef.current.appendChild(node);
    viewerCopyShown();
    return () => node.remove();
  }, [node]);
  return (
    <div className="viewer-slot">
      <div ref={hostRef} className="viewer-host" />
    </div>
  );
}

/**
 * @param {object} props
 * @param {React.ReactElement|null} props.viewer The viewer for the exam on
 *   screen, or null while its images are still loading.
 * @param {boolean} props.volumetric Whether the exam is a volume. A viewer of
 *   the other kind isn't held.
 * @param {React.ReactElement} props.placeholder Shown while loading when
 *   there is no viewer to hold and none to copy.
 */
export default function HeldViewer({ viewer, volumetric, placeholder }) {
  const hostedType = useSyncExternalStore(
    subscribeHostedViewer,
    hostedViewerType,
  );
  const nativeIsChosen = useNativeEngineChoice();
  const hosting = hostingOf(viewer, volumetric, hostedType, nativeIsChosen);
  // Taken as the page draws, while the viewer going away is still on screen.
  const copy =
    hosting === "drop" && !viewer ? copyOfViewerOnScreen(volumetric) : null;

  useLayoutEffect(() => {
    if (hosting === "show") showViewer(viewer);
    else if (hosting === "hold") holdViewer();
    else dropViewer();
    if (!copy) forgetViewerCopy();
  });

  if (hosting !== "drop") return <ViewerSlot />;
  if (viewer) return viewer;
  return copy ? <ViewerCopy node={copy} /> : placeholder;
}

import { useEffect, useRef } from "react";

import { useNativeEngineChoice } from "@/features/settings/settingsStore";

/**
 * Opens the exam on screen again when the curator picks the other viewer
 * (Settings > Viewing > Viewer), so the choice shows at once and not only
 * on the next exam.
 *
 * An exam keeps the viewer that loaded it for as long as it is on screen:
 * its panes, its tools and what is held of it all belong to that viewer. So
 * the switch is a fresh start, not a swap of panes: the page drops the exam
 * from memory and loads it again, as its Reload does.
 *
 * @param {() => void} reopen Drops the exam on screen from memory and loads
 *   it again. Called after the choice has changed, never on mount.
 * @returns {boolean} Whether the Native renderer is the chosen viewer.
 */
export default function useReopenOnViewerChange(reopen) {
  const nativeIsChosen = useNativeEngineChoice();
  const openedWithNativeRef = useRef(nativeIsChosen);
  // The page's own function changes at every draw: the newest is called.
  const reopenRef = useRef(reopen);
  useEffect(() => {
    reopenRef.current = reopen;
  });

  useEffect(() => {
    if (openedWithNativeRef.current === nativeIsChosen) return;
    openedWithNativeRef.current = nativeIsChosen;
    reopenRef.current();
  }, [nativeIsChosen]);

  return nativeIsChosen;
}

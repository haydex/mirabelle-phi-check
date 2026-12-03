import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  cornerstoneTools,
  isCornerstoneStarted,
  needCornerstone,
  watchCornerstone,
} from "@/engine/cornerstoneLink";

// Cornerstone's own, reached through engine/cornerstoneLink: a stand-in until
// it is loaded.
const { ToolGroupManager } = cornerstoneTools;

const GROUP_2D = "toolGroup2d";
const GROUP_3D = "toolGroup3d";
const NO_GROUPS = Object.freeze({ toolGroup: null, toolGroup3d: null });

/**
 * Cornerstone's two tool groups for an exam page, which its panes and the
 * Tools panel work through. A new pair is made for each exam, as the pages
 * always did.
 *
 * They are only made once Cornerstone is there. With the Native renderer
 * chosen (Settings > Viewing > Viewer) it isn't, until an exam needs it:
 * the page then calls `cornerstoneFor(reason)`, which loads Cornerstone and
 * makes them. Until then both are null, and the Tools panel keeps the
 * curator's choices in the options alone.
 *
 * @param {*} examId What the page is showing: the groups are made again
 *   when it changes.
 * @returns {{ toolGroup: object | null, toolGroup3d: object | null,
 *   cornerstoneFor: (reason: string) => Promise<void> }}
 */
export default function useCornerstoneToolGroups(examId) {
  const [groups, setGroups] = useState(NO_GROUPS);
  const isMountedRef = useRef(true);
  useEffect(
    () => () => {
      isMountedRef.current = false;
    },
    [],
  );

  // Cornerstone can be shut down while the page is open (the curator picked
  // the Native renderer): its tool groups went with it.
  useEffect(
    () =>
      watchCornerstone(() => {
        if (!isCornerstoneStarted()) setGroups(NO_GROUPS);
      }),
    [],
  );

  const makeGroups = useCallback(() => {
    if (ToolGroupManager.getToolGroup(GROUP_2D)) return;
    const toolGroup = ToolGroupManager.createToolGroup(GROUP_2D);
    const toolGroup3d = ToolGroupManager.createToolGroup(GROUP_3D);
    setGroups({ toolGroup, toolGroup3d });

    // TODO: this is for debug use only
    window.ToolGroupManager = ToolGroupManager;
    window.toolGroup2d = toolGroup;
  }, []);

  useLayoutEffect(() => {
    if (isCornerstoneStarted()) makeGroups();
    return () => {
      if (!isCornerstoneStarted()) return;
      ToolGroupManager.destroyToolGroup(GROUP_2D);
      ToolGroupManager.destroyToolGroup(GROUP_3D);
    };
  }, [examId, makeGroups]);

  // `reason` goes on the version card ("Needed by").
  const cornerstoneFor = useCallback(
    async (reason) => {
      await needCornerstone(reason);
      // The page may have gone while Cornerstone loaded.
      if (isMountedRef.current) makeGroups();
    },
    [makeGroups],
  );

  return { ...groups, cornerstoneFor };
}

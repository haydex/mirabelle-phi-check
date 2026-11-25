import { useSelector } from "react-redux";

import usePaneArrangement from "./usePaneArrangement";
import { arrangementShowing } from "./viewportPanes";

/** The viewer's width over its height, when it is on the page. */
function viewerAspect() {
  const viewer = document.getElementById("volume-view");
  return viewer?.clientHeight > 0
    ? viewer.clientWidth / viewer.clientHeight
    : undefined;
}

/** The viewports the curator keeps on, and how to change them for this exam. */
export default function useShownPanes() {
  const shownPanes = useSelector((state) => state.options.shownPanes);
  const [arrangement, setArrangement] = usePaneArrangement();
  const setShownPanes = (panes) =>
    setArrangement(arrangementShowing(arrangement, panes, viewerAspect()));
  return [shownPanes, setShownPanes];
}

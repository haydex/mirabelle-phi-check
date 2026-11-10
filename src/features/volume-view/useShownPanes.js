import { useDispatch, useSelector } from "react-redux";

import { setOption } from "@/features/optionSlice";

import { saveShownPanes } from "./viewportPanes";

/** The viewports the curator keeps on, and how to change them for every exam. */
export default function useShownPanes() {
  const dispatch = useDispatch();
  const shownPanes = useSelector((state) => state.options.shownPanes);
  const setShownPanes = (panes) => {
    saveShownPanes(panes);
    dispatch(setOption({ key: "shownPanes", value: panes }));
  };
  return [shownPanes, setShownPanes];
}

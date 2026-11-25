import { useDispatch, useSelector } from "react-redux";

import { setPaneArrangement } from "@/features/optionSlice";

import { saveArrangement } from "./viewportPanes";

/**
 * How this exam's viewports are arranged, and how to change that. A change is
 * kept for the exam, and as what exams not opened yet start with, unless
 * `keep` is false: a step of a drag still going on, or an exam's own
 * arrangement coming back.
 */
export default function usePaneArrangement() {
  const dispatch = useDispatch();
  const arrangement = useSelector((state) => state.options.paneArrangement);
  const setArrangement = (next, { keep = true } = {}) => {
    if (keep) saveArrangement(next);
    dispatch(setPaneArrangement(next));
  };
  return [arrangement, setArrangement];
}

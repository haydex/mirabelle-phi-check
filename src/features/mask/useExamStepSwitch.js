import { useLocation, useNavigate } from "react-router-dom";

import { useSettings } from "@/features/settings/settingsStore";
import { maskStepTarget } from "./MaskReviewSwitch";
import { keepsEachExamStep, setExamStep } from "./oneExamStep";

/**
 * On a Mask or Mask review page of a VR, with each exam keeping its own step
 * (Settings > Masking > "Mask | Review switch": Each exam): a function that
 * puts one exam of the review on a step, for the small switch on each exam of
 * the strip. The exam on screen moves to that step's page at once; any other
 * opens there when it is next moved to. Null where one exam can't be switched
 * alone: another page, or the setting on Whole review.
 *
 * @returns {((id: string, step: "mask" | "review") => void) | null}
 */
export default function useExamStepSwitch() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useSettings();
  const target = maskStepTarget(pathname);
  if (!target?.vr || !keepsEachExamStep()) return null;
  return (id, step) => {
    setExamStep({ vr: target.vr, iec: id, step });
    const isOnScreen = String(id) === String(target.iec);
    if (isOnScreen && step !== target.step) navigate(target.paths[step]);
  };
}

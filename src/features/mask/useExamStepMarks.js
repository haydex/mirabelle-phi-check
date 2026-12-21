import { useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";

import { useSettings } from "@/features/settings/settingsStore";
import { maskStepTarget } from "./MaskReviewSwitch";
import {
  examStepReader,
  getExamStepsVersion,
  subscribeExamSteps,
} from "./oneExamStep";

/**
 * On a Mask or Mask review page of a VR: a function giving the step ("mask"
 * or "review") each exam of the review opens on, for the marks beside the
 * exam numbers. The exam on screen is on the page's step. Null on any other
 * page, where there are no steps.
 *
 * @returns {((id: string) => "mask" | "review") | null}
 */
export default function useExamStepMarks() {
  const { pathname } = useLocation();
  // Read again when a switch moves an exam or the setting changes.
  useSyncExternalStore(subscribeExamSteps, getExamStepsVersion);
  useSettings();
  const target = maskStepTarget(pathname);
  if (!target?.vr) return null;
  const stepOf = examStepReader(target.step, target.vr);
  return (id) => (id === target.iec ? target.step : stepOf(id));
}

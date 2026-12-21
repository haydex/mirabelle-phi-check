import React from "react";
import { useLocation, useNavigation } from "react-router-dom";

import ExamStepSwitch from "./ExamStepSwitch";
import { maskStepTarget } from "./MaskReviewSwitch";
import useExamStepSwitch from "./useExamStepSwitch";

/**
 * The step the switch shows: the page's, or the one this exam is on its way
 * to. A page's data loads before its address changes, and the knob shouldn't
 * wait for it after a click. A move to another exam leaves the knob alone.
 */
function useShownStep(target) {
  const { location: next } = useNavigation();
  if (!target) return null;
  const onItsWay = next ? maskStepTarget(next.pathname) : null;
  return onItsWay?.iec === target.iec ? onItsWay.step : target.step;
}

/**
 * The open exam's own Mask | Review switch, for the review actions' bar: the
 * same small switch each exam has on the title bar's strip (ExamStepSwitch),
 * for the exam on screen. A click moves this exam alone to the other step.
 * Nothing on any page but the Mask and Mask review pages of a review.
 *
 * @param {object} props
 * @param {string} [props.className]
 */
export default function OpenExamStepSwitch({ className }) {
  const target = maskStepTarget(useLocation().pathname);
  const switchExamStep = useExamStepSwitch();
  const step = useShownStep(target);
  if (!target?.vr || !target.iec) return null;
  return (
    <ExamStepSwitch
      step={step}
      examName={`IEC ${target.iec}`}
      onSwitch={
        switchExamStep && ((toStep) => switchExamStep(target.iec, toStep))
      }
      className={className}
      tabIndex={0}
    />
  );
}

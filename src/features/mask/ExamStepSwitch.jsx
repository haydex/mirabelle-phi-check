import React from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { STEP_ICONS } from "@/lib/stepIcons";

import "./ExamStepSwitch.css";

const STEP_NAMES = Object.freeze({ mask: "Mask", review: "Review" });
const OTHER_STEP = Object.freeze({ mask: "review", review: "mask" });

/**
 * One exam's own Mask | Review switch, on the strips of exams: the title
 * bar's switch (MaskReviewSwitch) made small. The knob is on the left in the
 * Mask colour or on the right in the Review colour, with that step's icon. A
 * click moves this exam alone to the other step.
 *
 * Not a button: it lies over the exam's own button in the strip, beside its
 * number, and the strip's styles and scrolling count the buttons as exams.
 *
 * @param {object} props
 * @param {"mask" | "review"} props.step the step the exam opens on
 * @param {string} props.examName "IEC 1234", for its label
 * @param {((step: "mask" | "review") => void) | null} props.onSwitch null
 *   where one exam can't be switched alone: the switch then only shows the step
 * @param {string} [props.className]
 * @param {object} [props.style]
 * @param {number} [props.tabIndex]
 */
export default function ExamStepSwitch({
  step,
  examName,
  onSwitch,
  className = "",
  style,
  tabIndex = -1,
}) {
  const other = OTHER_STEP[step];
  const opensOn = `${examName} opens on ${STEP_NAMES[step]}`;
  const tip = onSwitch
    ? `${opensOn}. Click to switch this exam to ${STEP_NAMES[other]}`
    : opensOn;
  const flip = (event) => {
    event.stopPropagation();
    onSwitch(other);
  };
  const flipByKey = (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    flip(event);
  };
  return (
    <span
      role="switch"
      // On is the later step.
      aria-checked={step === "review"}
      aria-label={tip}
      aria-disabled={onSwitch ? undefined : true}
      data-tip={tip}
      data-step={step}
      className={`exam-step-switch ${className}`.trim()}
      style={style}
      tabIndex={onSwitch ? tabIndex : undefined}
      onClick={onSwitch ? flip : undefined}
      onKeyDown={onSwitch ? flipByKey : undefined}
    >
      <span className="exam-step-switch__knob">
        {/* Keyed by step, so the new icon plays its entrance. */}
        <MaterialIcon key={step} icon={STEP_ICONS[step]} />
      </span>
    </span>
  );
}

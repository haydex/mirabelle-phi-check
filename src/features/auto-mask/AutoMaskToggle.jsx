import React from "react";
import { useDispatch, useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import { setOption } from "@/features/optionSlice";
import { messages } from "@/lib/messages";
import { saveAutoMaskPreference } from "@/lib/maskViewPrefs";

import "./autoMask.css";

function toggleTitle(on, preview) {
  const { toggleOn, toggleOff, previewOn, previewOff } = messages.autoMask;
  if (preview) return on ? previewOn : previewOff;
  return on ? toggleOn : toggleOff;
}

/**
 * Turns the auto-mask mode on and off, for this and later exams. The Mask page
 * has it in its review bar. A `preview` one is in the review page's slice
 * column, where the boxes are only shown.
 */
export default function AutoMaskToggle({ preview = false }) {
  const dispatch = useDispatch();
  const on = useSelector((state) => state.options.autoMask);
  const flip = () => {
    saveAutoMaskPreference(!on);
    dispatch(setOption({ key: "autoMask", value: !on }));
  };
  return (
    <button
      id="auto-mask-toggle"
      type="button"
      className="auto-mask-toggle operation-quiet"
      aria-label={messages.autoMask.toggle}
      aria-pressed={on}
      title={toggleTitle(on, preview)}
      onClick={flip}
    >
      <MaterialIcon icon="auto_fix_high" />
      <span className="operation-label">{messages.autoMask.toggle}</span>
    </button>
  );
}

import React from "react";
import { useDispatch, useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import { setOption } from "@/features/optionSlice";
import { messages } from "@/lib/messages";
import { saveAutoMaskPreference } from "@/lib/maskViewPrefs";

import "./autoMask.css";

/** Turns the Mask page's auto-mask mode on and off, for this and later exams. */
export default function AutoMaskToggle() {
  const dispatch = useDispatch();
  const on = useSelector((state) => state.options.autoMask);
  const { toggle, toggleOn, toggleOff } = messages.autoMask;
  const flip = () => {
    saveAutoMaskPreference(!on);
    dispatch(setOption({ key: "autoMask", value: !on }));
  };
  return (
    <button
      id="auto-mask-toggle"
      type="button"
      className="auto-mask-toggle"
      aria-pressed={on}
      title={on ? toggleOn : toggleOff}
      onClick={flip}
    >
      <MaterialIcon icon="auto_fix_high" />
      {toggle}
    </button>
  );
}

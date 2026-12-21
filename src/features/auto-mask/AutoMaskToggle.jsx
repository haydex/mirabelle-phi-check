import React from "react";
import { useDispatch, useSelector } from "react-redux";

import { setOption } from "@/features/optionSlice";
import Readout, { tipWithReadout } from "@/features/readouts/Readout";
import { messages } from "@/lib/messages";
import {
  MASK_MODE,
  saveAutoMaskPreference,
  saveMaskModePreference,
} from "@/lib/maskViewPrefs";

import "./autoMask.css";

function toggleTitle(on, preview) {
  const { toggleOn, toggleOff, previewOn, previewOff } = messages.autoMask;
  if (preview) return on ? previewOn : previewOff;
  return on ? toggleOn : toggleOff;
}

/**
 * Turns Auto PHI masks on and off, for this and later exams: a mask box for
 * each thing the PHI check flags. The Mask page has it in its review bar,
 * beside the Single | Multi switch (MaskModeSwitch). Its boxes need the Multi
 * mode, so turning it on there chooses Multi. A `preview` one is in the review
 * page's slice column, where the boxes are only shown.
 *
 * On the Mask page's bar it reads out the boxes the check found (`readout`).
 */
export default function AutoMaskToggle({ preview = false, readout = null }) {
  const dispatch = useDispatch();
  const on = useSelector((state) => state.options.autoMask);
  const flip = () => {
    saveAutoMaskPreference(!on);
    dispatch(setOption({ key: "autoMask", value: !on }));
    // Kept as the page's mode, so turning the switch off again leaves the
    // boxes drawn meanwhile on screen.
    if (!on && !preview) {
      saveMaskModePreference(MASK_MODE.MULTI);
      dispatch(setOption({ key: "maskMode", value: MASK_MODE.MULTI }));
    }
  };
  return (
    <button
      id="auto-mask-toggle"
      type="button"
      className="auto-mask-toggle operation-quiet"
      aria-label={messages.autoMask.toggle}
      aria-pressed={on}
      title={toggleTitle(on, preview)}
      data-tip={
        readout ? tipWithReadout(toggleTitle(on, preview), readout) : undefined
      }
      onClick={flip}
    >
      <Readout icon="auto_fix_high" readout={readout} />
      <span className="operation-label">{messages.autoMask.toggle}</span>
    </button>
  );
}

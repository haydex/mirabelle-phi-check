import React from "react";
import { useDispatch, useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import { setOption } from "@/features/optionSlice";
import { messages } from "@/lib/messages";
import {
  MASK_MODE,
  readAutoMaskWaitsForMulti,
  saveAutoMaskPreference,
  saveAutoMaskWaitsForMulti,
  saveMaskModePreference,
} from "@/lib/maskViewPrefs";

import "./autoMask.css";

const copy = messages.maskMode;

// The second word is the first thing the bar drops when it runs out of room
// (OperationsPanel.css, level 2), and the whole name the next (level 3).
const MODES = [
  {
    mode: MASK_MODE.SINGLE,
    icon: "crop_square",
    name: copy.single,
    title: copy.singleTitle,
  },
  {
    mode: MASK_MODE.MULTI,
    icon: "filter_none",
    name: copy.multi,
    title: copy.multiTitle,
  },
];

function ModeButton({ option, chosen, onChoose }) {
  return (
    <button
      type="button"
      className="mask-mode-option operation-quiet"
      aria-label={`${option.name}${copy.nameRest}`}
      aria-pressed={chosen}
      title={option.title}
      onClick={() => onChoose(option.mode)}
    >
      <MaterialIcon icon={option.icon} />
      <span className="operation-label">
        {option.name}
        <span className="operation-label-rest">{copy.nameRest}</span>
      </span>
    </button>
  );
}

/**
 * Single | Multi, in the Mask page's review bar, for this and later exams.
 *
 * Single is one selection drawn by hand. Multi makes every rectangle a box of
 * its own. Auto PHI masks (AutoMaskToggle) adds a box for each PHI flag, which
 * only Multi can hold: while it is on the page is in Multi, and choosing Single
 * turns it off until Multi is chosen again.
 */
export default function MaskModeSwitch() {
  const dispatch = useDispatch();
  const stored = useSelector((state) => state.options.maskMode);
  const autoMask = useSelector((state) => state.options.autoMask);
  const mode = autoMask ? MASK_MODE.MULTI : stored;

  const setAutoMask = (on) => {
    saveAutoMaskPreference(on);
    dispatch(setOption({ key: "autoMask", value: on }));
  };

  const choose = (next) => {
    if (next === mode) return;
    saveMaskModePreference(next);
    dispatch(setOption({ key: "maskMode", value: next }));
    if (next === MASK_MODE.SINGLE) {
      saveAutoMaskWaitsForMulti(autoMask);
      if (autoMask) setAutoMask(false);
      return;
    }
    if (readAutoMaskWaitsForMulti()) {
      saveAutoMaskWaitsForMulti(false);
      setAutoMask(true);
    }
  };

  return (
    <div
      id="mask-mode-switch"
      className="mask-mode-switch"
      role="group"
      aria-label={copy.label}
    >
      {MODES.map((option) => (
        <ModeButton
          key={option.mode}
          option={option}
          chosen={option.mode === mode}
          onChoose={choose}
        />
      ))}
    </div>
  );
}

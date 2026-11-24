/**
 * Where an exam's mouse tools and view start, from the Settings defaults and
 * what the page offers (features/presentationSlice's toolsConfig).
 */

import { Enums } from "@/features/presentationSlice";

import { examStartValue, rememberChoice, settingValue } from "./settingsStore";

const { LeftClickOptions, RightClickOptions, ViewOptions } = Enums;

export const VOLUME_VIEWS = Object.freeze([
  ViewOptions.VOLUME,
  ViewOptions.PROJECTION,
  ViewOptions.MIN_PROJECTION,
]);

/** The Mask page draws with the left button; the review pages don't. */
export function leftClickSettingFor(toolsConfig) {
  return toolsConfig.leftClickToolGroup.defaultValue ===
    LeftClickOptions.SELECTION
    ? "leftClickMask"
    : "leftClickReview";
}

function offersLeftClick(toolsConfig, mode) {
  const { visibility } = toolsConfig.leftClickToolGroup;
  switch (mode) {
    case LeftClickOptions.SELECTION:
      return visibility.rectangleScissors;
    case LeftClickOptions.WINDOW_LEVEL:
      return visibility.windowLevel;
    case LeftClickOptions.CROSSHAIRS:
      return visibility.crossHairs;
    default:
      return false;
  }
}

function offersRightClick(toolsConfig, mode) {
  const { visibility } = toolsConfig.rightClickToolGroup;
  if (mode === RightClickOptions.PAN) return visibility.pan;
  if (mode === RightClickOptions.ZOOM) return visibility.zoom;
  return false;
}

function usableLeftClick(toolsConfig, mode) {
  return offersLeftClick(toolsConfig, mode)
    ? mode
    : toolsConfig.leftClickToolGroup.defaultValue;
}

function usableRightClick(toolsConfig, mode) {
  return offersRightClick(toolsConfig, mode)
    ? mode
    : toolsConfig.rightClickToolGroup.defaultValue;
}

/**
 * The mouse tools the exam opening now starts with. Kept as the last choice
 * too, so asking again on the same exam gives the same answer.
 */
export function examStartMouseTools(toolsConfig) {
  const leftId = leftClickSettingFor(toolsConfig);
  const left = examStartValue(leftId);
  const right = examStartValue("rightClick");
  rememberChoice(leftId, left);
  rememberChoice("rightClick", right);
  return {
    left: usableLeftClick(toolsConfig, left),
    right: usableRightClick(toolsConfig, right),
  };
}

/** The mouse tools at the defaults, for Reset everything. */
export function defaultMouseTools(toolsConfig) {
  return {
    left: usableLeftClick(
      toolsConfig,
      settingValue(leftClickSettingFor(toolsConfig)),
    ),
    right: usableRightClick(toolsConfig, settingValue("rightClick")),
  };
}

/** Volume, MIP or MinIP, for a volume exam opening now. */
export function examStartVolumeView() {
  const view = examStartValue("volumeView", {
    isValid: (value) => VOLUME_VIEWS.includes(value),
  });
  rememberChoice("volumeView", view);
  return view;
}

import React, { useRef, useSyncExternalStore } from "react";
import { useSelector } from "react-redux";
import MaterialIcon from "@/components/MaterialIcon";
import AutoMaskToggle from "@/features/auto-mask/AutoMaskToggle";
import MaskModeSwitch from "@/features/auto-mask/MaskModeSwitch";
import {
  dockFitLevel,
  getFocusStyle,
  subscribeFocusStyle,
} from "@/features/focus-mode/focusStore";
import { shortcutProps } from "@/features/shortcuts/shortcuts";
import useFitLevel, { childrenStickOut } from "@/hooks/useFitLevel";
import { STEP_ICONS } from "@/lib/stepIcons";

import "./OperationsPanel.css";

// What each action's tooltip says, and its key, shown on the button. The
// review pages bind the keys themselves; features/shortcuts/shortcuts.js
// lists them. Every saving action opens the next exam of a worklist.
const ACTION_HINTS = {
  "undo-selection": ["mask.undo", "Undo the last change to the selection"],
  "redo-selection": ["mask.redo", "Redo the change you undid"],
  "clear-selection": ["mask.clear", "Remove the selection and start again"],
  "skip-mask": ["mask.skip", "Mark this exam skipped and move on"],
  nonmaskable: ["mask.nonmaskable", "Mark this exam not maskable and move on"],
  "reject-mask": ["review.reject", "Reject this mask and move on"],
  "mark-bad": ["decision.bad", "Mark this exam Bad and move on"],
  "mark-blank": ["decision.blank", "Mark this exam Blank and move on"],
  "mark-scout": ["decision.scout", "Mark this exam Scout and move on"],
  "mark-other": ["decision.other", "Mark this exam Other and move on"],
  "flag-for-masking": [
    "decision.flag",
    "Flag this exam for masking and move on",
  ],
  "mark-good": ["decision.good", "Mark this exam Good and move on"],
  "accept-mask": ["review.accept", "Accept this mask and move on"],
  "accept-selection": [
    "mask.accept",
    "Submit this selection as the mask and move on",
  ],
};

// The first word of a long name: what the button reads once the bar is too
// full for the whole name (OperationsPanel.css, level 2).
const SHORT_LABELS = {
  "Clear Selection": "Clear",
  "Skip Mask": "Skip",
  "Reject Mask": "Reject",
  "Flag for Masking": "Flag",
  "Accept Mask": "Accept",
  "Accept Selection": "Accept",
};

// Actions that turn into their icon first: they change no exam's status.
const QUIET_ACTIONS = new Set(["undo-selection", "redo-selection"]);

// How many times the bar can give up room before it wraps (see the levels in
// OperationsPanel.css).
const FIT_LEVELS = 5;
// Where Full screen's Dock style starts the bar: every button but the main
// decision is its icon.
const DOCK_FIT_LEVEL = 4;

function actionClassName(id, tone) {
  const names = [];
  if (tone) names.push(`operation-${tone}`);
  if (QUIET_ACTIONS.has(id)) names.push("operation-quiet");
  return names.length > 0 ? names.join(" ") : undefined;
}

/** An action's name, with the words it can lose marked for the stylesheet. */
function ActionLabel({ label }) {
  const short = SHORT_LABELS[label];
  return (
    <span className="operation-label">
      {short ?? label}
      {short && (
        <span className="operation-label-rest">
          {label.slice(short.length)}
        </span>
      )}
    </span>
  );
}

function OperationsPanel({ onAction, canUndo = false, canRedo = false }) {
  const panelRef = useRef(null);
  const focusStyle = useSyncExternalStore(subscribeFocusStyle, getFocusStyle);
  useFitLevel(
    panelRef,
    FIT_LEVELS,
    childrenStickOut,
    dockFitLevel(focusStyle, DOCK_FIT_LEVEL),
  );
  const buttonConfig = useSelector((state) => state.presentation.buttonConfig);
  const masker = buttonConfig.masker.visibility;
  const review = buttonConfig.maskerReview.visibility;
  const visual = buttonConfig.visualReview.visibility;
  const actions = [
    [masker.clear, "undo-selection", "Undo", "undo", "undo", null, !canUndo],
    [masker.clear, "redo-selection", "Redo", "redo", "redo", null, !canRedo],
    [
      masker.clear,
      "clear-selection",
      "Clear Selection",
      "clear",
      "restart_alt",
    ],
    [review.skip, "skip-mask", "Skip Mask", "skip mask", "skip_next"],
    [
      review.nonMaskable,
      "nonmaskable",
      "Non-Maskable",
      "nonmaskable mask",
      "block",
    ],
    [
      review.rejected,
      "reject-mask",
      "Reject Mask",
      "reject mask",
      "close",
      "danger",
    ],
    [visual.bad, "mark-bad", "Bad", "bad", "close", "danger"],
    [visual.blank, "mark-blank", "Blank", "blank", "hide_image"],
    [visual.scout, "mark-scout", "Scout", "scout", "view_in_ar"],
    [visual.other, "mark-other", "Other", "other", "more_horiz"],
    [visual.flag, "flag-for-masking", "Flag for Masking", "flag", "flag"],
    [visual.good, "mark-good", "Good", "good", "check", "primary"],
    [
      review.accepted,
      "accept-mask",
      "Accept Mask",
      "accept mask",
      "check",
      "primary",
    ],
    [
      masker.accept,
      "accept-selection",
      "Accept Selection",
      "accept",
      "check",
      "primary",
    ],
  ];

  return (
    <div
      id="operations-panel"
      ref={panelRef}
      role="group"
      aria-label="Review actions"
      data-curator-target="review-actions"
    >
      <div className="operations-context">
        <MaterialIcon
          icon={masker.accept ? STEP_ICONS.mask : STEP_ICONS.review}
        />
        <span>{masker.accept ? "Mask selection" : "Review image"}</span>
      </div>
      {masker.accept && <MaskModeSwitch />}
      {masker.accept && <AutoMaskToggle />}
      {actions
        .filter(([visible]) => visible)
        .map(([, id, label, action, icon, tone, disabled]) => (
          <button
            key={id}
            id={id}
            data-curator-target={
              id === "clear-selection" || id === "accept-selection"
                ? id
                : undefined
            }
            type="button"
            className={actionClassName(id, tone)}
            // The name stays with the button when the bar shows only its icon.
            aria-label={label}
            disabled={disabled}
            data-tip={ACTION_HINTS[id]?.[1]}
            {...shortcutProps(ACTION_HINTS[id]?.[0])}
            onClick={() => onAction(action)}
          >
            <MaterialIcon icon={icon} />
            <ActionLabel label={label} />
          </button>
        ))}
    </div>
  );
}

export default OperationsPanel;

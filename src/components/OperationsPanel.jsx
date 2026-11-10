import React from "react";
import { useSelector } from "react-redux";
import MaterialIcon from "@/components/MaterialIcon";
import AutoMaskToggle from "@/features/auto-mask/AutoMaskToggle";
import { PhiActionHint } from "@/features/phi";

import "./OperationsPanel.css";

function OperationsPanel({ onAction, canUndo = false, canRedo = false }) {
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
      role="group"
      aria-label="Review actions"
      data-curator-target="review-actions"
    >
      <div className="operations-context">
        <MaterialIcon icon={masker.accept ? "crop_free" : "fact_check"} />
        <span>{masker.accept ? "Mask selection" : "Review image"}</span>
      </div>
      <PhiActionHint />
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
            className={tone ? `operation-${tone}` : undefined}
            disabled={disabled}
            onClick={() => onAction(action)}
          >
            <MaterialIcon icon={icon} />
            {label}
          </button>
        ))}
    </div>
  );
}

export default OperationsPanel;

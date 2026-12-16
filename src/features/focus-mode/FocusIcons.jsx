/**
 * The icon for the review actions in Full screen's Icons style: the one part
 * of the page that folds into an icon and has no rail to sit on. Pointing at
 * it opens the action bar above it. (Side panels, the Filters bar and the
 * slice browser have their icons on the rails: components/PanelRail.)
 */
import React from "react";
import { createPortal } from "react-dom";

import { RailIcon } from "@/components/PanelRail";
import { STEP_ICONS } from "@/lib/stepIcons";

import useOpenPart from "./useOpenPart";

export default function FocusIcons() {
  const openPart = useOpenPart();
  const host = document.getElementById("app");
  if (!host) return null;

  return createPortal(
    <div className="focus-icons focus-icons--bottom">
      <RailIcon
        id="actions"
        icon={STEP_ICONS.review}
        label="Review actions"
        open={openPart === "actions"}
        tipSide="top"
        page
      />
    </div>,
    host,
  );
}

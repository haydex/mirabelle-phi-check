import React from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { messages } from "@/lib/messages";

import { DECISION } from "./phiDecisions";
import { selectFinding, usePhiSnapshot } from "./phiStore";

const SCREEN_ICONS = {
  checking: "progress_activity",
  clear: "check",
  flagged: "priority_high",
};

function ScreenCheck({ state, finding }) {
  const label = messages.phi.view3d.pane[state];
  if (!label) return null;
  const isFlagged = state === "flagged" && finding;
  return (
    <button
      type="button"
      disabled={!isFlagged}
      className={`phi-pane-note phi-pane-check is-${state}${
        isFlagged ? ` phi-tone-${finding.severity}` : ""
      }`}
      onClick={(event) => {
        event.stopPropagation();
        selectFinding(finding.id);
      }}
    >
      <MaterialIcon icon={SCREEN_ICONS[state]} />
      {label}
    </button>
  );
}

/**
 * Over the 3D pane: whether what's on it has been checked, and whether a face
 * could show, which is where it would.
 */
export default function PhiPaneNote() {
  const { findings, marksVisible, view3d } = usePhiSnapshot();
  if (!marksVisible) return null;
  const open = findings.filter(({ decision }) => decision !== DECISION.NOT_PHI);
  const face = open.find(({ kind }) => kind === "face" || kind === "face-note");
  const onScreen = open.find(({ kind }) => kind === "screen-text");
  return (
    <div className="phi-pane-notes">
      {view3d && <ScreenCheck state={view3d.screen} finding={onScreen} />}
      {face && (
        <button
          type="button"
          className={`phi-pane-note phi-tone-${face.severity}`}
          onClick={(event) => {
            event.stopPropagation();
            selectFinding(face.id);
          }}
        >
          <MaterialIcon icon="face" />
          {messages.phi.face.title}
        </button>
      )}
    </div>
  );
}

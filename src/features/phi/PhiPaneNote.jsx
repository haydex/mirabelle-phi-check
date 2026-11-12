import React, { useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { ON_DEV_SERVER } from "@/lib/connectionProblems";
import { describeError } from "@/lib/describeError";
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

// Hidden at the user's request. The readout stays available from the browser
// console: copy(await mirabellePhiNumbers())
const SHOW_NUMBERS_BUTTON = false;

// On the dev server only: copies the numbers-only readout of what the pane is
// showing, for tuning the check on an exam nobody else may see (phiNumbers.js).
function NumbersCopy() {
  const [state, setState] = useState("idle");
  const copyNumbers = async (event) => {
    event.stopPropagation();
    setState("busy");
    try {
      const numbers = await window.mirabellePhiNumbers();
      await navigator.clipboard.writeText(numbers);
      setState("copied");
    } catch (error) {
      console.warn("[phi] couldn't copy the numbers:", describeError(error));
      setState("failed");
    }
  };
  return (
    <button
      type="button"
      className="phi-pane-note phi-pane-check"
      disabled={state === "busy"}
      title={messages.phi.numbers.title}
      onClick={copyNumbers}
    >
      <MaterialIcon icon="content_copy" />
      {messages.phi.numbers[state]}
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
      {ON_DEV_SERVER && SHOW_NUMBERS_BUTTON && <NumbersCopy />}
    </div>
  );
}

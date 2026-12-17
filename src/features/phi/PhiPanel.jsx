import React, { useEffect, useRef } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import useShownPanes from "@/features/volume-view/useShownPanes";
import { PANE_3D } from "@/features/volume-view/viewportPanes";
import { messages } from "@/lib/messages";

import { PhiPictureCrop, PhiSliceCrop } from "./PhiCrop";
import PhiValue from "./PhiValue";
import { DECISION } from "./phiDecisions";
import { checkStage, isCheckRunning, phiStatus } from "./phiStatus";
import {
  decideFinding,
  ignoreEverywhere,
  requestView3d,
  selectFinding,
  setEverydayTextLabeled,
  setMarksVisible,
  usePhiSnapshot,
} from "./phiStore";

import "./PhiPanel.css";
import "./phiMarks.css";

const SEVERITY_LABELS = {
  likely: "Likely",
  possible: "Possible",
  note: "Note",
};
const RING_RADIUS = 19;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

// The part of the ring a spinning arc takes, before the scan has a percentage.
const SPINNER_SHARE = 0.25;

// Before this load's scan has a percentage, the ring spins: the slices counted
// until then can be an earlier load's, and a full ring reads as done.
const isRingSpinning = (snapshot) =>
  snapshot.phase === "reading" || snapshot.phase === "waiting";

// What the ring fills with: slices scanned while the check runs, like a loader,
// then the flags dealt with once it has finished.
function ringShare(snapshot) {
  if (isRingSpinning(snapshot)) return SPINNER_SHARE;
  if (isCheckRunning(snapshot)) {
    return snapshot.total > 0 ? snapshot.scanned / snapshot.total : 0;
  }
  if (snapshot.checkableCount > 0) {
    return snapshot.decidedCount / snapshot.checkableCount;
  }
  return snapshot.total > 0 ? snapshot.scanned / snapshot.total : 0;
}

function ringText(snapshot) {
  if (isRingSpinning(snapshot)) return "";
  if (!isCheckRunning(snapshot) && snapshot.checkableCount > 0) {
    return `${snapshot.decidedCount}/${snapshot.checkableCount}`;
  }
  return `${Math.floor(ringShare(snapshot) * 100)}%`;
}

function ProgressRing({ snapshot, tone }) {
  const share = ringShare(snapshot);
  const spinning = isRingSpinning(snapshot) ? " is-spinning" : "";
  return (
    <div className={`phi-ring phi-ring--${tone}${spinning}`} aria-hidden="true">
      <svg viewBox="0 0 44 44" width="44" height="44">
        <circle className="phi-ring-track" cx="22" cy="22" r={RING_RADIUS} />
        <circle
          className="phi-ring-fill"
          cx="22"
          cy="22"
          r={RING_RADIUS}
          strokeDasharray={RING_LENGTH}
          strokeDashoffset={RING_LENGTH * (1 - share)}
        />
      </svg>
      <span className="phi-ring-text">
        {tone === "clear" ? <MaterialIcon icon="shield" /> : ringText(snapshot)}
      </span>
    </div>
  );
}

function Summary({ snapshot }) {
  const { status } = messages.phi;
  const { tone, title } = phiStatus(snapshot);
  const isRunning = isCheckRunning(snapshot);
  // Flags can come in while the check is still going, and the title then counts
  // them, so what it's doing moves down a line.
  const showsProgress = isRunning && snapshot.openCount > 0;
  const showsCoverage = snapshot.total > 0 && !isRunning;
  return (
    <div className="phi-summary">
      <ProgressRing snapshot={snapshot} tone={tone} />
      <div className="phi-summary-text" aria-live="polite">
        <p className="phi-summary-title">{title}</p>
        {showsProgress && (
          <p className="phi-summary-detail">{checkStage(snapshot)}</p>
        )}
        {showsCoverage && (
          <p className="phi-summary-detail">
            {status.coverage(snapshot.scanned, snapshot.total)}
          </p>
        )}
      </div>
    </div>
  );
}

// What the scan couldn't look at. It stays visible, however the flags are
// resolved, because nothing else says these slices weren't seen.
function CoverageWarnings({ snapshot }) {
  const { status } = messages.phi;
  const warnings = [];
  if (snapshot.hidden > 0) warnings.push(status.hidden(snapshot.hidden));
  if (snapshot.failedCount > 0) {
    warnings.push(status.failedSlices(snapshot.failedCount));
  }
  if (snapshot.scanFailed) warnings.push(status.failed);
  if (warnings.length === 0) return null;
  return (
    <div className="phi-warnings">
      {warnings.map((warning) => (
        <p className="phi-warning" key={warning}>
          <MaterialIcon icon="visibility_off" />
          <span>{warning}</span>
        </p>
      ))}
    </div>
  );
}

const VIEW_STATE_ICONS = {
  pending: "more_horiz",
  checking: "progress_activity",
  clear: "check",
  flagged: "priority_high",
  idle: "more_horiz",
};

// What the check has made of the 3D view: from the front, the side and the top,
// which it looks at for itself, and what's on the pane right now.
function View3dCheck({ view3d }) {
  const { heading, views, thisView, turnTo, viewState } = messages.phi.view3d;
  const [shownPanes, setShownPanes] = useShownPanes();
  // Asking to see the 3D view from a side has to show the 3D view.
  const lookFrom = (key) => {
    if (!shownPanes.includes(PANE_3D)) setShownPanes([...shownPanes, PANE_3D]);
    requestView3d(key);
  };
  return (
    <section className="phi-3d-check" aria-label={heading}>
      <h3>{heading}</h3>
      <div className="phi-3d-chips">
        {view3d.views.map(({ key, state }) => (
          <button
            key={key}
            type="button"
            className={`phi-3d-chip is-${state}`}
            title={`${viewState[state]} ${turnTo[key]}.`}
            onClick={() => lookFrom(key)}
          >
            <MaterialIcon icon={VIEW_STATE_ICONS[state]} />
            {views[key]}
          </button>
        ))}
        <span
          className={`phi-3d-chip phi-3d-chip--screen is-${view3d.screen}`}
          title={messages.phi.view3d.pane[view3d.screen]}
        >
          <MaterialIcon icon={VIEW_STATE_ICONS[view3d.screen]} />
          {thisView}
        </span>
      </div>
    </section>
  );
}

function DecisionBadge({ finding }) {
  const { decided, actions } = messages.phi;
  const isPhi = finding.decision === DECISION.PHI;
  const label = finding.ignored
    ? decided.ignored
    : isPhi
      ? decided.phi
      : decided.notPhi;
  return (
    <div className={`phi-decided${isPhi ? " is-phi" : ""}`}>
      <MaterialIcon icon={isPhi ? "gpp_bad" : "check_circle"} />
      <span>{label}</span>
      <button
        type="button"
        className="phi-link"
        onClick={(event) => {
          event.stopPropagation();
          decideFinding(finding.id, finding.decision);
        }}
      >
        {actions.undo}
      </button>
    </div>
  );
}

// What a flag shows. A decided one folds down to its title unless it's selected,
// so what's left to do stands out. An identifier's explanation is the same on
// every row, so it waits for the selection too.
function CardBody({ finding, selected }) {
  const isFolded = Boolean(finding.decision) && !selected;
  const showsDetail =
    finding.detail && !isFolded && (selected || !finding.detailOnSelect);
  return (
    <>
      {finding.bestImageId && !isFolded && (
        <span className="phi-card-sensitive">
          <PhiSliceCrop imageId={finding.bestImageId} box={finding.bestBox} />
        </span>
      )}
      {finding.crop && !isFolded && (
        <span className="phi-card-sensitive">
          <PhiPictureCrop crop={finding.crop} />
        </span>
      )}
      <span className="phi-card-heading">
        <span className="phi-dot" aria-hidden="true" />
        <span className="phi-card-title">{finding.title}</span>
        <span className="phi-card-severity">
          {SEVERITY_LABELS[finding.severity]}
        </span>
      </span>
      {showsDetail && <span className="phi-card-detail">{finding.detail}</span>}
      {finding.value && !isFolded && (
        <span className="phi-card-value-row">
          <span className="phi-card-value phi-card-sensitive">
            <PhiValue value={finding.value} matches={finding.matches} />
          </span>
          {finding.code && (
            <span className="phi-card-code">{finding.code}</span>
          )}
        </span>
      )}
    </>
  );
}

function DecisionButtons({ finding }) {
  const { actions } = messages.phi;
  const decide = (event, decision) => {
    event.stopPropagation();
    decideFinding(finding.id, decision);
  };
  return (
    <div className="phi-actions">
      <div className="phi-action-row">
        <button
          type="button"
          className="phi-action phi-action--clear"
          onClick={(event) => decide(event, DECISION.NOT_PHI)}
        >
          {actions.notPhi}
        </button>
        <button
          type="button"
          className="phi-action phi-action--phi"
          onClick={(event) => decide(event, DECISION.PHI)}
        >
          {actions.phi}
        </button>
      </div>
      {finding.ignorable && (
        <button
          type="button"
          className="phi-link"
          title={actions.ignoreEverywhereTitle}
          onClick={(event) => {
            event.stopPropagation();
            ignoreEverywhere(finding.id);
          }}
        >
          {actions.ignoreEverywhere}
        </button>
      )}
    </div>
  );
}

function FindingCard({ finding, selected, cardRef }) {
  const isNote = finding.severity === "note";
  const isDecided = Boolean(finding.decision);
  const classes = [
    "phi-card",
    `phi-tone-${finding.severity}`,
    selected ? "is-selected" : "",
    isDecided ? "is-decided" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <article ref={cardRef} className={classes}>
      <button
        type="button"
        className="phi-card-main"
        onClick={() => selectFinding(finding.id)}
        aria-current={selected}
      >
        <CardBody finding={finding} selected={selected} />
      </button>
      {!isNote &&
        (isDecided ? (
          <DecisionBadge finding={finding} />
        ) : (
          selected && <DecisionButtons finding={finding} />
        ))}
    </article>
  );
}

function KeyHint({ keyName, label }) {
  return (
    <span className="phi-key">
      <kbd>{keyName}</kbd>
      {label}
    </span>
  );
}

function KeyHints() {
  const { keys } = messages.phi;
  return (
    <div className="phi-keys" aria-hidden="true">
      <KeyHint keyName="J" label={keys.next} />
      <KeyHint keyName="X" label={keys.notPhi} />
      <KeyHint keyName="P" label={keys.phi} />
      <KeyHint keyName="M" label={keys.marks} />
    </div>
  );
}

function FindingGroups({ snapshot }) {
  const selectedRef = useRef(null);
  const listRef = useRef(null);

  // Just enough to show the selected card. scrollIntoView would also scroll the
  // overflow-hidden layout around the panel.
  useEffect(() => {
    // The whole panel body scrolls (findings and the rows above them).
    const list = listRef.current?.closest(".wrapper");
    if (!list) return;
    const card = selectedRef.current;
    if (!snapshot.selectedId || !card) {
      // Nothing selected: everything's done, or it's a new exam. Back to the top.
      if (!snapshot.selectedId) list.scrollTop = 0;
      return;
    }
    const top = card.offsetTop;
    const bottom = top + card.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom - list.clientHeight;
    }
  }, [snapshot.selectedId, snapshot.selectionNonce]);

  return (
    <div className="phi-list" ref={listRef}>
      {snapshot.groups.map((group) => (
        <section className="phi-group" key={group.source}>
          <h3>
            {group.title}
            <span className="phi-group-count">{group.items.length}</span>
          </h3>
          {group.items.map((finding) => {
            const selected = finding.id === snapshot.selectedId;
            return (
              <FindingCard
                key={finding.id}
                finding={finding}
                selected={selected}
                cardRef={selected ? selectedRef : undefined}
              />
            );
          })}
        </section>
      ))}
      {snapshot.findings.length === 0 && snapshot.phase === "done" && (
        <p className="phi-caveat">{messages.phi.status.caveat}</p>
      )}
    </div>
  );
}

/** The card's height with its whole list in view, in px; 0 while it's hidden. */
function naturalHeight(panel) {
  const body = panel.querySelector(".phi-body");
  const height = panel.getBoundingClientRect().height;
  if (height === 0) return 0;
  return height - body.getBoundingClientRect().height + body.scrollHeight;
}

/**
 * The height the card keeps while a new exam's check has nothing to show yet,
 * so it doesn't fold up for a moment and move every card under it. It is the
 * height its last list asked for, not the one it got: the column then shares
 * out its room as it just did, and can still make the card smaller. Undefined
 * the rest of the time, when the list itself sizes the card.
 */
function useHeldHeight(panelRef, isHeld) {
  const lastHeight = useRef(undefined);
  // After the paint, when reading sizes costs no extra layout.
  useEffect(() => {
    if (isHeld || !panelRef.current) return;
    lastHeight.current = naturalHeight(panelRef.current) || lastHeight.current;
  });
  return isHeld ? lastHeight.current : undefined;
}

/**
 * The curator's list of what to look at on this exam. Selecting a flag moves the
 * view to it; values and crops that may be PHI stay blurred until selected or
 * hovered, so the list is calm to scan and safe on a shared screen.
 */
export default function PhiPanel() {
  const snapshot = usePhiSnapshot();
  if (!snapshot.active) return null;
  return <PhiCard snapshot={snapshot} />;
}

function PhiCard({ snapshot }) {
  const panelRef = useRef(null);
  const height = useHeldHeight(panelRef, isRingSpinning(snapshot));
  const { panelTitle, actions, status } = messages.phi;
  const { marksVisible, everydayTextLabeled, findings } = snapshot;
  const everydayTitle = everydayTextLabeled
    ? actions.everydayLabelsOn
    : actions.everydayLabelsOff;

  return (
    <div
      id="phi-panel"
      ref={panelRef}
      className="side-panel"
      data-curator-target="phi-check"
      style={{ height }}
    >
      <h2 id="title">
        <MaterialIcon icon="shield" />
        {panelTitle}
        <button
          type="button"
          className="phi-marks-toggle phi-everyday-toggle"
          title={everydayTitle}
          aria-label={everydayTitle}
          aria-pressed={everydayTextLabeled}
          onClick={() => setEverydayTextLabeled(!everydayTextLabeled)}
        >
          <MaterialIcon icon={everydayTextLabeled ? "label" : "label_off"} />
        </button>
        <button
          type="button"
          className="phi-marks-toggle"
          title={marksVisible ? actions.marksOn : actions.marksOff}
          aria-label={marksVisible ? actions.marksOn : actions.marksOff}
          aria-pressed={marksVisible}
          onClick={() => setMarksVisible(!marksVisible)}
        >
          <MaterialIcon icon={marksVisible ? "visibility" : "visibility_off"} />
        </button>
      </h2>
      {/* The ring and count stay in place (the curator's ask); everything
          under them is one scrolling body, so a short panel can still reach
          every row. Mask boxes have a panel of their own (auto-mask). */}
      <Summary snapshot={snapshot} />
      <div className="wrapper phi-body">
        <CoverageWarnings snapshot={snapshot} />
        {snapshot.view3d && <View3dCheck view3d={snapshot.view3d} />}
        <FindingGroups snapshot={snapshot} />
        {findings.length > 0 && (
          <>
            <p className="phi-caveat">{status.caveat}</p>
            <KeyHints />
          </>
        )}
      </div>
    </div>
  );
}

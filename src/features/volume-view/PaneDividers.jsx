/**
 * The lines between a volume exam's panes. Dragging one resizes the panes on
 * either side of it, and a double-click shares their room out evenly again.
 * From the keyboard, the arrow keys move a line.
 */
import React from "react";

import { messages } from "@/lib/messages";

import { evenedSplit, resizedSplit } from "./paneArrangement";
import { followPointer } from "./paneDrag";
import usePaneArrangement from "./usePaneArrangement";

import "./PaneArranging.css";

const text = messages.viewportPanes;

// The narrowest a drag leaves a pane.
const MIN_PANE_PX = 120;
// How far an arrow key moves a line, as a share of the panes it lies between.
const KEY_STEP = 0.02;

const KEY_STEPS = {
  row: { ArrowLeft: -1, ArrowRight: 1 },
  column: { ArrowUp: -1, ArrowDown: 1 },
};

export default function PaneDividers({ dividers }) {
  const [arrangement, setArrangement] = usePaneArrangement();

  // Every step resizes from the arrangement the drag started with.
  const startResize = (event, divider) => {
    if (event.button !== 0) return;
    const viewer = event.currentTarget.parentElement;
    const isRow = divider.split === "row";
    const viewerPx = isRow ? viewer.clientWidth : viewer.clientHeight;
    const splitPx = viewerPx * divider.extent;
    const startAt = isRow ? event.clientX : event.clientY;
    let resized = arrangement;
    followPointer(event, {
      onMove(moveEvent) {
        const at = isRow ? moveEvent.clientX : moveEvent.clientY;
        resized = resizedSplit(
          arrangement,
          divider,
          (at - startAt) / splitPx,
          MIN_PANE_PX / splitPx,
        );
        setArrangement(resized, { keep: false });
      },
      // Escape puts the line back.
      onEnd: (endEvent) =>
        setArrangement(endEvent.type === "pointerup" ? resized : arrangement),
    });
  };

  const resizeByKey = (event, divider) => {
    const step = KEY_STEPS[divider.split][event.key];
    if (!step) return;
    // The arrow keys also move between exams. On a line they move the line.
    event.preventDefault();
    event.stopPropagation();
    setArrangement(resizedSplit(arrangement, divider, step * KEY_STEP));
  };

  return dividers.map((divider) => (
    <div
      key={divider.key}
      className="pane-divider"
      data-split={divider.split}
      style={{ gridArea: divider.area }}
      role="separator"
      aria-orientation={divider.split === "row" ? "vertical" : "horizontal"}
      aria-label={text.resize}
      title={text.resizeHint}
      tabIndex={0}
      // A press must not leave the keyboard on the line: the arrow keys
      // would then move it instead of going to the next exam.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => startResize(event, divider)}
      onDoubleClick={() => setArrangement(evenedSplit(arrangement, divider))}
      onKeyDown={(event) => resizeByKey(event, divider)}
    />
  ));
}

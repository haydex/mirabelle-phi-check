/**
 * A volume pane's name badge, which is also how the curator arranges the
 * panes. Dragged onto another pane it swaps places with it or docks beside it
 * (paneDrag.js), and its × takes the pane off; the title bar's Viewports menu
 * brings it back. From the keyboard, the arrow keys on the name swap the pane
 * with its neighbour on that side.
 *
 * It keeps the label's class, so what places or hides a pane's label (focus
 * mode, Safe Screenshot) treats it the same.
 */
import React from "react";

import RendererTag from "@/components/RendererTag";
import { messages } from "@/lib/messages";

import { neighbourOf, swappedPanes } from "./paneArrangement";
import { startPaneMove } from "./paneDrag";
import usePaneArrangement from "./usePaneArrangement";
import useShownPanes from "./useShownPanes";

import "@/components/ViewportLabel.css";
import "./PaneArranging.css";

const text = messages.viewportPanes;

const KEY_SIDES = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "top",
  ArrowDown: "bottom",
};

// Cornerstone's tools listen on the pane itself: stopped on its way down, a
// press on the badge never starts one. Prevented too, so the badge doesn't
// take the keyboard after a click, and the arrow keys go on moving between
// exams.
function keepPressFromTools(event) {
  event.stopPropagation();
  event.preventDefault();
}

export default function PaneHandle({ viewportId, name, renderer }) {
  const [arrangement, setArrangement] = usePaneArrangement();
  const [shownPanes, setShownPanes] = useShownPanes();

  const swapByKey = (event) => {
    const side = KEY_SIDES[event.key];
    if (!side) return;
    event.preventDefault();
    event.stopPropagation();
    const neighbour = neighbourOf(arrangement, viewportId, side);
    if (neighbour) {
      setArrangement(swappedPanes(arrangement, viewportId, neighbour));
    }
  };

  return (
    <div
      className="viewport-label pane-handle"
      onMouseDownCapture={keepPressFromTools}
      onTouchStartCapture={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="pane-handle-grip"
        title={text.moveHint}
        aria-label={text.move(name)}
        onPointerDown={(event) =>
          startPaneMove(event, {
            pane: viewportId,
            arrangement,
            onDrop: setArrangement,
          })
        }
        onKeyDown={swapByKey}
      >
        {name}
        <RendererTag renderer={renderer} />
      </button>
      <button
        type="button"
        className="pane-handle-remove"
        title={text.hide(name)}
        aria-label={text.hide(name)}
        onClick={() =>
          setShownPanes(shownPanes.filter((id) => id !== viewportId))
        }
      >
        <span className="material-symbols-rounded" aria-hidden="true">
          close
        </span>
      </button>
    </div>
  );
}

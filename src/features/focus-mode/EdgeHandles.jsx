/**
 * The button each floating bar waits behind (railAutoHide.js), in the middle
 * of its edge of the screen: the title bar's at the top, the rails' on the
 * left and right, the review actions' at the bottom.
 *
 * Each carries the icon of what is behind it and reads out the main thing
 * that bar would tell, in the rails' ring and value (features/readouts):
 * which exam of the review this is, the pane's zoom, the PHI check, and how
 * many exams are decided. Pointing at one brings its bar back, and a click
 * pins the bar.
 *
 * A button never moves from under the pointer: when its bar shows it stays
 * where it is, now as the pin, so the click that follows pins the bar and
 * can't land on one of the bar's own buttons. Once the pointer has left it,
 * it steps aside ("is-away"): the title bar's and the review actions' become
 * a small pin tab against the bar, since those bars have no room for a pin
 * of their own, and a rail's goes, since a rail has its pin at its top
 * (RailPin).
 *
 * railAutoHide.css places them and shows only those of sides that can hide.
 */
import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import { maskStepTarget } from "@/features/mask/MaskReviewSwitch";
import Readout from "@/features/readouts/Readout";
import useDecidedReadout from "@/features/readouts/useDecidedReadout";
import usePanelReadouts from "@/features/readouts/usePanelReadouts";
import { useSettings } from "@/features/settings/settingsStore";

import { isRailPinned, toggleRailPin } from "./railAutoHide";

// `reads` names the readout; `tipSide` is away from the edge it sits on.
const HANDLES = [
  {
    side: "top",
    name: "Title bar",
    icon: "folder_open",
    reads: "navigation",
    tipSide: "bottom",
  },
  {
    side: "left",
    name: "Tools",
    icon: "tune",
    reads: "zoom",
    tipSide: "right",
  },
  {
    side: "right",
    name: "Panels",
    icon: "shield",
    reads: "phi",
    tipSide: "left",
  },
  {
    side: "bottom",
    name: "Review actions",
    icon: "rule",
    reads: "decided",
    tipSide: "top",
  },
];

function handleTip(name, readout, pinned) {
  const told = readout?.tip ? ` · ${readout.tip}` : "";
  const click = pinned
    ? "Click to let it hide again"
    : "Click to keep it shown";
  return `${name}${told}. ${click}`;
}

/**
 * Whether the button has stepped aside: its bar shows and the pointer isn't
 * on it. Worked out when the bar shows, and again when the pointer leaves.
 */
function useSteppedAside(ref, waiting) {
  const [away, setAway] = useState(false);
  useLayoutEffect(() => {
    setAway(!waiting && !ref.current?.matches(":hover"));
  }, [ref, waiting]);
  return [away, () => setAway(!waiting)];
}

function EdgeHandle({ handle, readout, waiting, step }) {
  const ref = useRef(null);
  const [away, onPointerLeave] = useSteppedAside(ref, waiting);
  const pinned = isRailPinned(handle.side);
  const names = ["edge-handle", `edge-handle--${handle.side}`];
  if (waiting) names.push("is-waiting");
  if (away) names.push("is-away");
  return (
    <button
      ref={ref}
      type="button"
      className={names.join(" ")}
      data-edge-handle={handle.side}
      data-step={step}
      data-tip={handleTip(handle.name, readout, pinned)}
      data-tip-side={handle.tipSide}
      aria-label={`Keep the ${handle.name.toLowerCase()} shown`}
      aria-pressed={pinned}
      onPointerLeave={onPointerLeave}
      onClick={() => toggleRailPin(handle.side)}
    >
      <span className="edge-handle__readout">
        <Readout icon={handle.icon} readout={readout} />
      </span>
      <MaterialIcon icon="keep" className="edge-handle__pin" />
    </button>
  );
}

/**
 * @param {object} props
 * @param {string} props.hidden the sides out of sight now, as "top left"
 */
export default function EdgeHandles({ hidden }) {
  const waiting = hidden.split(" ");
  useSettings();
  const readouts = { ...usePanelReadouts(), decided: useDecidedReadout() };
  // The review actions' button is in its bar's colour: the step's, on the
  // mask pages (OperationsPanel.css).
  const step = maskStepTarget(useLocation().pathname)?.step;
  // Outside the bars, which are see-through while they wait.
  const host = document.getElementById("app");
  if (!host) return null;
  return createPortal(
    <>
      {HANDLES.map((handle) => (
        <EdgeHandle
          key={handle.side}
          handle={handle}
          readout={readouts[handle.reads] ?? null}
          waiting={waiting.includes(handle.side)}
          step={handle.side === "bottom" ? step : undefined}
        />
      ))}
    </>,
    host,
  );
}

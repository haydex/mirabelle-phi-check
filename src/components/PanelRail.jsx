/**
 * A column of side panels folded into icons: what a hidden column shows, and
 * what Full screen's Clear and Icons styles show for both columns. Pointing at
 * an icon opens its panel beside the rail, over the images; a click keeps it
 * open until a click elsewhere (features/focus-mode/revealOnHover follows the
 * pointer, RouteLayout shows the panel).
 *
 * The exam filters aren't here: they sit in the header in every style. The
 * left rail also carries the mouse tools (features/title-bar/RailTools).
 *
 * Each icon reads out what its panel would tell (features/readouts): the PHI
 * flags open, the mask boxes, the exam's modality and images, and so on, in
 * a small ring with the value under it, like the title bar's measures.
 *
 * A rail that floats over the images can wait out of sight behind the pin
 * button at its top (features/focus-mode/railAutoHide).
 */
import React from "react";
import { flushSync } from "react-dom";

import RailPin from "@/features/focus-mode/RailPin";
import { PAGE_PARTS, showPartNow } from "@/features/focus-mode/revealOnHover";
import Readout, { tipWithReadout } from "@/features/readouts/Readout";
import usePanelReadouts from "@/features/readouts/usePanelReadouts";
import RailActions from "@/features/title-bar/RailActions";
import RailTools from "@/features/title-bar/RailTools";
import { PANEL_ICONS, PANEL_TITLES } from "@/lib/panelLayout";

import "./PanelRail.css";

const FOCUSABLE =
  "button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex='0']";

function partElement(id) {
  return document.querySelector(
    PAGE_PARTS[id] ?? `.dock-frame[data-panel="${id}"]`,
  );
}

// Enter or Space take focus into the part, which then stays open for as long
// as focus is in it. A mouse click doesn't, so no field there catches the
// review hotkeys; it pins the part open instead (revealOnHover). The part is
// shown first, since a hidden one can't take focus.
export function focusIntoPart(id) {
  flushSync(() => showPartNow(id));
  const controls = partElement(id)?.querySelectorAll(FOCUSABLE) ?? [];
  [...controls].find((control) => control.getClientRects().length)?.focus();
}

// What stands under a panel's icon while it has nothing to read out, so
// every button on a rail has a line under its icon.
const PANEL_WORDS = {
  navigation: "Exams",
  tools: "Tools",
  phi: "PHI",
  masks: "Masks",
  seg: "Seg",
  details: "Details",
  info: "Info",
};

function railIconClass(page, readout, word) {
  const names = ["rail-icon"];
  if (page) names.push("rail-icon--page");
  if (readout) names.push("has-readout");
  else if (word) names.push("has-word");
  return names.join(" ");
}

/**
 * The icon of one part, with its readout if it has one, or else `word`
 * under it. `tipSide` is where its name shows: away from the screen edge the
 * icon sits on.
 */
export function RailIcon({
  id,
  icon,
  label,
  open,
  tipSide,
  page = false,
  readout = null,
  word = null,
}) {
  return (
    <button
      type="button"
      className={railIconClass(page, readout, word)}
      data-part-icon={id}
      data-tip={tipWithReadout(label, readout)}
      data-tip-side={tipSide}
      aria-label={label}
      aria-expanded={open}
      onClick={(event) => {
        if (event.detail === 0) focusIntoPart(id);
      }}
    >
      <Readout icon={icon} readout={readout} />
      {!readout && word && (
        <span className="rail-tool__word" aria-hidden="true">
          {word}
        </span>
      )}
    </button>
  );
}

export default function PanelRail({ side, ids, openPart }) {
  const tipSide = side === "left" ? "right" : "left";
  const readouts = usePanelReadouts();
  return (
    <nav
      className={`panel-rail panel-rail--${side}`}
      aria-label={side === "left" ? "Left panels" : "Right panels"}
    >
      <RailPin side={side} tipSide={tipSide} />
      {ids.map((id) => (
        <RailIcon
          key={id}
          id={id}
          icon={PANEL_ICONS[id] ?? "widgets"}
          label={PANEL_TITLES[id] ?? id}
          open={openPart === id}
          tipSide={tipSide}
          readout={readouts[id] ?? null}
          word={PANEL_WORDS[id]}
        />
      ))}
      {/* Under the left column's panels: the mouse tools and the view
          buttons, one press each. */}
      {side === "left" && <RailTools tipSide={tipSide} readouts={readouts} />}
      {side === "left" && <RailActions tipSide={tipSide} />}
      {side === "right" && (
        <RailIcon
          id="slices"
          icon="burst_mode"
          label="Slices"
          open={openPart === "slices"}
          tipSide={tipSide}
          page
          readout={readouts.slices}
        />
      )}
    </nav>
  );
}

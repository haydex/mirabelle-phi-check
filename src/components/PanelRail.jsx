/**
 * A column of side panels folded into icons: what a hidden column shows, and
 * what Full screen's Clear and Icons styles show for both columns. Pointing at
 * an icon opens its panel beside the rail, over the images; a click keeps it
 * open until a click elsewhere (features/focus-mode/revealOnHover follows the
 * pointer, RouteLayout shows the panel).
 *
 * In the Full screen styles that fold them, the Filters bar and the stack's
 * slice browser get an icon here too.
 */
import React from "react";
import { flushSync } from "react-dom";

import MaterialIcon from "@/components/MaterialIcon";
import { PAGE_PARTS, showPartNow } from "@/features/focus-mode/revealOnHover";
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
function focusIntoPart(id) {
  flushSync(() => showPartNow(id));
  const controls = partElement(id)?.querySelectorAll(FOCUSABLE) ?? [];
  [...controls].find((control) => control.getClientRects().length)?.focus();
}

/**
 * The icon of one part. `tipSide` is where its name shows: away from the
 * screen edge the icon sits on.
 */
export function RailIcon({ id, icon, label, open, tipSide, page = false }) {
  return (
    <button
      type="button"
      className={`rail-icon${page ? " rail-icon--page" : ""}`}
      data-part-icon={id}
      data-tip={label}
      data-tip-side={tipSide}
      aria-label={label}
      aria-expanded={open}
      onClick={(event) => {
        if (event.detail === 0) focusIntoPart(id);
      }}
    >
      <MaterialIcon icon={icon} />
    </button>
  );
}

export default function PanelRail({ side, ids, openPart }) {
  const tipSide = side === "left" ? "right" : "left";
  return (
    <nav
      className={`panel-rail panel-rail--${side}`}
      aria-label={side === "left" ? "Left panels" : "Right panels"}
    >
      {side === "left" && (
        <RailIcon
          id="filters"
          icon="filter_list"
          label="Filters"
          open={openPart === "filters"}
          tipSide={tipSide}
          page
        />
      )}
      {ids.map((id) => (
        <RailIcon
          key={id}
          id={id}
          icon={PANEL_ICONS[id] ?? "widgets"}
          label={PANEL_TITLES[id] ?? id}
          open={openPart === id}
          tipSide={tipSide}
        />
      ))}
      {side === "right" && (
        <RailIcon
          id="slices"
          icon="burst_mode"
          label="Slices"
          open={openPart === "slices"}
          tipSide={tipSide}
          page
        />
      )}
    </nav>
  );
}

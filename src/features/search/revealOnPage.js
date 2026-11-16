/**
 * Brings what a search result points at into view: a side panel, wherever the
 * curator has put it (open column, rail, or compact drawer), or one row of the
 * Details panel. Never clicks or submits anything on the page.
 */
import { flushSync } from "react-dom";

import { pinPart, showPartNow } from "@/features/focus-mode/revealOnHover";
import { setCompactPanel } from "@/features/presentationSlice";

const HIT_CLASS = "is-search-hit";
const HIT_MS = 1600;

/** Marks an element briefly, so the eye finds where the search landed. */
export function flashElement(element) {
  element.classList.remove(HIT_CLASS);
  // Restart the animation when the same element is found twice in a row.
  void element.offsetWidth;
  element.classList.add(HIT_CLASS);
  setTimeout(() => element.classList.remove(HIT_CLASS), HIT_MS);
}

function panelFrame(id) {
  return document.querySelector(`.dock-frame[data-panel="${id}"]`);
}

/** Whether the page has this side panel at all. */
export function hasPanel(id) {
  return Boolean(panelFrame(id));
}

/**
 * Shows the panel `id` and returns its frame, or null when the page has none.
 * A narrow window opens its column as a drawer; a column folded into a rail
 * flies the panel out and keeps it open until a click elsewhere.
 */
export function revealPanel(id, dispatch) {
  const frame = panelFrame(id);
  if (!frame) return null;
  const column = frame.closest("#left-panel, #right-panel");
  const side = column?.id === "left-panel" ? "left" : "right";
  if (window.matchMedia("(max-width: 1100px)").matches) {
    flushSync(() => dispatch(setCompactPanel(side)));
  } else if (column?.classList.contains("is-rail")) {
    flushSync(() => showPartNow(id));
    pinPart(id);
  }
  frame.scrollIntoView({ block: "nearest" });
  return frame;
}

/** Shows the Details panel and points at the row named `key`. */
export function revealDetail(key, dispatch) {
  if (!revealPanel("details", dispatch)) return;
  const row = document.querySelector(
    `#details-panel .detail-item[data-detail-key="${CSS.escape(key)}"]`,
  );
  if (!row) return;
  row.scrollIntoView({ block: "center" });
  flashElement(row);
}

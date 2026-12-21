import { useSyncExternalStore } from "react";
import { getAppearance, subscribeAppearance } from "@/lib/appearance";

/**
 * Appearance > Navigation layout, and the places it moves the IEC
 * Explorer's controls to.
 *
 * NavigationPanel draws an empty slot: above its buttons for the search in
 * "search-first", under them for the exam slider in "exam-slider". The IEC
 * Explorer, a sibling in the same card (components/RouteLayout), portals that
 * one control into it, so its state stays its own, and shows the other and
 * its filters itself, over the grid. Where Navigation draws no slot (Full
 * screen puts its buttons in the title bar, or the layout is "classic"), the
 * explorer keeps its own title row.
 */

export const SEARCH_FIRST = "search-first";
export const EXAM_SLIDER = "exam-slider";

/**
 * The slot under the title bar's strip of exams (Full screen, or both bars
 * hidden), where the explorer puts the exam slider too, whatever the layout.
 */
export const TITLE_BAR_SLIDER = "title-bar-slider";

const getNavigationLayout = () => getAppearance().navigationLayout;

export function useNavigationLayout() {
  return useSyncExternalStore(subscribeAppearance, getNavigationLayout);
}

const slots = new Map();
const listeners = new Set();
const slotRefs = new Map();

function subscribeSlots(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The ref NavigationPanel puts on a slot. One function per name, so React
 * doesn't detach and attach it on every render.
 */
export function navigationSlotRef(name) {
  if (!slotRefs.has(name)) {
    slotRefs.set(name, (element) => {
      if (slots.get(name) === element) return;
      if (element) slots.set(name, element);
      else slots.delete(name);
      listeners.forEach((listener) => listener());
    });
  }
  return slotRefs.get(name);
}

/** The slot's element while Navigation shows it, else null. */
export function useNavigationSlot(name) {
  return useSyncExternalStore(
    subscribeSlots,
    () => slots.get(name) ?? null,
    () => null,
  );
}

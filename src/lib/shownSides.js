/**
 * The four sides of the exam pages (title bar, left panels, right panels,
 * review actions) and whether each is shown beside the images or hidden, which
 * leaves it as buttons floating over them (features/focus-mode/sideDocks).
 *
 * The state is presentation.panelConfig.open, kept in this browser (store.js
 * saves it). Settings > Panels says how each side starts.
 */

import { isBoolean, readSavedChoice } from "@/lib/savedChoice";

// Older browsers hold only `left` and `right` under this key.
export const SHOWN_SIDES_KEY = "mirabelle.sidePanelsOpen";

/** Each side, with its name, its icons' stem and the setting it starts from. */
export const SIDES = Object.freeze(
  [
    { id: "top", name: "Title bar", icon: "top_panel" },
    { id: "left", name: "Left panels", icon: "left_panel" },
    { id: "right", name: "Right panels", icon: "right_panel" },
    { id: "bottom", name: "Review actions", icon: "bottom_panel" },
  ].map((side) => Object.freeze({ ...side, setting: `${side.id}SideShown` })),
);

/** The sides as they were last left. One never saved is shown. */
export function readLastShownSides() {
  const saved = readSavedChoice(
    SHOWN_SIDES_KEY,
    {},
    (value) => value !== null && typeof value === "object",
  );
  return Object.fromEntries(
    SIDES.map(({ id }) => [id, isBoolean(saved[id]) ? saved[id] : true]),
  );
}

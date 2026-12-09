/**
 * Appearance > Panel colors, as each side panel's frame draws it
 * (components/PanelDock, PanelDock.css): `data-tint` while a panel has a
 * colour, `data-tint-title`, `-items`, `-outline`, `-borders` and `-accents`
 * for how far it reaches, and the colour and its strengths as --pt-*
 * properties the CSS mixes from.
 */
import { useSyncExternalStore } from "react";
import {
  getAppearance,
  panelTintKeys,
  subscribeAppearance,
  TINTED_PANELS,
} from "@/lib/appearance";

// How much of the colour goes into the panel's border.
const OUTLINE_MIX = { plain: "0%", tinted: "35%", strong: "90%" };

// The Navigation card's tint is the IEC Explorer's, which fills the card
// under Navigation's box; the box keeps Navigation's own colour.
const TINT_OF_FRAME = { navigation: "explorer" };

const TINTED_IDS = new Set(TINTED_PANELS.map(({ id }) => id));

/** The colour a choice draws in, as CSS; null for Plain. */
function tintColor(choice, customColor) {
  if (choice === "info") return "var(--ui-panel-tint-info)";
  if (choice === "accent") return "var(--ui-accent)";
  if (choice === "custom") return customColor;
  return null;
}

/** The attributes and style a panel's frame takes; null when it is Plain. */
export function panelTintProps(appearance, tintId) {
  const keys = panelTintKeys(tintId);
  const color = tintColor(appearance[keys.color], appearance[keys.custom]);
  if (!color) return null;
  return {
    "data-tint": "",
    "data-tint-title": appearance[keys.title],
    "data-tint-items": appearance[keys.items],
    "data-tint-outline": appearance[keys.outline],
    "data-tint-borders": appearance[keys.borders],
    "data-tint-accents": appearance[keys.accents],
    style: {
      "--pt": color,
      "--pt-strength": `${appearance[keys.strength]}%`,
      "--pt-line": OUTLINE_MIX[appearance[keys.outline]] ?? "0%",
    },
  };
}

/** The tint of the dock frame holding panel `frameId`, or null. */
export function usePanelTint(frameId) {
  const appearance = useSyncExternalStore(
    subscribeAppearance,
    getAppearance,
    getAppearance,
  );
  const tintId = TINT_OF_FRAME[frameId] ?? frameId;
  return TINTED_IDS.has(tintId) ? panelTintProps(appearance, tintId) : null;
}

/**
 * The mouse cursor a 2D pane shows for the tool a left drag uses, as
 * Cornerstone's tools show theirs: a small cross where the pointer is, and
 * the tool's icon beside it.
 *
 * The drawings and their sizes are Cornerstone's own (its tools' cursors,
 * MIT licence), kept here as data, so a pane shows the same cursor with
 * either viewer and none of Cornerstone is loaded for it.
 */

// The colour Cornerstone draws its cursors in (its "highlighted" colour).
const CURSOR_COLOUR = "rgb(0, 255, 0)";
// The cross takes the first 16 pixels each way, and the icon the next 16.
const CROSS_SIZE = 16;
const ICON_SIZE = 16;
// The pointer is the middle of the cross.
const POINTER_AT = CROSS_SIZE / 2;

const CROSS = `<path stroke="${CURSOR_COLOUR}" d="M8 16L8 0"/><path stroke="${CURSOR_COLOUR}" d="M16 8L0 8"/>`;

// Each tool's icon: the box it is drawn in, and the drawing.
const ICONS = Object.freeze({
  window: {
    viewBox: [18, 18],
    drawing: `<path fill="${CURSOR_COLOUR}" d="M14.5,3.5 a1 1 0 0 1 -11,11 Z" stroke="none" opacity="0.8"/><circle cx="9" cy="9" r="8" fill="none" stroke-width="2" stroke="${CURSOR_COLOUR}"/>`,
  },
  crosshairs: {
    viewBox: [1792, 1792],
    drawing: `<path fill="${CURSOR_COLOUR}" d="M1325 1024h-109q-26 0-45-19t-19-45v-128q0-26 19-45t45-19h109q-32-108-112.5-188.5t-188.5-112.5v109q0 26-19 45t-45 19h-128q-26 0-45-19t-19-45v-109q-108 32-188.5 112.5t-112.5 188.5h109q26 0 45 19t19 45v128q0 26-19 45t-45 19h-109q32 108 112.5 188.5t188.5 112.5v-109q0-26 19-45t45-19h128q26 0 45 19t19 45v109q108-32 188.5-112.5t112.5-188.5zm339-192v128q0 26-19 45t-45 19h-143q-37 161-154.5 278.5t-278.5 154.5v143q0 26-19 45t-45 19h-128q-26 0-45-19t-19-45v-143q-161-37-278.5-154.5t-154.5-278.5h-143q-26 0-45-19t-19-45v-128q0-26 19-45t45-19h143q37-161 154.5-278.5t278.5-154.5v-143q0-26 19-45t45-19h128q26 0 45 19t19 45v143q161 37 278.5 154.5t154.5 278.5h143q26 0 45 19t19 45z"/>`,
  },
  selection: {
    viewBox: [127, 60],
    drawing: `<path fill="${CURSOR_COLOUR}" d="M8.86,2.25V66.08H72.69V2.25H8.86ZM65.28,58.67h-49v-49h49v49Z" transform="translate(-8.86 -2.25)"/><rect fill="${CURSOR_COLOUR}" x="80.19" y="25.03" width="47.14" height="15.85"/><rect fill="${CURSOR_COLOUR}" x="95.84" y="9.38" width="15.85" height="47.14"/>`,
  },
});

// The cross and one icon as a picture, the icon fitted to its 16 pixels.
function cursorPicture({ viewBox, drawing }) {
  const size = CROSS_SIZE + ICON_SIZE;
  const scale = ICON_SIZE / Math.max(...viewBox, 1);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><g>${CROSS}</g><g transform="translate(${CROSS_SIZE}, ${CROSS_SIZE}) scale(${scale})">${drawing}</g></svg>`;
}

// Each cursor as CSS, made the first time it is asked for.
const made = new Map();

/**
 * @param {string} tool What a left drag does: "window", "crosshairs" or
 *   "selection" (slice/sliceControls PRIMARY_DRAGS).
 * @returns {string} The CSS `cursor` for it, or "" (the pane's usual
 *   cursor) for anything else.
 */
export function toolCursor(tool) {
  const icon = ICONS[tool];
  if (!icon) return "";
  if (!made.has(tool)) {
    const picture = encodeURIComponent(cursorPicture(icon));
    made.set(
      tool,
      `url("data:image/svg+xml,${picture}") ${POINTER_AT} ${POINTER_AT}, auto`,
    );
  }
  return made.get(tool);
}

/** The CSS `cursor` that shows no pointer at all. */
export const NO_CURSOR = "none";

import React from "react";

// Line drawings for the assistant's small round controls, on a 12 x 12 grid.
// Resize is the app's own; the others are adapted from Feather icons (MIT
// License), halved from their 24 x 24 grid.
const GLYPHS = {
  resize: "M3 9 9 3M7 9l2-2",
  rotate: "M11.5 2v3h-3M10.25 7.5a4.5 4.5 0 1 1-1.06-4.68L11.5 5",
  reset: "M4.5 7 2 4.5 4.5 2M10 10V6.5a2 2 0 0 0-2-2H2",
  show: "M.5 6s2-4 5.5-4 5.5 4 5.5 4-2 4-5.5 4S.5 6 .5 6zM7.5 6a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z",
  hide: "M8.97 8.97A5.04 5.04 0 0 1 6 10C2.5 10 .5 6 .5 6a9.23 9.23 0 0 1 2.53-2.97M4.95 2.12A4.56 4.56 0 0 1 6 2c3.5 0 5.5 4 5.5 4a9.25 9.25 0 0 1-1.08 1.6M7.06 7.06a1.5 1.5 0 1 1-2.12-2.12M.5.5l11 11",
  // Feather's "sliders", for the Aurora Studio.
  studio:
    "M2 10.5V7M2 5V1.5M6 10.5V6M6 4V1.5M10 10.5V8M10 6V1.5M.5 7h3M4.5 4h3M8.5 8h3",
};

/**
 * @param {object} props
 * @param {"resize" | "rotate" | "reset" | "show" | "hide" | "studio"} props.name
 */
export default function LauncherGlyph({ name }) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d={GLYPHS[name]} />
    </svg>
  );
}

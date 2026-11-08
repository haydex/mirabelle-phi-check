import React from "react";

import "./MirabelleCharacter.css";

// Adapted from the Material Symbols "auto_awesome" icon (Apache License 2.0).
// The official large star is kept, one of its two equal small stars is enlarged
// to a medium one, and the set is mirrored so the smaller stars sit on the left.
const LARGE_STAR =
  "M645 -165 L737 -362 938 -452 737 -542 645 -738 552 -542 352 -452 552 -362Z";
const MEDIUM_STAR =
  "M213 -551 L269 -681 404 -741 269 -799 213 -923 157 -799 22 -741 157 -681Z";
const SMALL_STAR =
  "M206 -37 L244 -121 335 -161 244 -201 206 -289 168 -201 77 -161 168 -121Z";

/** The curator assistant's mark: large, medium and small sparkles in one colour. */
export default function MirabelleCharacter({ className = "" }) {
  return (
    <svg
      className={`mirabelle-character${className ? ` ${className}` : ""}`}
      viewBox="0 -960 960 960"
      aria-hidden="true"
      focusable="false"
    >
      <path d={LARGE_STAR} />
      <path d={MEDIUM_STAR} />
      <path d={SMALL_STAR} />
    </svg>
  );
}

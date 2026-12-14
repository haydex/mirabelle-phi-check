import React from "react";

/** The arrow in the corner of a home page pill. */
export function PillArrow() {
  return (
    <span className="home-pill-arrow" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M7 17 17 7M9 7h8v8" />
      </svg>
    </span>
  );
}

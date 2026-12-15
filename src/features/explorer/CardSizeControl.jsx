import React from "react";

import MaterialIcon from "@/components/MaterialIcon";

import { CARD_SIZES, useCardSize } from "./cardSize";

import "./CardSizeControl.css";

// The same icons as a review's tile sizes (IecExplorer).
const LOOKS = {
  small: { icon: "apps", label: "Small thumbnails" },
  medium: { icon: "grid_view", label: "Medium thumbnails" },
  large: { icon: "crop_square", label: "Large thumbnails" },
};

/** Small, medium or large cards, for the library and the home page. */
export default function CardSizeControl() {
  const [size, choose] = useCardSize();
  return (
    <div className="card-sizes" role="group" aria-label="Thumbnail size">
      {CARD_SIZES.map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={size === name}
          aria-label={LOOKS[name].label}
          title={LOOKS[name].label}
          onClick={() => choose(name)}
        >
          <MaterialIcon icon={LOOKS[name].icon} />
        </button>
      ))}
    </div>
  );
}

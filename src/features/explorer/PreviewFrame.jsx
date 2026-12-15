import React from "react";

import { usePreviewFloats } from "@/features/settings/settingsStore";

import DockedPreview from "./DockedPreview";
import FloatingPreview from "./FloatingPreview";

/**
 * What holds the chosen exam's preview, on the library, a review's page and
 * the home page: a column of the page, or a window floating over it, as
 * Settings > Viewing > Explorer preview says. Takes DockedPreview's props.
 */
export default function PreviewFrame(props) {
  const floats = usePreviewFloats();
  const Frame = floats ? FloatingPreview : DockedPreview;
  return <Frame {...props} />;
}

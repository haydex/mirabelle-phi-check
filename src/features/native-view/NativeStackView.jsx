/**
 * A stack exam shown by Mirabelle's own engine: the image pane and, for more
 * than one image, the slice browser beside it, laid out as StackView lays
 * them, with no Cornerstone viewport, tool or rendering engine behind them.
 *
 * The exam has to have been read by Mirabelle's own loader
 * (engine/stack/stackLoader). One it can't read is opened through
 * Cornerstone, and StackView shows it.
 */
import React, { useEffect, useMemo, useState } from "react";
import { useDispatch } from "react-redux";

import { setOption } from "@/features/optionSlice";
import SliceBrowser from "@/features/stack-view/SliceBrowser";

import { announceToApp } from "@/engine";

import NativeStackViewport from "./NativeStackViewport";

// The layout StackView has.
import "@/features/stack-view/StackView.css";

/**
 * @param {object} props
 * @param {string[]} props.frames The stack's images.
 * @param {string} [props.segmentationId] The Mask page's selection: with
 *   one, the Select tool draws mask rectangles on the image.
 * @param {string} [props.initialImageId] The image to open on, when coming
 *   back from the Tomo view.
 * @param {boolean} [props.showAutoMaskToggle] Puts the Auto PHI masks switch
 *   in the slice column (see SliceBrowser).
 * @param {boolean} [props.waiting] Held while the next exam loads (see
 *   HeldViewer): the last exam's picture and slices are hidden.
 */
export default function NativeStackView({
  frames,
  segmentationId,
  initialImageId,
  showAutoMaskToggle = false,
  waiting = false,
}) {
  const dispatch = useDispatch();
  // The pane once its first image is up; drives the slice browser.
  const [viewport, setViewport] = useState(null);
  // Worked out once for each stack, not as the image shown changes: the
  // viewer is kept from one exam to the next (HeldViewer), and the next
  // exam's stack opens where it was left.
  const initialImageIdIndex = useMemo(
    () => Math.max(frames?.indexOf(initialImageId) ?? 0, 0),
    [frames],
  );

  // As StackView says on mounting: what redraws itself for a new viewer
  // (the previous mask's box) hears it. Again for each exam a held viewer
  // takes in.
  useEffect(() => {
    announceToApp("VolumeReallyLoaded", {});
  }, [frames]);

  const handleImageChange = (imageId) =>
    dispatch(setOption({ key: "currentImageId", value: imageId }));

  return (
    <div id="stack-view" className={waiting ? "viewer is-waiting" : "viewer"}>
      <NativeStackViewport
        frames={frames}
        viewportId="myviewport"
        segmentationId={segmentationId}
        onImageChange={handleImageChange}
        onViewportReady={setViewport}
        initialImageIdIndex={initialImageIdIndex}
      />
      {/* Rendered from the start, before the pane is ready, so the image
          pane is laid out at its final width. */}
      {frames?.length > 1 && (
        <SliceBrowser
          viewport={viewport}
          frames={frames}
          showAutoMaskToggle={showAutoMaskToggle}
        />
      )}
    </div>
  );
}

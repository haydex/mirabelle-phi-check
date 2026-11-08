/**
 * The tomosynthesis viewer: the stack's main pane, plus a slab through the
 * slices, a montage of them, an overview of the whole stack and a second series
 * linked beside it, as chosen in the tools panel (TomoControls).
 *
 * The main pane is the source of truth. The montage and overview follow its
 * slice and window/level, and act on it through the same scroll() as the wheel,
 * so slice keys, cine and the PHI check's marks work as on the stack view.
 */
import React, { useCallback, useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { getRenderingEngine, RenderingEngine } from "@cornerstonejs/core";

import StackViewport from "@/components/StackViewport";
import ViewerResizer from "@/components/ViewerResizer";
import ViewportPlaceholder from "@/components/ViewportPlaceholder";
import { setOption } from "@/features/optionSlice";
import SliceBrowser from "@/features/stack-view/SliceBrowser";
import useRendererResize from "@/hooks/useRendererResize";
import { messages } from "@/lib/messages";

import LinkedSeriesPane from "./LinkedSeriesPane";
import SliceMontage from "./SliceMontage";
import TomoOverview from "./TomoOverview";
import { centerFrameOf, slabRange } from "./slabImages";
import {
  useActiveSlice,
  useDisplayMapping,
  useLinkedScroll,
  useSlabStack,
} from "./tomoHooks";
import { SLAB_MODE_LABELS, SlabMode, TomoLayout } from "./tomoOptions";

import "./TomoView.css";

const NO_SLAB_LABEL = "Tomo";

function mainPaneLabel(slabMode, { first, last }) {
  if (slabMode === SlabMode.OFF) return NO_SLAB_LABEL;
  return `${SLAB_MODE_LABELS[slabMode]} · slices ${first + 1}–${last + 1}`;
}

export default function TomoView({ frames, toolGroup, initialImageId }) {
  const dispatch = useDispatch();
  const { layout, slabMode, slabSlices, overview, montageTiles, linkedScroll } =
    useSelector((state) => state.options.tomo);
  const linkedIec = useSelector((state) => state.options.tomoLinkedIec);

  const [renderingEngine] = useState(
    () => getRenderingEngine("re1") ?? new RenderingEngine("re1"),
  );
  // Carries on from the slice the stack view was on. Only read at mount.
  const [initialIndex] = useState(() =>
    Math.max(frames.indexOf(initialImageId), 0),
  );
  const [viewport, setViewport] = useState(null);
  const [linkedViewport, setLinkedViewport] = useState(null);

  const activeIndex = useActiveSlice(viewport);
  const mapping = useDisplayMapping(viewport);
  const isLinkedLayout = layout === TomoLayout.LINKED;
  const isMontageLayout = layout === TomoLayout.MONTAGE;

  useRendererResize(renderingEngine);
  useSlabStack(viewport, frames, slabMode, slabSlices);
  useLinkedScroll(
    viewport,
    isLinkedLayout ? linkedViewport : null,
    linkedScroll,
  );

  // A layout change resizes the panes without resizing the window, and their
  // canvases only follow a window resize.
  const hasLinkedSeries = isLinkedLayout && Boolean(linkedViewport);
  useEffect(() => {
    window.dispatchEvent(new Event("resize"));
  }, [layout, overview, hasLinkedSeries]);

  // The details panel and the return to the stack view want the real slice.
  const handleImageChange = useCallback(
    (imageId) =>
      dispatch(
        setOption({ key: "currentImageId", value: centerFrameOf(imageId) }),
      ),
    [dispatch],
  );

  const slab =
    slabMode === SlabMode.OFF
      ? { first: activeIndex, last: activeIndex }
      : slabRange(activeIndex, slabSlices, frames.length);

  return (
    <div
      id="tomo-view"
      className={`viewer${isMontageLayout ? " is-montage" : ""}`}
    >
      <ViewerResizer />

      {overview && (
        <TomoOverview
          viewport={viewport}
          frames={frames}
          activeIndex={activeIndex}
          slab={slab}
          mapping={mapping}
        />
      )}

      <StackViewport
        onImageChange={handleImageChange}
        frames={frames}
        toolGroup={toolGroup}
        renderingEngine={renderingEngine}
        viewportId="tomo-main"
        label={mainPaneLabel(slabMode, slab)}
        initialImageIdIndex={initialIndex}
        onViewportReady={setViewport}
      />

      {isLinkedLayout &&
        (linkedIec ? (
          <LinkedSeriesPane
            key={linkedIec}
            iec={linkedIec}
            mainFrames={frames}
            toolGroup={toolGroup}
            renderingEngine={renderingEngine}
            slabMode={slabMode}
            slabSlices={slabSlices}
            onViewportReady={setLinkedViewport}
          />
        ) : (
          <div className="tomo-linked-placeholder">
            <ViewportPlaceholder message={messages.tomo.pickLinkedSeries} />
          </div>
        ))}

      {isMontageLayout ? (
        <SliceMontage
          viewport={viewport}
          frames={frames}
          activeIndex={activeIndex}
          tilesPerPage={montageTiles}
          mapping={mapping}
        />
      ) : (
        <SliceBrowser viewport={viewport} frames={frames} />
      )}
    </div>
  );
}

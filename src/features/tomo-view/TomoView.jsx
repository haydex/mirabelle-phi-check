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
import { cornerstone } from "@/engine/cornerstoneLink";

import StackViewport from "@/components/StackViewport";
import ViewerResizer from "@/components/ViewerResizer";
import ViewportPlaceholder from "@/components/ViewportPlaceholder";
import NativeStackViewport from "@/features/native-view/NativeStackViewport";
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

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded. Only used for an exam Cornerstone shows.
const { getRenderingEngine, RenderingEngine } = cornerstone;

// Cornerstone's rendering engine, for its panes. The Native renderer's panes
// need none.
const cornerstoneEngine = () =>
  getRenderingEngine("re1") ?? new RenderingEngine("re1");

const NO_SLAB_LABEL = "Tomo";

function mainPaneLabel(slabMode, { first, last }) {
  if (slabMode === SlabMode.OFF) return NO_SLAB_LABEL;
  return `${SLAB_MODE_LABELS[slabMode]} · slices ${first + 1}–${last + 1}`;
}

/**
 * @param {object} props
 * @param {string[]} props.frames The stack's images.
 * @param {object} [props.toolGroup] Cornerstone's tool group, for an exam it
 *   shows.
 * @param {string} [props.initialImageId] The slice to open on.
 * @param {boolean} [props.isNative] Whether the Native renderer loaded the
 *   exam, and so draws its panes.
 */
export default function TomoView({
  frames,
  toolGroup,
  initialImageId,
  isNative = false,
}) {
  const dispatch = useDispatch();
  const { layout, slabMode, slabSlices, overview, montageTiles, linkedScroll } =
    useSelector((state) => state.options.tomo);
  const linkedIec = useSelector((state) => state.options.tomoLinkedIec);

  const [renderingEngine] = useState(() =>
    isNative ? null : cornerstoneEngine(),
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

      {isNative ? (
        <NativeStackViewport
          onImageChange={handleImageChange}
          frames={frames}
          viewportId="tomo-main"
          label={mainPaneLabel(slabMode, slab)}
          initialImageIdIndex={initialIndex}
          onViewportReady={setViewport}
        />
      ) : (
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
      )}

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
            isNative={isNative}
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

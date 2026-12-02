/**
 * What the tomosynthesis viewer's parts need from its stack viewports.
 */

import { useEffect, useRef, useState } from "react";
import { imageLoader } from "@/engine";
import { Enums } from "@/engine/enums";

import { describeError } from "@/lib/describeError";

import { displayMapping } from "./grayscaleCanvas";
import { releaseSlabs, slabImageIds } from "./slabImages";
import { SlabMode } from "./tomoOptions";

// A slab has to be blended before it shows, so a slider drag only asks for the
// value it settles on.
const SLAB_CHANGE_DELAY_MS = 120;

/**
 * Show a slice, the same way the wheel and the scrollbar do.
 *
 * @param {object} viewport a stack viewport
 * @param {number} index
 */
export function showSlice(viewport, index) {
  viewport.scroll(index - viewport.getTargetImageIdIndex());
}

/**
 * The index of the slice on screen, whatever changed it.
 *
 * @param {?object} viewport a stack viewport
 * @returns {number}
 */
export function useActiveSlice(viewport) {
  const [activeIndex, setActiveIndex] = useState(0);
  useEffect(() => {
    if (!viewport) return undefined;
    const { element } = viewport;
    const { STACK_NEW_IMAGE } = Enums.Events;
    setActiveIndex(viewport.getCurrentImageIdIndex());
    const onNewImage = (event) => setActiveIndex(event.detail.imageIdIndex);
    element.addEventListener(STACK_NEW_IMAGE, onNewImage);
    return () => element.removeEventListener(STACK_NEW_IMAGE, onNewImage);
  }, [viewport]);
  return activeIndex;
}

function mappingKey({ voiRange, VOILUTFunction, invert }) {
  return [voiRange.lower, voiRange.upper, VOILUTFunction, invert].join("|");
}

/**
 * How a stack viewport turns pixel values into colours, as a displayMapping
 * that only changes when the viewport's window/level does.
 *
 * @param {?object} viewport a stack viewport
 * @returns {?object} null until the viewport has a window
 */
export function useDisplayMapping(viewport) {
  const [mapping, setMapping] = useState(null);
  useEffect(() => {
    if (!viewport) return undefined;
    const { element } = viewport;
    let lastKey = null;
    const update = () => {
      const properties = viewport.getProperties();
      if (!properties.voiRange) return;
      const key = mappingKey(properties);
      if (key === lastKey) return;
      lastKey = key;
      setMapping(displayMapping(properties));
    };
    update();
    // A new image sets its inversion after its window, so that's watched too.
    const { VOI_MODIFIED, IMAGE_RENDERED } = Enums.Events;
    element.addEventListener(VOI_MODIFIED, update);
    element.addEventListener(IMAGE_RENDERED, update);
    return () => {
      element.removeEventListener(VOI_MODIFIED, update);
      element.removeEventListener(IMAGE_RENDERED, update);
    };
  }, [viewport]);
  return mapping;
}

// Swap the stack on screen, staying on the same slice with the same window. Its
// zoom and pan carry over by themselves. setStack clears the pane, so the slab
// is blended first, or the pane would go black for as long as that takes.
async function showStack(viewport, imageIds, isStale) {
  await imageLoader.loadAndCacheImage(
    imageIds[viewport.getTargetImageIdIndex()],
  );
  if (isStale()) return;
  const { voiRange } = viewport.getProperties();
  await viewport.setStack(imageIds, viewport.getTargetImageIdIndex());
  if (isStale()) return;
  viewport.setProperties({ voiRange });
  viewport.render();
}

/**
 * Show a stack's slabs in its viewport, or its own frames when the mode is off.
 *
 * @param {?object} viewport a stack viewport showing `frames`
 * @param {string[]} [frames]
 * @param {string} slabMode a SlabMode
 * @param {number} slabSlices the slab's thickness, in slices
 */
export function useSlabStack(viewport, frames, slabMode, slabSlices) {
  useEffect(() => {
    if (!viewport || !frames) return undefined;
    const imageIds =
      slabMode === SlabMode.OFF
        ? frames
        : slabImageIds(frames, slabMode, slabSlices);
    // Already on screen, which includes the viewer's first setStack.
    if (viewport.getImageIds()[0] === imageIds[0]) return undefined;
    let stale = false;
    const timer = setTimeout(() => {
      showStack(viewport, imageIds, () => stale).catch((error) => {
        // Navigation can disable the viewport mid-swap; that's expected.
        if (!stale)
          console.warn(
            "[useSlabStack] couldn't show slabs",
            describeError(error),
          );
      });
    }, SLAB_CHANGE_DELAY_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [viewport, frames, slabMode, slabSlices]);

  useEffect(() => {
    if (!frames) return undefined;
    return () => releaseSlabs(frames);
  }, [frames]);
}

// Two stacks of different lengths line up by how far through they are. Thicker
// breasts have more slices, so equal slice numbers aren't equal depths.
function matchingSlice(index, fromTotal, toTotal) {
  if (fromTotal < 2) return 0;
  return Math.round((index / (fromTotal - 1)) * (toTotal - 1));
}

function moveToMatch(from, to, index) {
  const target = matchingSlice(
    index,
    from.getImageIds().length,
    to.getImageIds().length,
  );
  // A pane can be torn down a moment before its link is, and using it then throws.
  if (to.isDisabled) return;
  to.setImageIdIndex(target).catch((error) => {
    console.warn("[useLinkedScroll] couldn't follow", describeError(error));
  });
}

// STACK_VIEWPORT_SCROLL fires for scroll() but not setImageIdIndex(): the wheel,
// keys, scrollbar and cine all scroll, and following with setImageIdIndex keeps
// the two panes from answering each other forever.
function followScrolling(from, to) {
  const { STACK_VIEWPORT_SCROLL } = Enums.Events;
  const { element } = from;
  const onScroll = (event) =>
    moveToMatch(from, to, event.detail.newImageIdIndex);
  element.addEventListener(STACK_VIEWPORT_SCROLL, onScroll);
  return () => element.removeEventListener(STACK_VIEWPORT_SCROLL, onScroll);
}

/**
 * While `enabled`, scrolling either pane moves the other to the same depth. It
 * also lines the second pane up with the first when they're linked.
 *
 * @param {?object} first a stack viewport
 * @param {?object} second a stack viewport
 * @param {boolean} enabled
 */
export function useLinkedScroll(first, second, enabled) {
  useEffect(() => {
    if (!first || !second || !enabled) return undefined;
    moveToMatch(first, second, first.getTargetImageIdIndex());
    const stopFirst = followScrolling(first, second);
    const stopSecond = followScrolling(second, first);
    return () => {
      stopFirst();
      stopSecond();
    };
  }, [first, second, enabled]);
}

/**
 * An element's size in CSS pixels, kept up to date.
 *
 * @returns {[React.RefObject, ?{width: number, height: number}]}
 */
export function useElementSize() {
  const elementRef = useRef(null);
  const [size, setSize] = useState(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(elementRef.current);
    return () => observer.disconnect();
  }, []);
  return [elementRef, size];
}

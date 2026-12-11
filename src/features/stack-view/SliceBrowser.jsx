/**
 * The stack's slice browser: a column beside the image with a cine player
 * (Play/Pause and a speed) on top and a thumbnail of every slice below it.
 * Clicking a thumbnail shows that slice. The slice on screen is highlighted
 * and kept in view, so the column follows the wheel, the keys and cine alike.
 * Dragging the strip on its left edge resizes the column. A PHI? toggle, as in
 * the IEC Explorer, narrows the list to the slices with possible PHI. It's there
 * whenever the exam has a PHI check, greyed out while no slice is flagged, and
 * the review page puts the Auto PHI masks switch beside it.
 */
import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useDispatch, useSelector } from "react-redux";
import { imageLoader, metaData } from "@/engine";
import { Enums } from "@/engine/enums";

import MaterialIcon from "@/components/MaterialIcon";
import AutoMaskToggle from "@/features/auto-mask/AutoMaskToggle";
import { BOX_KIND } from "@/features/auto-mask/autoMaskBoxes";
import { FULL_FILL_ALPHA } from "@/features/auto-mask/maskBoxControls";
import { setOption } from "@/features/optionSlice";
import { usePhiSnapshot } from "@/features/phi";
import { shownFindings } from "@/features/phi/phiMarkGeometry";
import { checkStage, isCheckRunning } from "@/features/phi/phiStatus";
import { describeError } from "@/lib/describeError";
import { messages } from "@/lib/messages";
import { renderImageToCanvas } from "@/lib/renderImageToCanvas";
import { isBoolean, isOneOf, useSavedChoice } from "@/lib/savedChoice";
import { playStackClip } from "@/lib/stackClip";

import "./SliceBrowser.css";

// Cine speeds offered, in frames per second. Slow by default: the point is to
// look at each slice.
const CINE_SPEEDS = [2, 5, 10, 15, 20];
const DEFAULT_CINE_SPEED = 5;

// A thumbnail is drawn while it's within a screen of the column's visible part
// (the list's own height, or width in the filmstrip), and lets its picture go
// beyond that. So a stack of hundreds of slices holds a few screens of pictures,
// not one for every slice the curator has scrolled past.
const NEAR_MARGIN = "100%";

// The thumbnails are measured again once the column has stopped changing size
// for this long, not on every step of a drag: each new measure re-renders every
// thumbnail in the list.
const LAYOUT_SETTLE_MS = 150;

// Thumbnail renders waiting for their turn. They run one at a time for the
// whole column, nearest the visible part of the list first: two overlapping
// renders of one slice never finish (renderThumbnail), a fast scroll through a
// long stack would otherwise start a GPU render for every slice it passed, and
// after a jump the slices on screen come before the ones beside them.
const waitingRenders = new Set();
let isRendering = false;

// Range of thumbnail height/width ratios, so an unusually tall or wide image
// still gets a usable thumbnail.
const MIN_ASPECT = 0.5;
const MAX_ASPECT = 1.6;

// The PHI marks' colours, as phiMarks.css and autoMask.css have them: a canvas
// can't read their custom properties.
const PHI_TONE_COLORS = {
  likely: "#fb7185",
  possible: "#fdba74",
  note: "#7dd3fc",
  added: "#4ade80",
};

// What each slice's thumbnail marks, the same as its pane: the flagged text, or
// in the auto-mask mode the mask boxes, as boxes in the slice's own pixels. What
// the curator ruled out isn't marked.
function marksBySlice(snapshot) {
  const bySlice = new Map();
  for (const shown of shownFindings(snapshot)) {
    shown.sliceBoxes?.forEach((box, slice) => {
      if (!bySlice.has(slice)) bySlice.set(slice, []);
      bySlice.get(slice).push({
        box,
        severity: shown.severity,
        ownColor: shown.color,
        fillAlpha: shown.isMaskBox ? shown.fillOpacity * FULL_FILL_ALPHA : 0,
      });
    });
  }
  return bySlice;
}

// The slices the PHI? filter lists. As in the IEC Explorer, a marker or caption
// (a "note") doesn't count. A box the curator drew does: they saw PHI there.
function slicesToCheck(sliceFlags, maskBoxes) {
  const slices = new Set();
  sliceFlags.forEach((severity, slice) => {
    if (severity !== "note") slices.add(slice);
  });
  for (const box of maskBoxes ?? []) {
    if (box.kind === BOX_KIND.ADDED && !box.removed) {
      box.sliceIndices?.forEach((slice) => slices.add(slice));
    }
  }
  return slices;
}

// The filter's tooltip: what it lists, and how far a running check has got.
function filterTitle(count, snapshot) {
  const { thumbnail } = messages.phi;
  const title = count > 0 ? thumbnail.filter(count) : thumbnail.filterNone;
  return isCheckRunning(snapshot) ? `${title}\n${checkStage(snapshot)}` : title;
}

export default function SliceBrowser({
  viewport,
  frames,
  showAutoMaskToggle = false,
}) {
  const browserRef = useRef(null);
  const listRef = useRef(null);
  // Column edge relative to the pointer, so it doesn't jump on the first move.
  const grabOffsetRef = useRef(0);
  const dispatch = useDispatch();
  // Stored, as this component is remounted for every exam.
  const width = useSelector((state) => state.options.sliceBrowserWidth);
  const [activeIndex, setActiveIndex] = useState(0);
  const activeIndexRef = useRef(activeIndex);
  const [thumbnailLayout, setThumbnailLayout] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [framesPerSecond, setFramesPerSecond] = useSavedChoice(
    "mirabelle.sliceBrowser.cineSpeed",
    DEFAULT_CINE_SPEED,
    isOneOf(CINE_SPEEDS),
  );
  // Whether the list shows only the slices with possible PHI.
  const [phiOnly, setPhiOnly] = useSavedChoice(
    "mirabelle.sliceBrowser.phiOnly",
    false,
    isBoolean,
  );
  const snapshot = usePhiSnapshot();
  const { sliceFlags, sliceOfImage, marksVisible, maskBoxes } = snapshot;
  const boxesBySlice = useMemo(() => marksBySlice(snapshot), [snapshot]);
  const phiSlices = useMemo(
    () => slicesToCheck(sliceFlags, maskBoxes),
    [sliceFlags, maskBoxes],
  );
  const phiSliceCount = useMemo(
    () =>
      frames.filter((imageId) => phiSlices.has(sliceOfImage.get(imageId)))
        .length,
    [frames, phiSlices, sliceOfImage],
  );

  // When the last one is ruled out the button greys out, so the filter comes
  // off rather than leave an empty list. The saved choice stays: the next
  // exam with flagged slices filters again.
  const filtersPhi = phiOnly && phiSliceCount > 0;

  // Follow the slice on screen, whatever changed it.
  useEffect(() => {
    if (!viewport) return;
    setActiveIndex(viewport.getCurrentImageIdIndex());
    const onNewImage = (event) => setActiveIndex(event.detail.imageIdIndex);
    const { STACK_NEW_IMAGE } = Enums.Events;
    viewport.element.addEventListener(STACK_NEW_IMAGE, onNewImage);
    return () =>
      viewport.element.removeEventListener(STACK_NEW_IMAGE, onNewImage);
  }, [viewport]);

  useEffect(() => {
    activeIndexRef.current = activeIndex;
    const list = listRef.current;
    keepInView(list, list?.children[activeIndex]);
  }, [activeIndex, filtersPhi]);

  // Orientation changes switch between a side column and a bottom filmstrip.
  // Keep the selected slice visible and, once the size settles, redraw canvases
  // for their new shape.
  useEffect(() => {
    const list = listRef.current;
    let settleTimer;
    const measureThumbnails = () => {
      // One the filter hasn't hidden: a hidden one measures nothing.
      const thumbnail = list.querySelector(".slice-thumbnail:not([hidden])");
      if (thumbnail) {
        setThumbnailLayout(
          `${thumbnail.clientWidth}x${thumbnail.clientHeight}`,
        );
      }
    };
    const onResize = () => {
      keepInView(list, list.children[activeIndexRef.current]);
      clearTimeout(settleTimer);
      settleTimer = setTimeout(measureThumbnails, LAYOUT_SETTLE_MS);
    };
    const observer = new ResizeObserver(onResize);
    observer.observe(list);
    keepInView(list, list.children[activeIndexRef.current]);
    measureThumbnails();
    return () => {
      observer.disconnect();
      clearTimeout(settleTimer);
    };
  }, [viewport]);

  // Play while isPlaying, restarting at a new speed. Stopped on pause and on
  // unmount.
  useEffect(() => {
    if (!viewport || !isPlaying) return;
    return playStackClip(viewport, framesPerSecond);
  }, [viewport, isPlaying, framesPerSecond]);

  // Same path as the wheel and the scrollbar.
  const showSlice = useCallback(
    (index) => viewport?.scroll(index - viewport.getTargetImageIdIndex()),
    [viewport],
  );

  const handleSpeedChange = (event) => {
    setFramesPerSecond(Number(event.target.value));
    // A focused select takes the arrow keys, which then change the speed
    // instead of stepping through the slices.
    event.target.blur();
  };

  const handleResizeStart = (event) => {
    const { left } = browserRef.current.getBoundingClientRect();
    grabOffsetRef.current = left - event.clientX;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  // Mid-drag the width goes straight on the element: storing it on every move
  // would re-render every thumbnail. The stylesheet sets the limits, but two
  // widths have to be stopped here: a negative one is ignored rather than
  // limited, and a very wide one makes the layout around it grow, and the 50%
  // limit with it.
  const handleResizeMove = (event) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const browser = browserRef.current;
    const { right } = browser.getBoundingClientRect();
    const wanted = right - event.clientX - grabOffsetRef.current;
    const widest = browser.parentElement.clientWidth / 2;
    browser.style.width = `${Math.min(Math.max(wanted, 0), widest)}px`;
    // The thumbnails change height with the column.
    keepInView(listRef.current, listRef.current.children[activeIndex]);
    // The image pane takes the width left over, so its canvas has to follow.
    window.dispatchEvent(new Event("resize"));
  };

  const handleResizeEnd = () => {
    dispatch(
      setOption({
        key: "sliceBrowserWidth",
        value: browserRef.current.offsetWidth,
      }),
    );
  };

  return (
    <div
      ref={browserRef}
      className="slice-browser"
      style={{ width }}
      data-curator-target="slices"
    >
      <div
        className="slice-browser-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize slice browser"
        title="Drag to resize"
        onPointerDown={handleResizeStart}
        onPointerMove={handleResizeMove}
        onLostPointerCapture={handleResizeEnd}
      />
      <div className="slice-browser-cine">
        <button
          type="button"
          className={`slice-browser-play ${isPlaying ? "is-active" : ""}`}
          disabled={!viewport}
          onClick={() => setIsPlaying((playing) => !playing)}
          title={isPlaying ? "Pause" : "Play"}
          aria-label={isPlaying ? "Pause" : "Play"}
          aria-pressed={isPlaying}
        >
          <MaterialIcon icon={isPlaying ? "pause" : "play_arrow"} />
        </button>
        <select
          className="slice-browser-speed"
          value={framesPerSecond}
          onChange={handleSpeedChange}
          title="Cine speed"
          aria-label="Cine speed"
        >
          {CINE_SPEEDS.map((speed) => (
            <option key={speed} value={speed}>
              {speed} fps
            </option>
          ))}
        </select>
      </div>
      {snapshot.active && (
        <div
          className="slice-browser-phi"
          role="group"
          aria-label={messages.phi.thumbnail.tools}
        >
          <button
            type="button"
            className={`slice-browser-phi-filter${filtersPhi ? " is-active" : ""}`}
            aria-pressed={filtersPhi}
            disabled={phiSliceCount === 0}
            title={filterTitle(phiSliceCount, snapshot)}
            onClick={() => setPhiOnly((on) => !on)}
          >
            <MaterialIcon icon="priority_high" />
            PHI? {phiSliceCount}
            {isCheckRunning(snapshot) ? "…" : ""}
          </button>
          {showAutoMaskToggle && <AutoMaskToggle preview />}
        </div>
      )}
      <div
        ref={listRef}
        className="slice-browser-list"
        style={{ "--thumbnail-aspect": thumbnailAspect(viewport) }}
      >
        {/* Listed once the first slice is up: its size sets the thumbnails'
            shape, and they're drawn at the size they're laid out at. */}
        {viewport &&
          frames.map((imageId, index) => (
            <SliceThumbnail
              key={imageId}
              imageId={imageId}
              index={index}
              active={index === activeIndex}
              listRef={listRef}
              columnWidth={`${width}:${thumbnailLayout}`}
              onSelect={showSlice}
              hidden={filtersPhi && !phiSlices.has(sliceOfImage.get(imageId))}
              phiFlag={
                marksVisible
                  ? sliceFlags.get(sliceOfImage.get(imageId))
                  : undefined
              }
              phiBoxes={
                marksVisible
                  ? boxesBySlice.get(sliceOfImage.get(imageId))
                  : undefined
              }
            />
          ))}
      </div>
    </div>
  );
}

// One slice's thumbnail, drawn while it's near the visible part of the list
// (NEAR_MARGIN) and emptied once it's further away, and redrawn after the
// column settles at a new width. A thumbnail the filter hides is far away too.
const SliceThumbnail = memo(function SliceThumbnail({
  imageId,
  index,
  active,
  listRef,
  columnWidth,
  onSelect,
  hidden,
  phiFlag,
  phiBoxes,
}) {
  const buttonRef = useRef(null);
  const canvasRef = useRef(null);
  const nearRef = useRef(false);
  // The slice as drawn, kept so the boxes can be painted again without
  // rendering it again. Null while it isn't drawn.
  const pictureRef = useRef(null);
  const boxesRef = useRef(phiBoxes);
  boxesRef.current = phiBoxes;

  const drawIfNear = useCallback(async () => {
    const canvas = canvasRef.current;
    const picture = await drawThumbnail(canvas, imageId, {
      isWanted: () => nearRef.current,
      distance: () => distanceFromView(listRef.current, buttonRef.current),
    });
    // It may have moved away while it was drawn.
    if (!picture || !nearRef.current) return;
    pictureRef.current = picture;
    paintThumbnail(canvas, picture, boxesRef.current);
  }, [imageId, listRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const observer = new IntersectionObserver(
      (entries) => {
        nearRef.current = entries[entries.length - 1].isIntersecting;
        if (nearRef.current) {
          drawIfNear();
        } else {
          pictureRef.current = null;
          emptyCanvas(canvas);
        }
      },
      { root: listRef.current, rootMargin: NEAR_MARGIN },
    );
    observer.observe(buttonRef.current);
    return () => {
      nearRef.current = false;
      observer.disconnect();
    };
  }, [listRef, drawIfNear]);

  // A wider column needs more pixels. Far thumbnails are drawn at the new size
  // when they come near.
  useEffect(() => {
    if (nearRef.current) drawIfNear();
  }, [columnWidth, drawIfNear]);

  // The scan's results come in after the slice is drawn, and the curator's
  // decisions change them.
  useEffect(() => {
    if (pictureRef.current) {
      paintThumbnail(canvasRef.current, pictureRef.current, phiBoxes);
    }
  }, [phiBoxes]);

  return (
    <button
      ref={buttonRef}
      type="button"
      className={`slice-thumbnail ${active ? "is-active" : ""}${phiFlag ? ` has-phi phi-tone-${phiFlag}` : ""}`}
      hidden={hidden}
      onClick={() => onSelect(index)}
      title={
        phiFlag
          ? `Slice ${index + 1}. ${messages.phi.thumbnail.flagged}`
          : `Slice ${index + 1}`
      }
      aria-label={
        phiFlag
          ? `Slice ${index + 1}. ${messages.phi.thumbnail.flagged}`
          : `Slice ${index + 1}`
      }
      aria-current={active}
    >
      {/* Empty until drawn: drawThumbnail compares against these. */}
      <canvas ref={canvasRef} width={0} height={0} />
      <span className="slice-thumbnail-number">{index + 1}</span>
      {phiFlag && (
        <span className="slice-thumbnail-phi" aria-hidden="true">
          <MaterialIcon icon="priority_high" />
        </span>
      )}
    </button>
  );
});

// Draw `imageId` for paintThumbnail once its file is in and its turn comes
// (waitingRenders), if `isWanted()` still says so then. `distance()` places it
// in the queue. Null when there's nothing to paint.
async function drawThumbnail(canvas, imageId, { isWanted, distance }) {
  // The file is waited for outside the queue, so a slice still downloading
  // doesn't hold up the ones already in. It goes through the image cache, so a
  // frame the stack already loaded (or is loading) isn't fetched again.
  try {
    await imageLoader.loadAndCacheImage(imageId);
  } catch (error) {
    console.warn(
      "[SliceBrowser] couldn't load thumbnail",
      describeError(error),
    );
    return null;
  }
  return new Promise((resolve, reject) => {
    waitingRenders.add({
      canvas,
      imageId,
      isWanted,
      distance,
      resolve,
      reject,
    });
    renderNext();
  });
}

// Start the waiting render nearest the visible part of the list, unless one is
// running. Renders no longer wanted are dropped (null).
async function renderNext() {
  if (isRendering) return;
  let next = null;
  let nearest = Infinity;
  for (const waiting of waitingRenders) {
    if (!waiting.isWanted()) {
      waitingRenders.delete(waiting);
      waiting.resolve(null);
    } else if (waiting.distance() < nearest) {
      nearest = waiting.distance();
      next = waiting;
    }
  }
  if (!next) return;
  waitingRenders.delete(next);
  isRendering = true;
  try {
    next.resolve(await renderThumbnail(next.canvas, next.imageId));
  } catch (error) {
    next.reject(error);
  } finally {
    isRendering = false;
    renderNext();
  }
}

// How far `item` is from the visible part of `list`, in px: 0 when on screen.
function distanceFromView(list, item) {
  const view = list.getBoundingClientRect();
  const rect = item.getBoundingClientRect();
  const below = rect.top - view.bottom;
  const above = view.top - rect.bottom;
  const after = rect.left - view.right;
  const before = view.left - rect.right;
  return Math.max(below, above, 0) + Math.max(after, before, 0);
}

// Render `imageId` off screen at the canvas's laid-out size, with the image's
// own window/level. A canvas with enough pixels already is left alone (null):
// a narrower column only scales it down.
async function renderThumbnail(canvas, imageId) {
  const { width, height } = canvas.getBoundingClientRect();
  const pixelWidth = Math.round(width * devicePixelRatio);
  const pixelHeight = Math.round(height * devicePixelRatio);
  if (pixelWidth < 1 || pixelHeight < 1) return null;
  const sameAspect =
    Math.abs(canvas.width / canvas.height - pixelWidth / pixelHeight) < 0.01;
  if (canvas.width >= pixelWidth && sameAspect) return null;

  // Drawn off screen, so the thumbnail keeps its picture until the new one is
  // ready instead of flashing black.
  const drawing = document.createElement("canvas");
  drawing.width = pixelWidth;
  drawing.height = pixelHeight;
  let picture = null;
  try {
    await renderImageToCanvas(drawing, imageId);
    const { rows, columns } = metaData.get("imagePixelModule", imageId) ?? {};
    picture = { drawing, rows, columns };
  } catch (error) {
    console.warn(
      "[SliceBrowser] couldn't draw thumbnail",
      describeError(error),
    );
  }

  // renderToCanvasGPU keys a temporary viewport on the image id and removes it
  // in a timeout. A second draw of this slice before then would join the dying
  // viewport and never finish, so the next draw waits for that timeout to pass.
  await new Promise((resolve) => setTimeout(resolve));
  return picture;
}

// Let go of a far thumbnail's pixels. Its laid-out size stays (the stylesheet
// sets it), so the list doesn't move.
function emptyCanvas(canvas) {
  canvas.width = 0;
  canvas.height = 0;
}

// The slice as drawn, and a box round each piece of its flagged text, filled
// when it's a mask box. The slice fills the canvas as far as its shape allows,
// centred, as it was drawn.
function paintThumbnail(canvas, { drawing, rows, columns }, boxes) {
  if (canvas.width !== drawing.width || canvas.height !== drawing.height) {
    canvas.width = drawing.width;
    canvas.height = drawing.height;
  }
  const context = canvas.getContext("2d");
  context.drawImage(drawing, 0, 0);
  if (!boxes?.length || !rows || !columns) return;
  const scale = Math.min(canvas.width / columns, canvas.height / rows);
  const left = (canvas.width - columns * scale) / 2;
  const top = (canvas.height - rows * scale) / 2;
  const line = Math.max(1.5, 1.5 * devicePixelRatio);
  context.lineWidth = line;
  for (const { box, severity, ownColor, fillAlpha } of boxes) {
    const color =
      ownColor ?? PHI_TONE_COLORS[severity] ?? PHI_TONE_COLORS.possible;
    const outline = [
      left + box.x * scale - line,
      top + box.y * scale - line,
      box.width * scale + 2 * line,
      box.height * scale + 2 * line,
    ];
    if (fillAlpha > 0) {
      context.globalAlpha = fillAlpha;
      context.fillStyle = color;
      context.fillRect(...outline);
      context.globalAlpha = 1;
    }
    context.strokeStyle = color;
    context.strokeRect(...outline);
  }
}

// Height/width of the thumbnails, from the slice on screen (a stack's slices
// share a size).
function thumbnailAspect(viewport) {
  const image = viewport?.getCornerstoneImage();
  if (!image?.rows || !image?.columns) return 1;
  const aspect = image.rows / image.columns;
  return Math.min(Math.max(aspect, MIN_ASPECT), MAX_ASPECT);
}

// Scroll `list` just enough to show `item`. scrollIntoView would also scroll
// the overflow-hidden layout around the viewer.
function keepInView(list, item) {
  // A slice the filter has hidden has no place in the list to scroll to.
  if (!list || !item || item.hidden) return;
  const top = item.offsetTop;
  const bottom = top + item.offsetHeight;
  if (top < list.scrollTop) {
    list.scrollTop = top;
  } else if (bottom > list.scrollTop + list.clientHeight) {
    list.scrollTop = bottom - list.clientHeight;
  }
  // On portrait phones and smaller tablets the list runs below the image.
  // Keep cine, wheel and keyboard navigation in view in that direction too.
  const left = item.offsetLeft;
  const right = left + item.offsetWidth;
  if (left < list.scrollLeft) {
    list.scrollLeft = left;
  } else if (right > list.scrollLeft + list.clientWidth) {
    list.scrollLeft = right - list.clientWidth;
  }
}

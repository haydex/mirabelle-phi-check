/**
 * A column of slice thumbnails that opens beside a pane's slice scrollbar
 * while the pointer rests on it. Every slice of the pane is listed; moving
 * along the scrollbar scrolls the column to the slice under the pointer, the
 * wheel scrolls it freely, and clicking a thumbnail shows that slice.
 *
 * Only the rows near the visible part of the column exist in the DOM (a deep
 * stack has hundreds of slices), and they're drawn one at a time, nearest the
 * middle first. Thumbnails are drawn on the CPU from pixels already loaded:
 * a stack's image (loaded through the cache, like the slice browser) or the
 * pane's volume, cut in the pane's own orientation, with the pane's window
 * and level, so a thumbnail looks like the slice it opens. An oblique volume
 * pane is cut along the volume axis nearest its view.
 *
 * The handle on the column's left edge drags its width; the width is kept in
 * localStorage for every pane and the next visit.
 */

import { imageLoader } from "@/engine";
import { Enums } from "@/engine/enums";

import { describeError } from "@/lib/describeError";

const STRIP_CLASS = "viewport-slice-strip";
const OPEN_DELAY_MS = 180;
const CLOSE_DELAY_MS = 260;
// Rows kept in the DOM above and below the visible ones.
const OVERSCAN_ROWS = 3;
// Thumbnail pixels across, at least; wider columns draw finer, up to the max.
const DRAW_WIDTH = 128;
const MAX_DRAW_WIDTH = 384;
// The column's width range when dragged, in px and as a share of the pane.
const MIN_STRIP_WIDTH_PX = 64;
const MAX_STRIP_SHARE = 0.7;
const WIDTH_STORAGE_KEY = "mirabelle.sliceStripWidth";
// Range of height/width ratios, so an odd image still gets a usable row.
const MIN_ASPECT = 0.5;
const MAX_ASPECT = 2;
// Must match the stylesheet: the column's side padding and the row gap.
const ROW_INSET_PX = 12;
const ROW_GAP_PX = 6;

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function subtract(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function isStackViewport(viewport) {
  return viewport.type === Enums.ViewportType.STACK;
}

function sliceCount(viewport) {
  return viewport.getNumberOfSlices?.() ?? 0;
}

// The slice the pane shows or is on its way to.
function currentSlice(viewport) {
  return viewport.getTargetImageIdIndex?.() ?? viewport.getSliceIndex?.() ?? 0;
}

// Window/level as a value → 0..255 gray mapping.
function grayMapping(viewport) {
  const { voiRange, invert } = viewport.getProperties?.() ?? {};
  if (!voiRange || !(voiRange.upper > voiRange.lower)) {
    return null;
  }
  const { lower, upper } = voiRange;
  const scale = 255 / (upper - lower);
  return (value) => {
    const gray = clamp((value - lower) * scale, 0, 255);
    return invert ? 255 - gray : gray;
  };
}

// --- Volume panes -----------------------------------------------------------

// The world direction one step along each index axis of the volume.
function indexAxesInWorld(imageData) {
  const origin = imageData.indexToWorld([0, 0, 0]);
  return [
    subtract(imageData.indexToWorld([1, 0, 0]), origin),
    subtract(imageData.indexToWorld([0, 1, 0]), origin),
    subtract(imageData.indexToWorld([0, 0, 1]), origin),
  ];
}

// The index axis most nearly along `vector`, and which way it runs.
function nearestAxis(axes, vector, exclude = []) {
  let best = null;
  axes.forEach((axis, index) => {
    if (exclude.includes(index)) return;
    const along = dot(axis, vector) / Math.hypot(...axis);
    if (!best || Math.abs(along) > Math.abs(best.along)) {
      best = { index, along };
    }
  });
  return { axis: best.index, sign: Math.sign(best.along) || 1 };
}

/**
 * How the pane's slices map onto the volume's voxels, read once when the
 * column opens. Cornerstone numbers a volume pane's slices along
 * +viewPlaneNormal, so the voxel for slice `n` is counted from the one under
 * the focal point, which is the slice on screen.
 */
function volumeLayout(viewport) {
  const data = viewport.getImageData?.();
  if (!data?.imageData || !data.voxelManager) {
    return null;
  }
  const { viewPlaneNormal, viewUp, focalPoint } = viewport.getCamera();
  const axes = indexAxesInWorld(data.imageData);
  const depth = nearestAxis(axes, viewPlaneNormal);
  const across = nearestAxis(axes, cross(viewUp, viewPlaneNormal), [
    depth.axis,
  ]);
  const down = nearestAxis(
    axes,
    [-viewUp[0], -viewUp[1], -viewUp[2]],
    [depth.axis, across.axis],
  );
  const focalIndex = data.imageData.worldToIndex(focalPoint);
  const { dimensions, spacing } = data;
  const widthMm = dimensions[across.axis] * spacing[across.axis];
  const heightMm = dimensions[down.axis] * spacing[down.axis];
  return {
    data,
    depth,
    across,
    down,
    focalVoxel: Math.round(focalIndex[depth.axis]),
    focalSlice: viewport.getSliceIndex(),
    aspect: clamp(heightMm / widthMm, MIN_ASPECT, MAX_ASPECT),
  };
}

function voxelForSlice(layout, slice) {
  const { depth, focalVoxel, focalSlice, data } = layout;
  const voxel = focalVoxel + depth.sign * (slice - focalSlice);
  return clamp(voxel, 0, data.dimensions[depth.axis] - 1);
}

// The voxel index along `axis` at fraction `t` (0..1) of the way across.
function voxelAlong({ axis, sign }, dimensions, t) {
  const count = dimensions[axis];
  const step = clamp(Math.floor(t * count), 0, count - 1);
  return sign > 0 ? step : count - 1 - step;
}

function drawVolumeSlice(layout, slice, width, height, toGray) {
  const { data, depth, across, down } = layout;
  const { dimensions, voxelManager } = data;
  const ijk = [0, 0, 0];
  ijk[depth.axis] = voxelForSlice(layout, slice);
  const gray = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y += 1) {
    ijk[down.axis] = voxelAlong(down, dimensions, (y + 0.5) / height);
    for (let x = 0; x < width; x += 1) {
      ijk[across.axis] = voxelAlong(across, dimensions, (x + 0.5) / width);
      const value = voxelManager.getAtIJK(ijk[0], ijk[1], ijk[2]);
      gray[y * width + x] = toGray(Array.isArray(value) ? value[0] : value);
    }
  }
  return gray;
}

// --- Stack panes ------------------------------------------------------------

function stackAspect(viewport) {
  const data = viewport.getImageData?.();
  if (!data?.dimensions) {
    return 1;
  }
  const [columns, rows] = data.dimensions;
  const [columnSpacing, rowSpacing] = data.spacing ?? [1, 1];
  return clamp(
    (rows * rowSpacing) / (columns * columnSpacing),
    MIN_ASPECT,
    MAX_ASPECT,
  );
}

async function drawStackSlice(viewport, slice, width, height, toGray) {
  const imageId = viewport.getImageIds()[slice];
  const image = await imageLoader.loadAndCacheImage(imageId);
  const pixels = image.getPixelData();
  const { rows, columns } = image;
  const samples = Math.max(1, Math.round(pixels.length / (rows * columns)));
  // Pixels the loader didn't rescale are still stored values; the window is in
  // modality units.
  const rescaled = image.preScale?.scaled !== false;
  const slope = rescaled ? 1 : (image.slope ?? 1);
  const intercept = rescaled ? 0 : (image.intercept ?? 0);
  const gray = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y += 1) {
    const row = clamp(Math.floor(((y + 0.5) / height) * rows), 0, rows - 1);
    for (let x = 0; x < width; x += 1) {
      const column = clamp(
        Math.floor(((x + 0.5) / width) * columns),
        0,
        columns - 1,
      );
      const at = (row * columns + column) * samples;
      // A color image is shown by its brightness, on the image's own range.
      const value =
        samples >= 3
          ? (pixels[at] + pixels[at + 1] + pixels[at + 2]) / 3
          : pixels[at] * slope + intercept;
      gray[y * width + x] = samples >= 3 ? value : toGray(value);
    }
  }
  return gray;
}

function paintGray(canvas, gray, width, height) {
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const picture = context.createImageData(width, height);
  for (let i = 0; i < gray.length; i += 1) {
    const at = i * 4;
    picture.data[at] = gray[i];
    picture.data[at + 1] = gray[i];
    picture.data[at + 2] = gray[i];
    picture.data[at + 3] = 255;
  }
  context.putImageData(picture, 0, 0);
}

// --- Saved width ------------------------------------------------------------

function loadStripWidth() {
  try {
    const saved = Number(localStorage.getItem(WIDTH_STORAGE_KEY));
    return saved > 0 ? saved : null;
  } catch (error) {
    console.warn("[SliceHoverStrip] couldn't read width", describeError(error));
    return null;
  }
}

function saveStripWidth(width) {
  try {
    localStorage.setItem(WIDTH_STORAGE_KEY, String(Math.round(width)));
  } catch (error) {
    console.warn("[SliceHoverStrip] couldn't save width", describeError(error));
  }
}

// Pixels to draw a thumbnail shown `shownWidth` CSS px across.
function drawWidthFor(shownWidth) {
  const wanted = Math.round(shownWidth * (window.devicePixelRatio || 1));
  return clamp(wanted, DRAW_WIDTH, MAX_DRAW_WIDTH);
}

// --- The column ---------------------------------------------------------------

function createRow(slice, onPick) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = `${STRIP_CLASS}-row`;
  row.dataset.slice = String(slice);
  row.setAttribute("aria-label", `Show slice ${slice + 1}`);
  const canvas = document.createElement("canvas");
  const number = document.createElement("span");
  number.className = `${STRIP_CLASS}-number`;
  number.textContent = String(slice + 1);
  row.append(canvas, number);
  row.addEventListener("click", () => onPick(slice));
  return row;
}

/**
 * Attach the thumbnail column to a scrollbar `track` inside the pane's
 * `element`. `isScrubbing` says whether the track is being dragged, when the
 * column stays shut. Returns a detach function.
 */
export function attachSliceHoverStrip(viewport, element, track, isScrubbing) {
  const strip = document.createElement("div");
  strip.className = STRIP_CLASS;
  strip.hidden = true;
  strip.setAttribute("role", "listbox");
  strip.setAttribute("aria-label", "Slices");
  const spacer = document.createElement("div");
  spacer.className = `${STRIP_CLASS}-spacer`;
  strip.appendChild(spacer);
  element.appendChild(strip);
  // A sibling, not a child: the column scrolls, the handle mustn't.
  const handle = document.createElement("div");
  handle.className = `${STRIP_CLASS}-handle`;
  handle.hidden = true;
  handle.setAttribute("role", "separator");
  handle.setAttribute("aria-orientation", "vertical");
  handle.setAttribute("aria-label", "Resize slice thumbnails");
  handle.title = "Drag to resize";
  element.appendChild(handle);

  let openTimer = null;
  let closeTimer = null;
  let session = null;
  let resizing = null;

  const rowHeight = () => session?.rowHeight ?? 1;

  const markRows = () => {
    if (!session) return;
    const current = currentSlice(viewport);
    for (const [slice, row] of session.rows) {
      row.classList.toggle("is-current", slice === current);
      row.classList.toggle("is-pointed", slice === session.pointed);
    }
  };

  // Draw the waiting rows one at a time, the one nearest the middle first.
  const drawNext = async () => {
    if (!session || session.drawing) return;
    const middle = (strip.scrollTop + strip.clientHeight / 2) / rowHeight();
    const waiting = [...session.rows.keys()]
      .filter((slice) => !session.drawn.has(slice))
      .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    if (waiting.length === 0) return;
    const slice = waiting[0];
    const own = session;
    own.drawing = true;
    try {
      const { width, height } = own;
      const gray = await own.draw(slice, width, height);
      // Dropped if the column closed or its draw size changed meanwhile.
      if (session !== own || own.width !== width) return;
      own.drawn.set(slice, gray);
      const canvas = own.rows.get(slice)?.querySelector("canvas");
      if (canvas) paintGray(canvas, gray, own.width, own.height);
    } catch (error) {
      console.warn(
        "[SliceHoverStrip] couldn't draw slice",
        describeError(error),
      );
      own.drawn.set(slice, null);
    } finally {
      own.drawing = false;
    }
    // Yield between thumbnails so scrolling stays smooth.
    requestAnimationFrame(drawNext);
  };

  // Keep only the rows near the visible part of the column.
  const layoutRows = () => {
    if (!session) return;
    const height = rowHeight();
    const first = Math.max(
      0,
      Math.floor(strip.scrollTop / height) - OVERSCAN_ROWS,
    );
    const last = Math.min(
      session.total - 1,
      Math.ceil((strip.scrollTop + strip.clientHeight) / height) +
        OVERSCAN_ROWS,
    );
    for (const [slice, row] of session.rows) {
      if (slice < first || slice > last) {
        row.remove();
        session.rows.delete(slice);
      }
    }
    for (let slice = first; slice <= last; slice += 1) {
      if (session.rows.has(slice)) continue;
      const row = createRow(slice, pickSlice);
      row.style.top = `${slice * height}px`;
      const gray = session.drawn.get(slice);
      if (gray) {
        paintGray(
          row.querySelector("canvas"),
          gray,
          session.width,
          session.height,
        );
      }
      session.rows.set(slice, row);
      strip.appendChild(row);
    }
    markRows();
    drawNext();
  };

  const centerOn = (slice) => {
    const height = rowHeight();
    strip.scrollTop = slice * height + height / 2 - strip.clientHeight / 2;
    layoutRows();
  };

  const pickSlice = (slice) => {
    const delta = slice - currentSlice(viewport);
    if (delta !== 0) viewport.scroll(delta);
  };

  const startSession = () => {
    const total = sliceCount(viewport);
    if (total < 2) return null;
    const stack = isStackViewport(viewport);
    const layout = stack ? null : volumeLayout(viewport);
    if (!stack && !layout) return null;
    const aspect = stack ? stackAspect(viewport) : layout.aspect;
    const toGray = grayMapping(viewport) ?? ((value) => value);
    const draw = stack
      ? (slice, width, height) =>
          drawStackSlice(viewport, slice, width, height, toGray)
      : async (slice, width, height) =>
          drawVolumeSlice(layout, slice, width, height, toGray);
    return {
      total,
      aspect,
      width: DRAW_WIDTH,
      height: Math.round(DRAW_WIDTH * aspect),
      draw,
      rows: new Map(),
      drawn: new Map(),
      drawing: false,
      pointed: null,
      rowHeight: 1,
    };
  };

  const removeRows = () => {
    for (const row of strip.querySelectorAll(`.${STRIP_CLASS}-row`)) {
      row.remove();
    }
    session?.rows.clear();
  };

  // Set the draw size for the thumbnails' shown width; a change redraws them.
  const fitDrawSize = (thumbnailWidth) => {
    const width = drawWidthFor(thumbnailWidth);
    if (width === session.width) return;
    session.width = width;
    session.height = Math.round(width * session.aspect);
    session.drawn.clear();
  };

  // A row is the thumbnail at the column's width plus its gap, in px.
  const measureRows = () => {
    const thumbnailWidth = strip.clientWidth - ROW_INSET_PX;
    session.rowHeight =
      Math.round(thumbnailWidth * session.aspect) + ROW_GAP_PX;
    strip.style.setProperty("--row-height", `${session.rowHeight}px`);
    spacer.style.height = `${session.total * session.rowHeight}px`;
    const elementBox = element.getBoundingClientRect();
    const stripBox = strip.getBoundingClientRect();
    handle.style.right = `${elementBox.right - stripBox.left}px`;
  };

  // The largest width the column may take in this pane, in px.
  const maxStripWidth = () =>
    Math.max(MIN_STRIP_WIDTH_PX, element.clientWidth * MAX_STRIP_SHARE);

  const applySavedWidth = () => {
    const saved = loadStripWidth();
    if (saved === null) return;
    const width = clamp(saved, MIN_STRIP_WIDTH_PX, maxStripWidth());
    strip.style.width = `${width}px`;
  };

  const open = () => {
    if (session || isScrubbing()) return;
    session = startSession();
    if (!session) return;
    applySavedWidth();
    strip.hidden = false;
    handle.hidden = false;
    track.classList.add("has-slice-strip");
    fitDrawSize(strip.clientWidth - ROW_INSET_PX);
    measureRows();
    centerOn(currentSlice(viewport));
  };

  // Change the column's width, keeping the slice in its middle in place.
  const resizeTo = (width) => {
    const middle =
      (strip.scrollTop + strip.clientHeight / 2) / rowHeight() - 0.5;
    strip.style.width = `${width}px`;
    measureRows();
    removeRows();
    centerOn(clamp(middle, 0, session.total - 1));
  };

  const close = () => {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    openTimer = null;
    closeTimer = null;
    if (!session) return;
    removeRows();
    session = null;
    resizing = null;
    strip.hidden = true;
    handle.hidden = true;
    handle.classList.remove("is-dragging");
    track.classList.remove("has-slice-strip");
  };

  const keepOpen = (event) => {
    // Touch has no hover; the column is for mouse and pen.
    if (event.pointerType === "touch") return;
    clearTimeout(closeTimer);
    closeTimer = null;
    if (!session && !openTimer) {
      openTimer = setTimeout(() => {
        openTimer = null;
        open();
      }, OPEN_DELAY_MS);
    }
  };

  const closeSoon = () => {
    if (resizing) return;
    clearTimeout(openTimer);
    openTimer = null;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(close, CLOSE_DELAY_MS);
  };

  // The slice under the pointer on the track, as the scrubber would pick it.
  const sliceAtTrackPoint = (clientY) => {
    const rect = track.getBoundingClientRect();
    const fraction = clamp((clientY - rect.top) / (rect.height || 1), 0, 1);
    return Math.round(fraction * (session.total - 1));
  };

  const onTrackMove = (event) => {
    if (isScrubbing()) {
      close();
      return;
    }
    keepOpen(event);
    if (!session) return;
    session.pointed = sliceAtTrackPoint(event.clientY);
    centerOn(session.pointed);
  };

  const onTrackDown = () => close();

  const onStripMove = (event) => {
    keepOpen(event);
    if (!session) return;
    const row = event.target.closest?.(`.${STRIP_CLASS}-row`);
    const pointed = row ? Number(row.dataset.slice) : null;
    if (pointed !== session.pointed) {
      session.pointed = pointed;
      markRows();
    }
  };

  // The wheel scrolls the column, not the pane's slices underneath it.
  const onStripWheel = (event) => event.stopPropagation();

  // Clicks on the column mustn't start the pane's drawing or W/L tools.
  const stopViewportGesture = (event) => event.stopPropagation();

  // The handle sits on the column's left edge, so dragging left widens it.
  const onHandleDown = (event) => {
    if (!session || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    handle.setPointerCapture(event.pointerId);
    handle.classList.add("is-dragging");
    resizing = { startX: event.clientX, startWidth: strip.offsetWidth };
  };

  const onHandleMove = (event) => {
    if (!resizing || !session) return;
    const { startX, startWidth } = resizing;
    const width = clamp(
      startWidth + (startX - event.clientX),
      MIN_STRIP_WIDTH_PX,
      maxStripWidth(),
    );
    resizeTo(width);
  };

  const onHandleUp = (event) => {
    if (!resizing) return;
    resizing = null;
    handle.classList.remove("is-dragging");
    if (handle.hasPointerCapture(event.pointerId)) {
      handle.releasePointerCapture(event.pointerId);
    }
    if (!session) return;
    saveStripWidth(strip.offsetWidth);
    // Draw finer (or coarser) thumbnails for the new width.
    fitDrawSize(strip.clientWidth - ROW_INSET_PX);
    removeRows();
    layoutRows();
    // Released away from the column: shut it as a leave would have.
    const over = document.elementFromPoint(event.clientX, event.clientY);
    if (!strip.contains(over) && !handle.contains(over)) closeSoon();
  };

  const onKeyDown = (event) => {
    if (event.key === "Escape" && session) close();
  };

  const onRendered = () => markRows();

  track.addEventListener("pointerenter", keepOpen);
  track.addEventListener("pointermove", onTrackMove);
  track.addEventListener("pointerleave", closeSoon);
  track.addEventListener("pointerdown", onTrackDown);
  strip.addEventListener("pointerenter", keepOpen);
  strip.addEventListener("pointermove", onStripMove);
  strip.addEventListener("pointerleave", closeSoon);
  strip.addEventListener("scroll", layoutRows, { passive: true });
  strip.addEventListener("wheel", onStripWheel, { passive: true });
  strip.addEventListener("pointerdown", stopViewportGesture);
  strip.addEventListener("mousedown", stopViewportGesture);
  strip.addEventListener("touchstart", stopViewportGesture, { passive: true });
  handle.addEventListener("pointerenter", keepOpen);
  handle.addEventListener("pointerleave", closeSoon);
  handle.addEventListener("pointerdown", onHandleDown);
  handle.addEventListener("pointermove", onHandleMove);
  handle.addEventListener("pointerup", onHandleUp);
  handle.addEventListener("pointercancel", onHandleUp);
  handle.addEventListener("mousedown", stopViewportGesture);
  window.addEventListener("keydown", onKeyDown);
  element.addEventListener(Enums.Events.IMAGE_RENDERED, onRendered);

  return () => {
    close();
    track.removeEventListener("pointerenter", keepOpen);
    track.removeEventListener("pointermove", onTrackMove);
    track.removeEventListener("pointerleave", closeSoon);
    track.removeEventListener("pointerdown", onTrackDown);
    window.removeEventListener("keydown", onKeyDown);
    element.removeEventListener(Enums.Events.IMAGE_RENDERED, onRendered);
    strip.remove();
    handle.remove();
  };
}

import React, { useEffect, useMemo, useRef, useState } from "react";

import {
  boxInView,
  placeView,
  viewPicture,
  voxelAt,
  voxelMiddle,
} from "./planeGeometry";
import { labelPicture } from "./previewSegments";

// How near the pointer has to be to a line, in CSS pixels, to take just it.
const LINE_REACH = 6;
const MARK_LINE = 1.5;

const clampShare = (share) => Math.min(1, Math.max(0, share));

/** The canvas's size in device pixels, kept as its box changes size. */
function useCanvasSize(canvasRef) {
  const [size, setSize] = useState({ width: 0, height: 0, ratio: 1 });
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const sizes = new ResizeObserver(([entry]) => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const { width, height } = entry.contentRect;
      setSize({
        width: Math.round(width * ratio),
        height: Math.round(height * ratio),
        ratio,
      });
    });
    sizes.observe(canvas);
    return () => sizes.disconnect();
  }, [canvasRef]);
  return size;
}

function canvasOf(picture) {
  const canvas = document.createElement("canvas");
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.getContext("2d").putImageData(picture, 0, 0);
  return canvas;
}

/** The cut's picture at the copy's size, made again only when it changes. */
function usePicture(volume, version, view, index) {
  return useMemo(
    () => canvasOf(viewPicture(volume, view, index)),
    // `version` says the same copy has more slices in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [volume, version, view, index],
  );
}

/** The segments in the cut, as a picture to lay over it; null for none. */
function useSegmentPicture(volume, segments, view, index) {
  return useMemo(
    () =>
      segments ? canvasOf(labelPicture(volume, segments, view, index)) : null,
    [volume, segments, view, index],
  );
}

function drawLine(context, from, to, color, width) {
  context.strokeStyle = color;
  context.lineWidth = width;
  context.beginPath();
  context.moveTo(...from);
  context.lineTo(...to);
  context.stroke();
}

// The other two views' cuts, as lines in this one.
function crossLines(view, views, cursor, size) {
  return views
    .filter((other) => other !== view)
    .map((other) => {
      const count = size[other.across];
      return {
        color: other.color,
        upright: other.across === view.x.axis,
        share: voxelMiddle(voxelAt(cursor[other.across], count), count),
      };
    });
}

function drawMarks(context, place, view, index, size, marks, ratio) {
  for (const mark of marks) {
    const rectangle = boxInView(mark, view, index, size);
    if (!rectangle) continue;
    const [x0, y0] = place.toScreen(rectangle.x[0], rectangle.y[0]);
    const [x1, y1] = place.toScreen(rectangle.x[1], rectangle.y[1]);
    const left = Math.min(x0, x1);
    const top = Math.min(y0, y1);
    const width = Math.max(Math.abs(x1 - x0), ratio);
    const height = Math.max(Math.abs(y1 - y0), ratio);
    context.fillStyle = mark.fill ?? "transparent";
    context.fillRect(left, top, width, height);
    context.strokeStyle = mark.color;
    context.lineWidth = MARK_LINE * ratio;
    context.setLineDash(mark.dashed ? [4 * ratio, 3 * ratio] : []);
    context.strokeRect(left, top, width, height);
    context.setLineDash([]);
  }
}

/**
 * One flat view: the cut through the crosshair's point, the other two cuts
 * as coloured lines, and the boxes it meets. A press moves the point (near a
 * line, just that line); the wheel steps through the view's own cuts.
 */
function PlanePane({
  volume,
  version,
  view,
  views,
  cursor,
  onCursor,
  marks,
  segments,
}) {
  const canvasRef = useRef(null);
  const { width, height, ratio } = useCanvasSize(canvasRef);
  const count = volume.size[view.across];
  const index = voxelAt(cursor[view.across], count);
  const picture = usePicture(volume, version, view, index);
  const segmentPicture = useSegmentPicture(volume, segments, view, index);
  const place = useMemo(
    () => (width > 0 ? placeView(volume, view, width, height) : null),
    [volume, view, width, height],
  );
  const lines = crossLines(view, views, cursor, volume.size);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !place) return;
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.fillStyle = "#000";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(
      picture,
      place.left,
      place.top,
      place.width,
      place.height,
    );
    if (segmentPicture) {
      context.drawImage(
        segmentPicture,
        place.left,
        place.top,
        place.width,
        place.height,
      );
    }
    drawMarks(context, place, view, index, volume.size, marks, ratio);
    for (const line of lines) {
      const [x, y] = place.toScreen(line.share, line.share);
      const ends = line.upright
        ? [
            [x, place.top],
            [x, place.top + place.height],
          ]
        : [
            [place.left, y],
            [place.left + place.width, y],
          ];
      drawLine(context, ...ends, line.color, ratio);
    }
  });

  // The press, and what it holds: both lines, or the one it started on.
  const holding = useRef(null);
  const pointAt = (event) => {
    const box = canvasRef.current.getBoundingClientRect();
    return [
      (event.clientX - box.left) * ratio,
      (event.clientY - box.top) * ratio,
    ];
  };
  const moveTo = (event) => {
    if (!place || !holding.current) return;
    const [x, y] = pointAt(event);
    const [shareX, shareY] = place.fromScreen(x, y);
    const next = [...cursor];
    if (holding.current.x) next[view.x.axis] = clampShare(shareX);
    if (holding.current.y) next[view.y.axis] = clampShare(shareY);
    onCursor(next);
  };
  const onPointerDown = (event) => {
    if (!place || event.button !== 0) return;
    const [x, y] = pointAt(event);
    const reach = LINE_REACH * ratio;
    const near = (line) => {
      const [lineX, lineY] = place.toScreen(line.share, line.share);
      return Math.abs((line.upright ? x : y) - (line.upright ? lineX : lineY));
    };
    const upright = lines.find((line) => line.upright);
    const level = lines.find((line) => !line.upright);
    const onUpright = upright && near(upright) <= reach;
    const onLevel = level && near(level) <= reach;
    holding.current =
      onUpright && !onLevel
        ? { x: true, y: false }
        : onLevel && !onUpright
          ? { x: false, y: true }
          : { x: true, y: true };
    event.currentTarget.setPointerCapture(event.pointerId);
    moveTo(event);
  };
  const onPointerUp = () => {
    holding.current = null;
  };

  // The wheel steps through cuts. A listener of its own, to stop the panel
  // scrolling too.
  const stepRef = useRef(null);
  stepRef.current = (by) => {
    const next = [...cursor];
    const to = Math.min(count - 1, Math.max(0, index + by));
    next[view.across] = voxelMiddle(to, count);
    onCursor(next);
  };
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      stepRef.current(event.deltaY > 0 ? 1 : -1);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div className="exam-preview__plane" data-view={view.name}>
      <canvas
        ref={canvasRef}
        aria-label={`${view.label} view. Press to move the crosshair, scroll to step through it.`}
        onPointerDown={onPointerDown}
        onPointerMove={moveTo}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      <span
        className="exam-preview__plane-label"
        style={{ "--view-color": view.color }}
      >
        {view.label}
        <output>
          {index + 1}/{count}
        </output>
      </span>
    </div>
  );
}

/**
 * The three flat views under the 3D preview, in a row: axial, coronal and
 * sagittal, cut through one point the curator moves in any of them.
 *
 * @param {object} props
 * @param {object} props.volume the preview copy
 * @param {number} props.version changes as more of it arrives
 * @param {object[]} props.views viewsOf(volume)
 * @param {number[]} props.cursor the point, as shares of each voxel axis
 * @param {(cursor: number[]) => void} props.onCursor
 * @param {object[]} props.marks boxes to outline: `min`, `max` (shares),
 *   `color`, and optionally `fill` and `dashed`
 * @param {object | null} props.segments a SEG's segments on this copy
 *   (previewSegments' useSegLabels), or null
 */
export default function PreviewPlanes({
  volume,
  version,
  views,
  cursor,
  onCursor,
  marks,
  segments,
}) {
  return (
    <div className="exam-preview__planes">
      {views.map((view) => (
        <PlanePane
          key={view.name}
          volume={volume}
          version={version}
          view={view}
          views={views}
          cursor={cursor}
          onCursor={onCursor}
          marks={marks}
          segments={segments}
        />
      ))}
    </div>
  );
}

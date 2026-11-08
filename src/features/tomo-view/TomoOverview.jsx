/**
 * A projection of the whole stack beside the slices, in the main pane's
 * window/level, with a depth rail showing where the slice on screen sits.
 * Clicking the picture goes to the slice its brightest value there came from, so
 * a mark seen here can be found in the stack. Clicking the rail goes to that
 * depth.
 */
import React, { useEffect, useRef, useState } from "react";

import { describeError } from "@/lib/describeError";
import { messages } from "@/lib/messages";

import { paintGrayscale } from "./grayscaleCanvas";
import { projectStack } from "./stackProjection";
import { showSlice } from "./tomoHooks";

function percentThrough(index, total) {
  return total > 1 ? (index / (total - 1)) * 100 : 0;
}

export default function TomoOverview({
  viewport,
  frames,
  activeIndex,
  slab,
  mapping,
}) {
  const canvasRef = useRef(null);
  const [projection, setProjection] = useState(null);
  const [slicesDone, setSlicesDone] = useState(0);
  const total = frames.length;

  useEffect(() => {
    let cancelled = false;
    projectStack(frames, {
      isCancelled: () => cancelled,
      onProgress: (updated, done) => {
        setProjection(updated);
        setSlicesDone(done);
      },
    }).catch((error) => {
      console.warn(
        "[TomoOverview] couldn't build the overview",
        describeError(error),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [frames]);

  // The projection is updated in place; slicesDone says when.
  useEffect(() => {
    if (projection && mapping) {
      paintGrayscale(canvasRef.current, projection, mapping);
    }
  }, [projection, slicesDone, mapping]);

  const handlePictureClick = (event) => {
    if (!projection || !viewport) return;
    const { left, top, width, height } =
      canvasRef.current.getBoundingClientRect();
    const x = Math.floor(((event.clientX - left) / width) * projection.width);
    const y = Math.floor(((event.clientY - top) / height) * projection.height);
    showSlice(viewport, projection.slices[y * projection.width + x]);
  };

  const handleRailClick = (event) => {
    if (!viewport) return;
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientY - top) / height;
    showSlice(viewport, Math.round(fraction * (total - 1)));
  };

  const slabTop = percentThrough(slab.first, total);
  const slabBottom = percentThrough(slab.last, total);

  return (
    <aside className="tomo-overview" aria-label="Whole stack overview">
      <p className="tomo-overview-title">
        <span>Whole stack MIP</span>
        {slicesDone < total && (
          <span className="tomo-overview-progress">
            {slicesDone} / {total}
          </span>
        )}
      </p>
      <div className="tomo-overview-body">
        <canvas
          ref={canvasRef}
          className="tomo-overview-picture"
          width={0}
          height={0}
          onClick={handlePictureClick}
          title={messages.tomo.overviewHint}
        />
        <div
          className="tomo-depth-rail"
          onClick={handleRailClick}
          title={`Slice ${activeIndex + 1} of ${total}`}
          role="img"
          aria-label={`Slice ${activeIndex + 1} of ${total}`}
        >
          <div
            className="tomo-depth-slab"
            style={{
              top: `${slabTop}%`,
              height: `${slabBottom - slabTop}%`,
            }}
          />
          <div
            className="tomo-depth-marker"
            style={{ top: `${percentThrough(activeIndex, total)}%` }}
          />
        </div>
      </div>
      <p className="tomo-overview-hint">{messages.tomo.overviewHint}</p>
    </aside>
  );
}
